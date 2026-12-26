-- Os avisos do pedido saem pelo número da própria loja, pela API oficial do WhatsApp (função whatsapp).
-- Só escreve para quem escreveu antes: o cliente manda uma mensagem com o código do pedido, e a conversa fica aberta por 24 horas.

alter table privado.whatsapp_lojas
  add column ligada_em timestamptz,     -- a primeira vez: ligar de novo não recomeça o teste
  add column desligada_em timestamptz;

create table privado.contas_zap (
  loja_id uuid primary key references privado.whatsapp_lojas (loja_id) on delete cascade,
  conta text not null,                  -- a conta do WhatsApp Business na Meta
  numero_id text not null unique,
  segredo_id uuid not null,             -- o código de acesso fica no Vault
  criada_em timestamptz not null default now()
);
alter table privado.contas_zap enable row level security;
create trigger contas_zap_segredo after delete on privado.contas_zap
  for each row execute function privado.apagar_segredo_mp();

-- Some junto com o link do pedido, quando a pessoa apaga os dados dela.
create table privado.conversas_zap (
  token uuid primary key references public.pedido_links (token) on delete cascade,
  para text not null,
  por_id boolean not null,              -- a pessoa esconde o telefone, e a Meta manda um código no lugar
  aberta_ate timestamptz not null
);
alter table privado.conversas_zap enable row level security;
create index conversas_zap_para on privado.conversas_zap (para);

create table privado.envios_zap (
  loja_id uuid not null references public.lojas (id) on delete cascade,
  mes date not null,
  total integer not null default 0,
  primary key (loja_id, mes)
);
alter table privado.envios_zap enable row level security;

alter table privado.cobranca add column whatsapp_centavos integer not null default 2990 check (whatsapp_centavos >= 0);
alter table public.faturas add column whatsapp_centavos integer not null default 0;
alter table public.faturas drop column total_centavos;
alter table public.faturas add column total_centavos bigint not null
  generated always as (comissao_centavos + mensalidade_centavos + whatsapp_centavos) stored;

create function privado.dia(p timestamptz) returns date
language sql stable set search_path = '' as $$ select (p at time zone 'America/Sao_Paulo')::date $$;

-- O primeiro dia depois dos 30 de teste.
create function privado.fim_do_teste(z privado.whatsapp_lojas) returns date
language sql stable set search_path = '' as $$ select privado.dia(z.ligada_em) + 30 $$;

create function privado.codigo_zap(p_token uuid) returns text
language sql immutable set search_path = '' as $$ select upper(left(md5('zap' || p_token), 8)) $$;

-- ------------------------------------------------------------------------- a loja

create or replace function public.whatsapp_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  return jsonb_build_object(
    'pedido', (
      select jsonb_build_object('numero', numero, 'avisos', avisos, 'passa_das_gratis', passa_das_gratis)
      from privado.whatsapp_lojas where loja_id = p_empresa_id),
    'conectado', (
      select jsonb_build_object('teste_ate', case when privado.fim_do_teste(z) > privado.hoje() then privado.fim_do_teste(z) - 1 end,
        'usadas', coalesce((select total from privado.envios_zap where loja_id = p_empresa_id and mes = date_trunc('month', privado.hoje())::date), 0))
      from privado.contas_zap c join privado.whatsapp_lojas z using (loja_id) where loja_id = p_empresa_id));
end $$;

