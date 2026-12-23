-- Pix automático: cada loja liga a própria conta do Mercado Pago. O dinheiro cai direto nela,
-- e quem confirma o pagamento é o Mercado Pago. Sem conta ligada, o Pix continua conferido à mão.
-- Quem fala com o Mercado Pago é a função pix (supabase/functions/pix). Aqui ficam as regras.

create table privado.contas_mp (
  loja_id uuid primary key references public.lojas (id) on delete cascade,
  mp_usuario text not null,
  segredo_id uuid not null, -- os códigos de acesso ficam no Vault
  vence_em timestamptz not null,
  ligada_em timestamptz not null default now()
);

-- Enquanto a pessoa autoriza no site do Mercado Pago.
create table privado.ligacoes_mp (
  estado uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas (id) on delete cascade,
  verificador text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  criada_em timestamptz not null default now()
);

create table privado.cobrancas_pix (
  id uuid primary key default gen_random_uuid(), -- vai para o Mercado Pago como referência
  pedido_id uuid not null references public.pedidos (id) on delete cascade,
  loja_id uuid not null,
  mp_usuario text not null,
  centavos integer not null check (centavos > 0),
  situacao text not null default 'criando'
    check (situacao in ('criando', 'esperando', 'paga', 'vencida', 'cancelada', 'devolvida', 'nao_devolvida')),
  mp_id text unique,
  codigo text,
  vence_em timestamptz,
  criada_em timestamptz not null default now(),
  conferida_em timestamptz not null default now()
);
create unique index cobrancas_pix_aberta on privado.cobrancas_pix (pedido_id) where situacao in ('criando', 'esperando');
create index on privado.cobrancas_pix (pedido_id);
create index cobrancas_pix_pendentes on privado.cobrancas_pix (conferida_em) where situacao in ('criando', 'esperando', 'paga');
alter table privado.contas_mp enable row level security;
alter table privado.ligacoes_mp enable row level security;
alter table privado.cobrancas_pix enable row level security;

-- O Mercado Pago confirmou o Pix, e o valor volta sozinho se o pedido for cancelado.
alter table public.pedidos add column pix_automatico boolean not null default false;

create function privado.apagar_segredo_mp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.segredo_id;
  return null;
end $$;
create trigger contas_mp_segredo after delete on privado.contas_mp
  for each row execute function privado.apagar_segredo_mp();

-- ------------------------------------------------------------- a loja liga e desliga