-- Sem número, a loja desiste. Se já ligou alguma vez, a linha fica: ela diz quando o teste começou.
create or replace function public.salvar_whatsapp(p_empresa_id uuid, p_numero text, p_avisos text[], p_passa_das_gratis boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  if p_numero is null then
    delete from privado.whatsapp_lojas where loja_id = p_empresa_id and ligada_em is null;
    return;
  end if;
  if p_numero !~ '^\d{10,11}$' then
    raise exception 'Confira o número, com DDD.';
  end if;
  if coalesce(cardinality(p_avisos), 0) = 0 then
    raise exception 'Deixe pelo menos um aviso ligado.';
  end if;
  insert into privado.whatsapp_lojas (loja_id, numero, avisos, passa_das_gratis)
  values (p_empresa_id, p_numero, p_avisos, coalesce(p_passa_das_gratis, false))
  on conflict (loja_id) do update
    -- Conectado, o número é o que a Meta confirmou.
    set numero = case when exists (select 1 from privado.contas_zap where loja_id = p_empresa_id) then whatsapp_lojas.numero else excluded.numero end,
      avisos = excluded.avisos, passa_das_gratis = excluded.passa_das_gratis;
end $$;

-- A função chama com o login da pessoa, antes de falar com a Meta.
create function public.pode_ligar_zap(p_empresa_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  if not exists (select 1 from privado.whatsapp_lojas where loja_id = p_empresa_id) then
    raise exception 'Salve suas escolhas antes de conectar.';
  end if;
end $$;

-- -------------------------------------------------------------- só a função whatsapp

create function public.zap_guardar(p_loja uuid, p_conta text, p_numero_id text, p_numero text, p_acesso text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from privado.contas_zap where numero_id = p_numero_id and loja_id <> p_loja) then
    return false;
  end if;
  delete from privado.contas_zap where loja_id = p_loja;
  update privado.whatsapp_lojas set numero = p_numero, ligada_em = coalesce(ligada_em, now()), desligada_em = null where loja_id = p_loja;
  insert into privado.contas_zap (loja_id, conta, numero_id, segredo_id)
  values (p_loja, p_conta, p_numero_id, vault.create_secret(p_acesso, 'zap_' || p_loja));
  return true;
end $$;

create function public.zap_acesso(p_loja uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('conta', c.conta, 'acesso', s.decrypted_secret)
  from privado.contas_zap c join vault.decrypted_secrets s on s.id = c.segredo_id where c.loja_id = p_loja
$$;

-- p_avisar: não foi a loja que desligou por aqui. A permissão caiu, ou ela tirou na Meta.
create function public.zap_desligar(p_loja uuid, p_conta text, p_avisar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja uuid;
begin
  for loja in delete from privado.contas_zap where loja_id = p_loja or conta = p_conta returning loja_id loop
    update privado.whatsapp_lojas set desligada_em = now() where loja_id = loja;
    delete from privado.conversas_zap v using public.pedido_links k, public.pedidos p
    where k.token = v.token and p.id = k.pedido_id and p.empresa_id = loja;
    if p_avisar then
      perform privado.avisar_equipe(loja, 'whatsapp', 'O WhatsApp desconectou', 'Os avisos pararam. Conecte de novo em Loja, Avisos no WhatsApp.', null, 'dono');
    end if;
  end loop;
end $$;

-- Alguém escreveu para a loja. Devolve o link do pedido quando é a primeira mensagem com o código dele.
create function public.zap_ouvir(p_numero_id text, p_para text, p_por_id boolean, p_codigo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  loja uuid := (select loja_id from privado.contas_zap where numero_id = p_numero_id);
  achado uuid;
begin
  if loja is null then
    return null;
  end if;
  update privado.conversas_zap v set aberta_ate = now() + interval '24 hours'
  from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
  where v.para = p_para and k.token = v.token and p.empresa_id = loja;
  if p_codigo is null then
    return null;
  end if;
  insert into privado.conversas_zap (token, para, por_id, aberta_ate)
  select k.token, p_para, p_por_id, now() + interval '24 hours'
  from public.pedidos p join public.pedido_links k on k.pedido_id = p.id
  where p.empresa_id = loja and p.status not in ('entregue', 'nao_entregue', 'cancelado')
    and p.criado_em > now() - interval '15 days' and privado.codigo_zap(k.token) = p_codigo
  on conflict (token) do nothing
  returning token into achado;
  return achado;
end $$;

-- O que falta para enviar uma mensagem, já contada. null: não dá, ou acabaram as grátis.
create function public.zap_reservar(p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  -- A Meta dá 1.000 por número. A folga cobre o fuso dela e o que a loja mandar por outro caminho.
  gratis constant integer := 950;
  este_mes date := date_trunc('month', privado.hoje())::date;
  pedido public.pedidos;
  conversa privado.conversas_zap;
  z privado.whatsapp_lojas;
  conta jsonb;
begin
  select p.* into pedido from public.pedido_links k join public.pedidos p on p.id = k.pedido_id where k.token = p_token;
  select * into conversa from privado.conversas_zap where token = p_token and aberta_ate > now() + interval '1 minute';
  select * into z from privado.whatsapp_lojas where loja_id = pedido.empresa_id;
  select jsonb_build_object('loja', c.loja_id, 'numero_id', c.numero_id, 'acesso', s.decrypted_secret, 'para', conversa.para,
    'por_id', conversa.por_id, 'numero', pedido.numero) into conta
  from privado.contas_zap c join vault.decrypted_secrets s on s.id = c.segredo_id where c.loja_id = pedido.empresa_id;
  -- Depois do último aviso, o telefone não faz mais falta aqui.
  if pedido.status in ('entregue', 'nao_entregue', 'cancelado') then
    delete from privado.conversas_zap where token = p_token;
  end if;
  if conversa.token is null or conta is null then
    return null;
  end if;
  insert into privado.envios_zap (loja_id, mes) values (pedido.empresa_id, este_mes) on conflict do nothing;
  update privado.envios_zap set total = total + 1
  where loja_id = pedido.empresa_id and mes = este_mes
    and (total < gratis or z.passa_das_gratis and privado.fim_do_teste(z) <= privado.hoje());
  return case when found then conta end;
end $$;

-- ----------------------------------------------------------------------- os avisos

-- Os mesmos textos da prévia em src/telas/WhatsApp.tsx. Sem o código de entrega: a loja também lê esta conversa.
create function privado.texto_do_zap(antes public.pedidos, agora public.pedidos, out aviso text, out texto text)
language plpgsql stable security definer set search_path = '' as $$
declare
  pedido text := 'nº ' || agora.numero;
begin
  if agora.status <> antes.status and agora.status = 'cancelado' then
    aviso := 'cancelado';
    texto := 'Seu pedido ' || pedido || ' foi cancelado.' || coalesce(' ' || privado.texto_do_motivo(agora.motivo), '') || case
      when agora.pix_automatico and agora.pagamento = 'credito' then ' O valor volta sozinho para o seu cartão.'
      when agora.pix_automatico then ' O Pix volta sozinho para a sua conta.' else '' end || ' Se tiver dúvida, é só responder aqui.';
  elsif agora.status <> antes.status and agora.status = 'nao_entregue' then
    aviso := 'cancelado';
    texto := 'Não conseguimos entregar o pedido ' || pedido || '. Responda aqui para resolver.';
  elsif agora.status <> antes.status and agora.status = 'entregue' then
    aviso := 'entregue';
    texto := 'Pedido ' || pedido || case when agora.retirada then ' retirado' else ' entregue' end || '. Bom apetite!';
  elsif agora.status <> antes.status and agora.status = 'coletado' then
    aviso := 'saiu';
    texto := 'Saiu para entrega! ' || coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você com o pedido ' || pedido || '.'
      || case when agora.entregador_id is not null then ' Tenha em mãos o código de entrega, que está na página do pedido.' else '' end;
  elsif agora.retirada and agora.pronto and not antes.pronto then
    aviso := 'pronto';
    texto := 'Seu pedido ' || pedido || ' está pronto. Pode buscar em ' || agora.loja_nome || '.';
  elsif antes.confirmado_em is null and agora.confirmado_em is not null then
    aviso := 'aceito';
    texto := 'Pedido ' || pedido || ' aceito! ' || case
      when agora.pagamento in ('pix', 'credito') and agora.pix_confirmado_em is null then 'Falta pagar: abra a página do pedido para ' || agora.loja_nome || ' começar a preparar.'
      else agora.loja_nome || ' está cuidando dele.' end;
  elsif antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
    aviso := 'pago';
    texto := 'Pagamento confirmado. ' || agora.loja_nome || case when agora.agendado_para is null then ' já está preparando seu pedido.' else ' prepara para o horário marcado.' end;
  end if;
end $$;

create function privado.avisar_no_zap() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  link uuid := (select v.token from public.pedido_links k join privado.conversas_zap v using (token) where k.pedido_id = new.id);
  a record;
  url text;
  segredo text;
begin
  if link is null then
    return null;
  end if;
  select * into a from privado.texto_do_zap(old, new);
  if a.aviso is null then
    return null;
  end if;
  -- Aviso desligado, ou foi a própria pessoa que cancelou.
  if not exists (select 1 from privado.whatsapp_lojas where loja_id = new.empresa_id and a.aviso = any (avisos))
    or new.status = 'cancelado' and new.confirmado_em is null and new.fim_automatico is null and new.empresa_id not in (select public.minhas_empresas()) then
    if new.status in ('entregue', 'nao_entregue', 'cancelado') then
      delete from privado.conversas_zap where token = link;
    end if;
    return null;
  end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into segredo from vault.decrypted_secrets where name = 'push_segredo';
  if url is not null and segredo is not null then
    perform net.http_post(
      url := regexp_replace(url, '/enviar-push/?$', '/whatsapp'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-segredo', segredo),
      body := jsonb_build_object('token', link, 'texto', a.texto)
    );
  end if;
  return null;
end $$;
create trigger pedido_avisa_no_zap after update of status, confirmado_em, pix_confirmado_em, pronto on public.pedidos
  for each row execute function privado.avisar_no_zap();

-- Para a página do pedido: o número e o código da primeira mensagem. null: a loja não conectou, ou a conversa já começou.
create function privado.convite_zap(p public.pedidos, p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('numero', z.numero, 'codigo', privado.codigo_zap(p_token))
  from privado.contas_zap c join privado.whatsapp_lojas z using (loja_id)
  where c.loja_id = p.empresa_id and p.status not in ('entregue', 'nao_entregue', 'cancelado')
    and not exists (select 1 from privado.conversas_zap v where v.token = p_token)
$$;

create or replace function public.acompanhar(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', p.numero, 'status', p.status, 'confirmado', p.confirmado_em is not null, 'pronto', p.pronto,
    'criado_em', p.criado_em, 'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone, 'loja_slug', l.slug, 'cor', l.cor,
    'entregador_nome', split_part(p.entregador_nome, ' ', 1), 'entregador_veiculo', p.entregador_veiculo,
    -- A foto só aparece enquanto a pessoa está com o pedido.
    'entregador_foto', case when p.status in ('aceito', 'na_loja', 'coletado')
      then (select foto from public.contas where id = p.entregador_id) end,
    'entregador_nota', case when p.status in ('aceito', 'na_loja', 'coletado')
      then p.entregador_nota end,
    -- Até sair, vale o costume da loja. Se ela chamar entregador, vira entrega comum.
    'entrega_propria', p.entrega_propria or (p.status = 'recebido' and not p.retirada and coalesce(l.entrega_propria, false)),
    'retirada', p.retirada, 'loja_endereco', case when p.retirada then p.loja_endereco end,
    'cupom', c.cupom, 'desconto_centavos', c.desconto_centavos, 'nota', c.nota, 'nota_entrega', c.nota_entrega, 'comentario', c.comentario,
    'agendado_para', to_char(p.agendado_para at time zone privado.fuso(d.uf), 'YYYY-MM-DD"T"HH24:MI'),
    'para_depois', p.agendado_para is not null and p.lembrado_em is null,
    'fidelidade', case when c.selo is not null then jsonb_build_object(
      'selo', c.selo, 'pedidos', l.fidelidade_pedidos, 'porcento', l.fidelidade_porcento,
      'premio', (select jsonb_build_object('codigo', b.codigo, 'porcento', b.valor, 'valido_ate', b.valido_ate)
        from public.cupons b where b.pedido_id = p.id and (privado.cupom_valido(b.loja_id, b.codigo)).id is not null)
    ) end,
    -- Só enquanto espera. Vai em segundos, porque o relógio do celular pode estar errado.
    'resta_segundos', case when p.status = 'recebido' then extract(epoch from
      case when p.confirmado_em is null then privado.responde_ate(p) else privado.paga_ate(p) end - now())::int end,
    'fim_automatico', p.fim_automatico, 'sem_codigo', p.sem_codigo, 'motivo', p.motivo,
    'previsto_para', p.previsto_para, 'previsao_minutos', p.previsao_minutos,
    'tirados', p.tirados, 'mudanca_aceita', p.mudanca_aceita,
    'devolucao_centavos', p.devolucao_centavos, 'devolucao_pela_loja', p.devolucao_pela_loja,
    -- Os quatro números para dizer na porta. Se a própria loja leva, não precisa.
    'codigo', case when p.status in ('aceito', 'na_loja', 'coletado') and p.entregador_id is not null
      then (select e.codigo from privado.codigos_entrega e where e.pedido_id = p.id) end,
    -- null: sem celular no pedido, não há para onde mandar.
    'novidades', case when c.telefone is not null and l.id is not null
      then exists (select 1 from privado.novidades n where n.loja_id = l.id and n.telefone = c.telefone) end,
    'zap', privado.convite_zap(p, k.token),
    'taxa_centavos', p.taxa_centavos, 'total_centavos', c.valor_centavos,
    'pagamento', p.pagamento, 'troco_centavos', c.troco_centavos,
    'pix_informado', p.pix_informado_em is not null, 'pix_confirmado', p.pix_confirmado_em is not null,
    -- A chave só aparece quando é hora de pagar: loja aceitou e ainda não recebeu.
    'pix', case when p.pagamento = 'pix' and p.status = 'recebido' and p.confirmado_em is not null
        and p.pix_confirmado_em is null and l.chave_pix is not null
      then jsonb_build_object('chave', l.chave_pix, 'nome', d.nome, 'cidade', d.cidade,
        'automatico', exists (select 1 from privado.contas_mp m where m.loja_id = l.id)) end,
    -- Só na hora de pagar. Sem chave: a loja desligou o cartão, e a pessoa escolhe outra forma.
    'cartao', case when p.pagamento = 'credito' and privado.falta_pagar_pix(p) then jsonb_build_object(
      'chave', (select m.chave_publica from privado.contas_mp m where m.loja_id = l.id and m.credito_em is not null),
      'tem_pix', l.chave_pix is not null) end,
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

-- ----------------------------------------------------------------------- a fatura

create or replace function privado.fechar_faturas(so_empresa uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  config privado.cobranca;
  este_mes date := date_trunc('month', privado.hoje())::date;
  nova record;
begin
  select * into config from privado.cobranca;
  for nova in
    insert into public.faturas (
      empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, whatsapp_centavos, vence_em
    )
    select c.empresa_id, m.mes, k.pedidos, k.vendas, k.comissao, v.mensalidade, w.whatsapp,
      greatest((m.mes + interval '1 month')::date + config.dia_vencimento - 1, privado.hoje() + 5)
    from privado.contratos c
    join public.perfis p on p.id = c.empresa_id
    cross join lateral (
      select g::date as mes from generate_series(
        date_trunc('month', c.cobrar_desde), este_mes - interval '1 month', interval '1 month') g
    ) m
    cross join lateral (
      select count(*)::int as pedidos, coalesce(sum(base_centavos), 0) as vendas,
        coalesce(sum(valor_centavos), 0) as comissao
      from privado.comissoes x where x.empresa_id = c.empresa_id and x.mes = m.mes
    ) k
    -- Mês que começou no período grátis não paga mensalidade.
    cross join lateral (
      select case when c.cobrar_desde <= m.mes and p.situacao = 'aprovado'
        then (privado.preco(c.empresa_id, m.mes::timestamp at time zone 'America/Sao_Paulo')).mensalidade else 0 end
        as mensalidade
    ) v
    -- O mês que começou nos dias de teste também não paga os avisos no WhatsApp.
    cross join lateral (
      select case when p.situacao = 'aprovado' and exists (
        select 1 from privado.whatsapp_lojas z where z.loja_id = c.empresa_id and privado.fim_do_teste(z) <= m.mes
          and (z.desligada_em is null or privado.dia(z.desligada_em) >= m.mes)) then config.whatsapp_centavos else 0 end as whatsapp
    ) w
    where not exists (select 1 from public.lojas l where l.id = c.empresa_id and l.demonstracao)
      and (so_empresa is null or c.empresa_id = so_empresa) and k.comissao + v.mensalidade + w.whatsapp > 0
    on conflict (empresa_id, mes) do nothing
    returning *
  loop
    perform privado.avisar_equipe(nova.empresa_id, 'fatura', 'Fatura do iziFood',
      'R$ ' || replace(to_char(nova.total_centavos / 100.0, 'FM999999990.00'), '.', ',')
      || ', vence em ' || to_char(nova.vence_em, 'DD/MM') || '.', null, 'dono');
  end loop;
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.pode_ligar_zap, public.zap_guardar, public.zap_acesso, public.zap_desligar, public.zap_ouvir, public.zap_reservar
  from public, anon, authenticated;
grant execute on function public.pode_ligar_zap to authenticated;
grant execute on function public.zap_guardar, public.zap_acesso, public.zap_desligar, public.zap_ouvir, public.zap_reservar to service_role;