create function public.mercado_pago(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  return (select jsonb_build_object('conta', mp_usuario, 'ligada_em', ligada_em)
    from privado.contas_mp where loja_id = p_empresa_id);
end $$;

create function public.ligar_mercado_pago(p_empresa_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  novo uuid;
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  if not exists (select 1 from public.lojas where id = p_empresa_id and chave_pix is not null) then
    raise exception 'Salve sua chave Pix antes de ligar o Mercado Pago.';
  end if;
  delete from privado.ligacoes_mp where loja_id = p_empresa_id or criada_em < now() - interval '1 day';
  insert into privado.ligacoes_mp (loja_id) values (p_empresa_id) returning estado into novo;
  return novo;
end $$;

create function privado.tem_cobranca_aberta(p_loja uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.cobrancas_pix where loja_id = p_loja and situacao in ('criando', 'esperando'))
$$;

create function public.desligar_mercado_pago(p_empresa_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  if privado.tem_cobranca_aberta(p_empresa_id) then
    raise exception 'Tem cliente com um Pix aberto agora. Espere ele pagar ou cancele o pedido.';
  end if;
  delete from privado.contas_mp where loja_id = p_empresa_id;
end $$;

-- -------------------------------------------------------------------------- cobrança

create function privado.falta_pagar_pix(p public.pedidos) returns boolean
language sql immutable set search_path = '' as $$
  select p.status = 'recebido' and p.confirmado_em is not null and case
    when p.origem = 'balcao' then p.pago_em is null
    else p.pagamento = 'pix' and p.pix_confirmado_em is null end
$$;

-- Quem pediu chama com o token do pedido. Quem atende, com o id de um pedido do balcão.
-- criar: só quem recebe true fala com o Mercado Pago, para o pedido não ganhar duas cobranças.
create function public.pedir_cobranca(p_token uuid default null, p_pedido uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
  conta privado.contas_mp;
  aberta privado.cobrancas_pix;
  criar boolean := false;
  conferir boolean := false;
begin
  select * into pedido from public.pedidos p
  where p.id = case when p_token is not null
      then (select k.pedido_id from public.pedido_links k where k.token = p_token) else p_pedido end
    and (p_token is not null or (p.origem = 'balcao' and p.empresa_id in (select public.minhas_empresas())))
  for update;
  if pedido.id is null then
    raise exception 'Pedido não encontrado.';
  end if;
  if not privado.falta_pagar_pix(pedido) then
    return jsonb_build_object('situacao',
      case when pedido.pix_confirmado_em is not null then 'paga' else 'fechada' end);
  end if;

  select * into aberta from privado.cobrancas_pix c where c.pedido_id = pedido.id and c.situacao in ('criando', 'esperando');
  if aberta.id is null then
    select * into conta from privado.contas_mp where loja_id = pedido.empresa_id;
    -- Muitas tentativas: algo está errado, e o Pix conferido à mão continua valendo.
    if conta.loja_id is null
      or not exists (select 1 from public.pedidos_cliente c where c.pedido_id = pedido.id and c.valor_centavos > 0)
      or (select count(*) from privado.cobrancas_pix c where c.pedido_id = pedido.id) >= 10 then
      return jsonb_build_object('situacao', 'manual');
    end if;
    insert into privado.cobrancas_pix (pedido_id, loja_id, mp_usuario, centavos)
    select pedido.id, pedido.empresa_id, conta.mp_usuario, c.valor_centavos
    from public.pedidos_cliente c where c.pedido_id = pedido.id
    returning * into aberta;
    criar := true;
  elsif aberta.situacao = 'criando' then
    criar := aberta.conferida_em < now() - interval '30 seconds';
    if criar then
      update privado.cobrancas_pix set conferida_em = now() where id = aberta.id;
    end if;
  elsif aberta.conferida_em < now() - interval '5 seconds' then
    conferir := true;
    update privado.cobrancas_pix set conferida_em = now() where id = aberta.id;
  end if;
  return jsonb_build_object('id', aberta.id, 'situacao', aberta.situacao, 'codigo', aberta.codigo,
    'vence_em', aberta.vence_em, 'criar', criar, 'conferir', conferir);
end $$;

-- ------------------------------------------------------- só a função pix usa daqui em diante

create function public.mp_abrir_ligacao(p_estado uuid, p_usar boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l privado.ligacoes_mp;
begin
  select * into l from privado.ligacoes_mp where estado = p_estado and criada_em > now() - interval '30 minutes' for update;
  if p_usar then
    delete from privado.ligacoes_mp where estado = p_estado;
  end if;
  return case when l.estado is not null then jsonb_build_object('loja', l.loja_id, 'verificador', l.verificador) end;
end $$;

-- p_acesso: os dois códigos que o Mercado Pago entrega. Serve para ligar e para renovar.
create function public.mp_guardar_conta(p_loja uuid, p_mp_usuario text, p_acesso jsonb, p_vence_em timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  conta privado.contas_mp;
begin
  perform 1 from public.lojas where id = p_loja for update;
  select * into conta from privado.contas_mp where loja_id = p_loja;
  if conta.mp_usuario = p_mp_usuario then
    perform vault.update_secret(conta.segredo_id, p_acesso::text);
    update privado.contas_mp set vence_em = p_vence_em where loja_id = p_loja;
    return true;
  end if;
  -- Trocar de conta com cobrança aberta perderia o pagamento de alguém.
  if privado.tem_cobranca_aberta(p_loja) then
    return false;
  end if;
  delete from privado.contas_mp where loja_id = p_loja;
  insert into privado.contas_mp (loja_id, mp_usuario, segredo_id, vence_em)
  values (p_loja, p_mp_usuario, vault.create_secret(p_acesso::text, 'mp_' || p_loja), p_vence_em);
  return true;
end $$;

create function public.mp_conta(p_loja uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mp_usuario', c.mp_usuario, 'acesso', s.decrypted_secret::jsonb)
  from privado.contas_mp c join vault.decrypted_secrets s on s.id = c.segredo_id where c.loja_id = p_loja
$$;

-- O Mercado Pago recusou o acesso: a loja tirou a permissão, ou ela venceu.
create function public.mp_conta_caiu(p_loja uuid, p_mp_usuario text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from privado.contas_mp where loja_id = p_loja and mp_usuario = p_mp_usuario;
  if found then
    perform privado.avisar_equipe(p_loja, 'pix', 'Pix automático desligado',
      'O Mercado Pago não reconhece mais a ligação. Ligue de novo em Loja, Pix. Até lá, confira cada Pix no seu banco.', null, 'dono');
  end if;
end $$;

create function public.mp_cobranca(p_id uuid default null, p_mp_id text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'mp_id', c.mp_id, 'situacao', c.situacao, 'centavos', c.centavos,
    'loja', c.loja_id, 'mp_usuario', c.mp_usuario, 'numero', p.numero, 'vencida', c.vence_em < now(),
    'fechar', not privado.falta_pagar_pix(p), 'devolver', p.status = 'cancelado')
  from privado.cobrancas_pix c join public.pedidos p on p.id = c.pedido_id
  where c.id = p_id or c.mp_id = p_mp_id
$$;

-- Registra o que o Mercado Pago respondeu. Pode chegar repetido ou fora de ordem.
create function public.mp_resultado(
  p_id uuid, p_situacao text, p_mp_id text default null, p_codigo text default null, p_vence_em timestamptz default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c privado.cobrancas_pix;
  pedido public.pedidos;
  valor text;
begin
  -- Mesma ordem de travas de pedir_cobranca: primeiro o pedido, depois a cobrança.
  select p.* into pedido from public.pedidos p
  where p.id = (select x.pedido_id from privado.cobrancas_pix x where x.id = p_id) for update;
  select * into c from privado.cobrancas_pix where id = p_id for update;
  if c.id is null or c.situacao = p_situacao and p_situacao <> 'esperando' or c.situacao = 'devolvida'
    or c.situacao in ('paga', 'nao_devolvida') and p_situacao not in ('devolvida', 'nao_devolvida')
    or c.situacao in ('vencida', 'cancelada') and p_situacao not in ('paga', 'devolvida') then
    return;
  end if;
  update privado.cobrancas_pix set situacao = p_situacao, mp_id = coalesce(p_mp_id, mp_id),
    codigo = case when p_situacao = 'esperando' then coalesce(p_codigo, codigo) end,
    vence_em = coalesce(p_vence_em, vence_em), conferida_em = now()
  where id = p_id;
  valor := 'R$ ' || replace(to_char(c.centavos / 100.0, 'FM999990.00'), '.', ',');

  if p_situacao = 'nao_devolvida' then
    update public.pedidos set pix_automatico = false where id = pedido.id;
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Devolva o Pix do pedido nº ' || pedido.numero,
      'O Mercado Pago não deixou devolver ' || valor || '. Pode faltar saldo. Devolva pelo app do Mercado Pago.', pedido.id, 'dono');
  elsif p_situacao = 'paga' then
    if pedido.origem = 'balcao' and pedido.pago_em is not null then
      -- Quem atendeu já tinha recebido de outro jeito. Não dá para saber qual dos dois devolver.
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ' pago duas vezes',
        'Caiu também um Pix de ' || valor || '. Devolva pelo app do Mercado Pago.', pedido.id);
      return;
    end if;
    update public.pedidos set pix_automatico = true,
      pix_confirmado_em = case when privado.falta_pagar_pix(pedido) then now() else pix_confirmado_em end,
      pago_em = case when origem = 'balcao' and status <> 'cancelado' then now() else pago_em end,
      pagamento = case when status <> 'cancelado' then 'pix' else pagamento end, atualizado_em = now()
    where id = pedido.id;
    if privado.falta_pagar_pix(pedido) then
      perform privado.registrar(pedido.id, 'pix_confirmado');
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pix recebido: ' || valor,
        'Pedido nº ' || pedido.numero || case when pedido.origem = 'balcao' then ', do balcão.'
          when pedido.agendado_para is not null and pedido.lembrado_em is null then ', com hora marcada.'
          else '. Já pode preparar.' end, pedido.id);
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------- chamadas para a função

-- Usa o endereço e o segredo do push, que já estão no Vault. Sem eles, nada é chamado.
create function privado.chamar_pix(p_corpo jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_url');
  segredo text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_segredo');
begin
  if url is not null and segredo is not null then
    perform net.http_post(
      url := regexp_replace(url, '/enviar-push/?$', '/pix'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-segredo', segredo),
      body := p_corpo
    );
  end if;
end $$;

-- Pedido cancelado ou pago de outro jeito: fecha o código Pix que ficou aberto e devolve o que já caiu.
create function privado.acertar_pix() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c uuid := (select id from privado.cobrancas_pix where pedido_id = new.id
    and (situacao in ('criando', 'esperando') and not privado.falta_pagar_pix(new)
      or situacao = 'paga' and new.status = 'cancelado') limit 1);
begin
  if c is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', jsonb_build_array(c)));
  end if;
  return null;
end $$;
create trigger pedido_acerta_pix after update of status, pix_confirmado_em, pago_em on public.pedidos
  for each row execute function privado.acertar_pix();

-- Rede de segurança: confere de tempos em tempos o que ficou aberto, mesmo se um aviso do Mercado Pago se perder.
create function privado.conferir_cobrancas() returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids jsonb;
begin
  -- Nunca virou código, então ninguém pagou.
  update privado.cobrancas_pix set situacao = 'cancelada'
  where situacao = 'criando' and mp_id is null and conferida_em < now() - interval '5 minutes';
  with escolhidas as (
    select c.id from privado.cobrancas_pix c join public.pedidos p on p.id = c.pedido_id
    where c.conferida_em < now() - interval '4 minutes'
      and (c.situacao in ('criando', 'esperando') or c.situacao = 'paga' and p.status = 'cancelado')
    order by c.conferida_em limit 30
  ), marcadas as (
    update privado.cobrancas_pix c set conferida_em = now() from escolhidas e where c.id = e.id returning c.id
  )
  select jsonb_agg(id) into ids from marcadas;
  if ids is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', ids));
  end if;
end $$;
select cron.schedule('conferir-pix', '*/5 * * * *', 'select privado.conferir_cobrancas()');

-- O acesso vale 180 dias. Renova com um mês de folga.
create function privado.renovar_contas_mp() returns void
language sql security definer set search_path = '' as $$
  select privado.chamar_pix(jsonb_build_object('renovar', loja_id))
  from privado.contas_mp where vence_em < now() + interval '30 days'
$$;
select cron.schedule('renovar-mercado-pago', '43 7 * * *', 'select privado.renovar_contas_mp()');

-- ------------------------------------------------------------------- o que o cliente vê

create or replace function public.acompanhar(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', p.numero, 'status', p.status, 'confirmado', p.confirmado_em is not null, 'pronto', p.pronto,
    'criado_em', p.criado_em, 'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone, 'loja_slug', l.slug, 'cor', l.cor,
    'entregador_nome', split_part(p.entregador_nome, ' ', 1), 'entregador_veiculo', p.entregador_veiculo,
    -- A foto só aparece enquanto a pessoa está com o pedido.
    'entregador_foto', case when p.status in ('aceito', 'na_loja', 'coletado')
      then (select foto from public.contas where id = p.entregador_id) end,
    'retirada', p.retirada, 'loja_endereco', case when p.retirada then p.loja_endereco end,
    'cupom', c.cupom, 'desconto_centavos', c.desconto_centavos, 'nota', c.nota, 'comentario', c.comentario,
    'agendado_para', to_char(p.agendado_para at time zone privado.fuso(d.uf), 'YYYY-MM-DD"T"HH24:MI'),
    'para_depois', p.agendado_para is not null and p.lembrado_em is null,
    'fidelidade', case when c.selo is not null then jsonb_build_object(
      'selo', c.selo, 'pedidos', l.fidelidade_pedidos, 'porcento', l.fidelidade_porcento,
      'premio', (select jsonb_build_object('codigo', b.codigo, 'porcento', b.valor, 'valido_ate', b.valido_ate)
        from public.cupons b where b.pedido_id = p.id and (privado.cupom_valido(b.loja_id, b.codigo)).id is not null)
    ) end,
    'taxa_centavos', p.taxa_centavos, 'total_centavos', c.valor_centavos,
    'pagamento', p.pagamento, 'troco_centavos', c.troco_centavos,
    'pix_informado', p.pix_informado_em is not null, 'pix_confirmado', p.pix_confirmado_em is not null,
    -- A chave só aparece quando é hora de pagar: loja aceitou e ainda não recebeu.
    'pix', case when p.pagamento = 'pix' and p.status = 'recebido' and p.confirmado_em is not null
        and p.pix_confirmado_em is null and l.chave_pix is not null
      then jsonb_build_object('chave', l.chave_pix, 'nome', d.nome, 'cidade', d.cidade,
        'automatico', exists (select 1 from privado.contas_mp m where m.loja_id = l.id)) end,
    'pix_automatico', p.pix_automatico,
    'itens', (
      select jsonb_agg(jsonb_build_object(
        'nome', i.nome, 'opcoes', i.opcoes, 'quantidade', i.quantidade, 'preco_centavos', i.preco_centavos,
        'observacao', i.observacao
      ) order by i.id) from public.pedido_itens i where i.pedido_id = p.id
    )
  )
  from public.pedido_links k
  join public.pedidos p on p.id = k.pedido_id
  join public.pedidos_cliente c on c.pedido_id = p.id
  join public.perfis d on d.id = p.empresa_id
  left join public.lojas l on l.id = p.empresa_id
  where k.token = p_token
$$;

create or replace function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', 'Pedido cancelado', 'corpo', case
        when agora.pix_automatico then 'O Pix volta sozinho para a sua conta.'
        when agora.pix_informado_em is not null or agora.pix_confirmado_em is not null
          then 'Fale com ' || agora.loja_nome || ' para receber o Pix de volta.'
        when agora.confirmado_em is not null then agora.loja_nome || ' cancelou o pedido. Se tiver dúvida, fale com a loja.'
        else agora.loja_nome || ' não pôde aceitar. Nada será cobrado.' end)
    when agora.status <> antes.status and agora.status = 'entregue' then
      jsonb_build_object('fim', true, 'titulo', case when agora.retirada then 'Pedido retirado' else 'Pedido entregue' end, 'corpo', 'Bom apetite!')
    when agora.status <> antes.status and agora.status = 'nao_entregue' then
      jsonb_build_object('fim', true, 'titulo', 'Não conseguimos entregar', 'corpo', 'Fale com ' || agora.loja_nome || ' para resolver.')
    when agora.status <> antes.status and agora.status = 'coletado' then
      jsonb_build_object('fim', false, 'titulo', 'Saiu para entrega',
        'corpo', split_part(agora.entregador_nome, ' ', 1) || ' está indo até você.')
    when agora.retirada and agora.pronto and not antes.pronto then
      jsonb_build_object('fim', false, 'titulo', 'Pedido pronto', 'corpo', 'Pode buscar em ' || agora.loja_nome || '.')
    when antes.confirmado_em is null and agora.confirmado_em is not null then case
      when agora.pagamento = 'pix' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta o Pix',
          'corpo', 'Toque para pagar e ' || agora.loja_nome || ' começar a preparar.')
      else jsonb_build_object('fim', false, 'titulo', 'Pedido aceito', 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando.' else ' prepara para o horário marcado.' end) end
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', 'Pix recebido', 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando seu pedido.' else ' prepara para o horário marcado.' end)
  end
$$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.mercado_pago, public.ligar_mercado_pago, public.desligar_mercado_pago, public.pedir_cobranca,
  public.mp_abrir_ligacao, public.mp_guardar_conta, public.mp_conta, public.mp_conta_caiu, public.mp_cobranca, public.mp_resultado
from public, anon, authenticated;
grant execute on function public.mercado_pago, public.ligar_mercado_pago, public.desligar_mercado_pago to authenticated;
grant execute on function public.pedir_cobranca to anon, authenticated;
grant execute on function
  public.mp_abrir_ligacao, public.mp_guardar_conta, public.mp_conta, public.mp_conta_caiu, public.mp_cobranca, public.mp_resultado
to service_role;
