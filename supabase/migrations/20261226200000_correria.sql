-- A correria do dia: o que fica parado passa a cobrar resposta, e ninguém fica preso num pedido que não anda.

alter table public.pedidos
  -- O que vai ser cobrado ou já foi pago, sem dizer de quem. Quem entrega precisa saber antes de aceitar.
  add column total_centavos integer,
  -- A última vez que o iziFood lembrou alguém deste pedido.
  add column cobrado_em timestamptz,
  -- O iziFood cancelou sozinho, e por quê.
  add column fim_automatico text check (fim_automatico in ('sem_resposta', 'sem_pagamento')),
  -- Quem entregou disse que a pessoa não tinha o código.
  add column sem_codigo boolean not null default false,
  -- Quem a loja tirou deste pedido. Não vê nem pega o mesmo de novo.
  add column trocado_de uuid references public.perfis (id) on delete set null;
update public.pedidos p set total_centavos = c.valor_centavos from public.pedidos_cliente c where c.pedido_id = p.id;

create index pedidos_em_andamento on public.pedidos (status) where status in ('recebido', 'buscando', 'aceito', 'na_loja', 'coletado');

-- ---------------------------------------------------------------- bloqueio de cliente
create table privado.clientes_bloqueados (
  empresa_id uuid not null references public.perfis (id) on delete cascade,
  telefone text not null,
  nome text not null,
  conta_id uuid references auth.users (id) on delete set null,
  criado_em timestamptz not null default now(),
  primary key (empresa_id, telefone)
);
alter table privado.clientes_bloqueados enable row level security;
create index clientes_bloqueados_conta on privado.clientes_bloqueados (conta_id) where conta_id is not null;

create function public.bloquear_cliente(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  select * into pedido from public.pedidos where id = p_id;
  perform privado.exigir_papel(pedido.empresa_id, 'gerente');
  insert into privado.clientes_bloqueados (empresa_id, telefone, nome, conta_id)
  select pedido.empresa_id, c.telefone, c.nome, (select k.cliente_id from public.pedido_links k where k.pedido_id = pedido.id limit 1)
  from public.pedidos_cliente c where c.pedido_id = pedido.id and c.telefone is not null
  on conflict (empresa_id, telefone) do update set conta_id = coalesce(excluded.conta_id, clientes_bloqueados.conta_id);
  if not found then
    raise exception 'Este pedido não tem o telefone de quem pediu.';
  end if;
end $$;

create function public.desbloquear_cliente(p_empresa_id uuid, p_telefone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  delete from privado.clientes_bloqueados where empresa_id = p_empresa_id and telefone = p_telefone;
end $$;

create function public.clientes_bloqueados(p_empresa_id uuid) returns table (telefone text, nome text, criado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return query select b.telefone, b.nome, b.criado_em from privado.clientes_bloqueados b
    where b.empresa_id = p_empresa_id order by b.criado_em desc;
end $$;

-- ---------------------------------------------------------------- código de entrega
/** Quatro números que só quem pediu vê. Quem entrega digita na porta. */
create table privado.codigos_entrega (
  pedido_id uuid primary key references public.pedidos (id) on delete cascade,
  codigo text not null default lpad(floor(random() * 10000)::int::text, 4, '0'),
  erros smallint not null default 0
);
alter table privado.codigos_entrega enable row level security;

/** Tudo o que nasce junto com os dados de quem pediu. */
create function privado.receber_cliente() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set total_centavos = new.valor_centavos where id = new.pedido_id returning * into pedido;
  if pedido.origem <> 'catalogo' then
    return null;
  end if;
  if exists (
    select 1 from privado.clientes_bloqueados b
    where b.empresa_id = pedido.empresa_id and (b.telefone = new.telefone or b.conta_id = auth.uid())
  ) then
    raise exception 'Esta loja não está aceitando seus pedidos pelo app. Fale direto com ela.';
  end if;
  if not pedido.retirada then
    insert into privado.codigos_entrega (pedido_id) values (pedido.id);
  end if;
  return null;
end $$;
create trigger cliente_chegou after insert on public.pedidos_cliente
for each row execute function privado.receber_cliente();

-- ---------------------------------------------------------------- quem entrega
create or replace function public.aceitar_pedido(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
  pedido public.pedidos;
  falta text;
  limite integer;
begin
  -- Dois aceites da mesma pessoa, um de cada vez: senão os dois passariam pelo limite juntos.
  perform pg_advisory_xact_lock(hashtextextended('aceite ' || eu.id::text, 0));
  -- Dois aceites ao mesmo tempo: o segundo espera a trava, reavalia o where e não encontra nada.
  update public.pedidos p set
    status = 'aceito', entregador_id = eu.id, entregador_nome = eu.nome,
    entregador_telefone = eu.telefone, entregador_veiculo = eu.veiculo, entregador_placa = eu.placa,
    entregador_nota = (select case when n.total >= 5 then n.media end from privado.nota_do_entregador(eu.id) n),
    atualizado_em = now()
  where id = p_id and status = 'buscando' and trocado_de is distinct from eu.id and (
    (not so_fixos and cidade_chave = eu.cidade_chave)
    or exists (select 1 from public.entregadores_fixos f where f.empresa_id = p.empresa_id and f.entregador_id = eu.id)
  )
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Essa entrega não está mais disponível.';
  end if;
  falta := privado.falta_acertar(eu.id, pedido.empresa_id);
  if falta is not null then
    raise exception '%', falta;
  end if;
  -- Quem é da casa junta mais entregas na mesma saída.
  limite := case when exists (select 1 from public.entregadores_fixos f where f.empresa_id = pedido.empresa_id and f.entregador_id = eu.id) then 6 else 3 end;
  if (select count(*) from public.pedidos where entregador_id = eu.id and status in ('aceito', 'na_loja', 'coletado')) > limite then
    raise exception 'Você já está com % entregas. Termine uma para pegar outra.', limite;
  end if;
  perform privado.registrar(pedido.id, 'aceito');
  perform privado.avisar(pedido.empresa_id, pedido, 'aceito', eu.nome || ' aceitou a entrega',
    'Pedido nº ' || pedido.numero || ': está a caminho da loja.');
end $$;

/** O que quem entregou devolve à loja. O troco da loja volta sempre: na mão do cliente virou nota maior, e sem entrega nem saiu do bolso. */
create function privado.a_devolver(pedido public.pedidos, entregue boolean) returns integer
language sql stable security definer set search_path = '' as $$
  select nullif(greatest(
    case when pedido.troco_da_loja then greatest(coalesce(c.troco_centavos, 0) - c.valor_centavos, 0) else 0 end
    + case when entregue then c.valor_centavos - pedido.taxa_centavos else 0 end, 0), 0)
  from public.pedidos_cliente c where c.pedido_id = pedido.id and pedido.pagamento = 'dinheiro'
$$;

drop function public.avancar_entrega(uuid, public.status_pedido, boolean);
/** Devolve null quando deu certo, ou por que o código não serve. Não é um erro do banco porque o erro desfaria a conta das tentativas. */
create function public.avancar_entrega(p_id uuid, p_status public.status_pedido, p_troco_da_loja boolean default null, p_codigo text default null, p_sem_codigo boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  anterior public.status_pedido := case p_status
    when 'na_loja' then 'aceito'
    when 'coletado' then 'na_loja'
    when 'entregue' then 'coletado'
    when 'nao_entregue' then 'coletado'
  end;
  pedido public.pedidos;
  cliente public.pedidos_cliente;
  senha privado.codigos_entrega;
  sem boolean := false;
  troco integer;
  volta text := '';
begin
  if p_status = 'entregue' and exists (
    select 1 from public.pedidos where id = p_id and entregador_id = auth.uid() and status = 'coletado'
  ) then
    select * into senha from privado.codigos_entrega where pedido_id = p_id for update;
    sem := senha.codigo is not null and p_sem_codigo;
    if senha.codigo is not null and not sem then
      if p_codigo is null then
        -- Erro de verdade: o app antigo, aberto desde antes, não lê a resposta e acharia que entregou.
        raise exception 'Peça os 4 números do código para quem recebeu. Se não tiver onde digitar, feche e abra o app.';
      elsif senha.erros >= 5 then
        return 'O código foi errado muitas vezes. Use a opção de entregar sem o código.';
      elsif p_codigo <> senha.codigo then
        update privado.codigos_entrega set erros = erros + 1 where pedido_id = p_id;
        return 'Este não é o código. Confira os números com quem recebeu.';
      end if;
    end if;
  end if;
  update public.pedidos set status = p_status, sem_codigo = sem, atualizado_em = now()
  where id = p_id and entregador_id = auth.uid() and status = anterior
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Esta entrega já foi atualizada.';
  end if;
  if pedido.pagamento = 'dinheiro' and p_status <> 'na_loja' then
    select * into cliente from public.pedidos_cliente where pedido_id = pedido.id;
    troco := greatest(coalesce(cliente.troco_centavos, 0) - cliente.valor_centavos, 0);
    if p_status = 'coletado' and troco > 0 then
      -- Sem resposta, vale o mais comum: a loja manda o troco.
      update public.pedidos set troco_da_loja = coalesce(p_troco_da_loja, true) where id = pedido.id returning * into pedido;
      volta := case when pedido.troco_da_loja then ' Levou ' || privado.reais(troco) || ' de troco da loja.'
        else ' Vai usar o próprio dinheiro para o troco.' end;
    elsif p_status in ('entregue', 'nao_entregue') then
      update public.pedidos set devolver_centavos = privado.a_devolver(pedido, p_status = 'entregue')
      where id = pedido.id returning * into pedido;
      volta := coalesce(' Vai voltar com ' || privado.reais(pedido.devolver_centavos) || '.', '');
    end if;
  end if;
  perform privado.registrar(pedido.id, p_status::text);
  if sem then
    perform privado.registrar(pedido.id, 'sem_codigo');
  end if;
  perform privado.avisar(pedido.empresa_id, pedido, p_status::text,
    case p_status
      when 'na_loja' then pedido.entregador_nome || ' chegou para coletar'
      when 'coletado' then 'Pedido saiu para entrega'
      when 'entregue' then case when sem then 'Pedido entregue sem o código' else 'Pedido entregue' end
      else 'Entrega não realizada'
    end,
    'Pedido nº ' || pedido.numero || case p_status
      when 'na_loja' then ': pode entregar o pacote.'
      when 'coletado' then ': ' || pedido.entregador_nome || ' está indo até o cliente.'
      when 'entregue' then ': ' || pedido.entregador_nome
        || case when sem then ' disse que entregou, mas a pessoa não tinha o código. Na dúvida, confirme com ela.' else ' concluiu a entrega.' end
      else ': fale com ' || pedido.entregador_nome || ' para combinar a devolução.'
    end || volta);
  return null;
end $$;

-- ---------------------------------------------------------------- a loja resolve quando quem entrega some
create or replace function privado.pode_entregar(entregador public.perfis, pedido public.pedidos) returns boolean
language sql stable security definer set search_path = '' as $$
  select entregador.tipo = 'entregador' and entregador.situacao = 'aprovado' and pedido.trocado_de is distinct from entregador.id and (
    (not pedido.so_fixos and entregador.cidade_chave = pedido.cidade_chave)
    or exists (
      select 1 from public.entregadores_fixos f
      where f.empresa_id = pedido.empresa_id and f.entregador_id = entregador.id
    )
  )
$$;
create policy "quem a loja trocou não vê de novo" on public.pedidos as restrictive for select to authenticated
  using (status <> 'buscando' or trocado_de is distinct from (select auth.uid()));

create function public.trocar_entregador(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  antes public.pedidos;
  pedido public.pedidos;
begin
  select * into antes from public.pedidos
  where id = p_id and empresa_id in (select public.minhas_empresas()) and status in ('aceito', 'na_loja') for update;
  if antes.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  update public.pedidos set
    status = 'buscando', trocado_de = antes.entregador_id, entregador_id = null, entregador_nome = null, entregador_telefone = null,
    entregador_veiculo = null, entregador_placa = null, entregador_nota = null, atualizado_em = now()
  where id = p_id returning * into pedido;
  -- Os avisos antigos falam de quem não leva mais.
  delete from public.avisos where pedido_id = pedido.id and empresa_id = pedido.empresa_id and tipo in ('aceito', 'na_loja', 'entregador_parado');
  perform privado.registrar(pedido.id, 'entregador_trocado');
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar(antes.entregador_id, pedido, 'cancelado', 'A loja chamou outra pessoa',
    pedido.loja_nome || ' trocou quem leva o pedido nº ' || pedido.numero || '. Não precisa mais ir.');
  perform privado.avisar_entregadores(pedido, antes.entregador_id);
end $$;

-- Vale também para a entrega de quem pegou o pedido e não deu mais notícia.
create or replace function public.encerrar_entrega(p_id uuid, p_entregue boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  final public.status_pedido := case when p_entregue then 'entregue' else 'nao_entregue' end;
  pedido public.pedidos;
begin
  update public.pedidos set status = final, atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and status = 'coletado'
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, final::text);
  if pedido.entregador_id is not null then
    update public.pedidos set devolver_centavos = privado.a_devolver(pedido, p_entregue) where id = p_id returning * into pedido;
    perform privado.registrar(p_id, 'encerrado_pela_loja');
    perform privado.avisar(pedido.entregador_id, pedido, final::text, 'A loja encerrou a entrega nº ' || pedido.numero,
      pedido.loja_nome || case when p_entregue then ' confirmou que o pedido chegou.' else ' marcou que o pedido não foi entregue.' end
      || coalesce(' Falta devolver ' || privado.reais(pedido.devolver_centavos) || '.', ''));
  end if;
end $$;

-- ---------------------------------------------------------------- trava no "recebi o pix"
-- Com o Pix automático ligado, confirmar à mão cancela o código do app. Se a pessoa ainda não pagou, a loja faz de graça.
create or replace function public.confirmar_pix(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja uuid := (select empresa_id from public.pedidos where id = p_id);
begin
  if exists (select 1 from privado.contas_mp where loja_id = loja) then
    perform privado.exigir_papel(loja, 'gerente');
  end if;
  update public.pedidos set pix_confirmado_em = now(), atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and pagamento = 'pix'
    and pix_confirmado_em is null and status = 'recebido' and confirmado_em is not null;
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, 'pix_confirmado');
end $$;

-- ---------------------------------------------------------------- o que ficou parado
/** Está na hora de lembrar de novo? marcas: minutos contados de desde. Uma vez só em cada marca, mesmo que a rotina atrase. */
create function privado.hora_de_lembrar(desde timestamptz, cobrado timestamptz, marcas integer[], momento timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_or(momento >= desde + make_interval(mins => m) and (cobrado is null or cobrado < desde + make_interval(mins => m))), false)
  from unnest(marcas) m
$$;

/** Até quando a loja pode responder. Com hora marcada, até 15 minutos antes dela. */
create function privado.responde_ate(p public.pedidos) returns timestamptz
language sql immutable set search_path = '' as $$
  select greatest(p.criado_em + interval '15 minutes', p.agendado_para - interval '15 minutes')
$$;

/** Até quando a pessoa pode pagar pelo app. null: não cancela sozinho, porque o dinheiro pode já ter caído na loja. */
create function privado.paga_ate(p public.pedidos) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select greatest(p.confirmado_em + interval '30 minutes', p.agendado_para - interval '15 minutes')
  where p.origem = 'catalogo' and privado.falta_pagar_pix(p) and p.pix_informado_em is null
    and exists (select 1 from privado.contas_mp m where m.loja_id = p.empresa_id)
    -- Cartão em análise ou pagamento caindo agora: espera o Mercado Pago responder.
    and not exists (select 1 from privado.cobrancas_pix c where c.pedido_id = p.id and (c.situacao = 'paga' or c.credito and c.situacao in ('criando', 'esperando')))
$$;

create function privado.cuidar_dos_parados(momento timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.pedidos;
  quem text;
begin
  -- A loja não respondeu: a pessoa não fica esperando para sempre.
  for p in
    update public.pedidos x set status = 'cancelado', fim_automatico = 'sem_resposta', atualizado_em = now()
    where status = 'recebido' and confirmado_em is null and origem = 'catalogo' and privado.responde_ate(x) <= momento
    returning *
  loop
    perform privado.registrar(p.id, 'cancelado');
    perform privado.avisar(p.empresa_id, p, 'cancelado', 'Pedido nº ' || p.numero || ' cancelado sozinho',
      'Ninguém respondeu a tempo. Quem pediu já foi avisado.');
  end loop;
  -- A loja aceitou, e a pessoa não pagou.
  for p in
    update public.pedidos x set status = 'cancelado', fim_automatico = 'sem_pagamento', atualizado_em = now()
    where status = 'recebido' and confirmado_em is not null and pix_confirmado_em is null and origem = 'catalogo'
      and pagamento in ('pix', 'credito') and privado.paga_ate(x) <= momento
    returning *
  loop
    perform privado.registrar(p.id, 'cancelado');
    perform privado.avisar(p.empresa_id, p, 'cancelado', 'Pedido nº ' || p.numero || ' cancelado sozinho',
      'A pessoa não pagou a tempo. Não precisa preparar.');
  end loop;

  -- Lembretes. O tipo muda no último, para o celular tocar de novo em vez de só trocar o texto.
  for p in
    update public.pedidos x set cobrado_em = momento
    where status = 'recebido' and confirmado_em is null and origem = 'catalogo'
      and privado.hora_de_lembrar(privado.responde_ate(x) - interval '15 minutes', cobrado_em, array[4, 9], momento)
    returning *
  loop
    select nome into quem from public.pedidos_cliente where pedido_id = p.id;
    if privado.responde_ate(p) - momento > interval '7 minutes' then
      perform privado.avisar(p.empresa_id, p, 'esperando', quem || ' está esperando sua resposta',
        'Aceite ou recuse o pedido nº ' || p.numero || '.');
    else
      perform privado.avisar(p.empresa_id, p, 'ultima_chamada', 'Última chamada: pedido nº ' || p.numero,
        'Sem resposta, ele é cancelado em ' || greatest(ceil(extract(epoch from privado.responde_ate(p) - momento) / 60), 1) || ' minutos.');
    end if;
  end loop;
  for p in
    update public.pedidos x set cobrado_em = momento
    where status = 'recebido' and confirmado_em is not null and pix_confirmado_em is null and origem = 'catalogo'
      and pagamento in ('pix', 'credito') and privado.hora_de_lembrar(privado.paga_ate(x) - interval '30 minutes', cobrado_em, array[12], momento)
    returning *
  loop
    perform privado.recado_ao_cliente(p.id, 'Falta pagar seu pedido', p.loja_nome || ' só começa a preparar depois do pagamento. Toque para pagar.');
  end loop;

  -- Ninguém pegou a entrega.
  for p in
    update public.pedidos set cobrado_em = momento
    where status = 'buscando' and privado.hora_de_lembrar(atualizado_em, cobrado_em, array[5, 15, 30], momento)
    returning *
  loop
    insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
    select e.id, p.id, 'entrega_esperando', 'Entrega ainda esperando: ' || privado.reais(p.taxa_centavos), p.loja_nome || ' → ' || p.destino_bairro
    from public.perfis e where e.tipo = 'entregador' and e.online and privado.pode_entregar(e, p);
    perform privado.avisar(p.empresa_id, p, 'sem_entregador', 'Ninguém pegou o pedido nº ' || p.numero || ' ainda',
      'Chamamos os entregadores de novo. Se tiver pressa, leve você mesmo.');
  end loop;

  -- Pegou e não deu mais notícia.
  for p in
    update public.pedidos set cobrado_em = momento
    where status in ('aceito', 'na_loja') and privado.hora_de_lembrar(atualizado_em, cobrado_em, array[20], momento)
    returning *
  loop
    perform privado.avisar(p.empresa_id, p, 'entregador_parado', 'O pedido nº ' || p.numero || ' ainda está com você?',
      p.entregador_nome || case p.status when 'aceito' then ' aceitou há 20 minutos e não chegou.' else ' chegou há 20 minutos e não marcou que saiu.' end
      || ' Ligue ou troque de entregador.');
  end loop;
  for p in
    update public.pedidos set cobrado_em = momento
    where status = 'coletado' and privado.hora_de_lembrar(atualizado_em, cobrado_em, array[60], momento)
    returning *
  loop
    perform privado.avisar(p.empresa_id, p, 'entregador_parado', 'O pedido nº ' || p.numero || ' já chegou?',
      'Saiu há 1 hora e ninguém marcou a entrega. Se já chegou, encerre no pedido.');
    if p.entregador_id is not null then
      perform privado.avisar(p.entregador_id, p, 'entregador_parado', 'Já entregou o pedido nº ' || p.numero || '?', 'Marque no app para fechar a entrega.');
    end if;
  end loop;
end $$;
select cron.schedule('cuidar-dos-parados', '* * * * *', 'select privado.cuidar_dos_parados()');

-- ---------------------------------------------------------------- segundo passo de quem administra
/** Entrou só com a senha, mas a conta pede também o código do celular. */
create function privado.falta_o_codigo() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'aal', 'aal1') <> 'aal2'
    and exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;

create or replace function public.sou_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.administradores where id = auth.uid()) and not privado.falta_o_codigo()
$$;

/** null: não administra. 'codigo': falta digitar o código. 'senha': entra só com a senha. 'completo': com os dois passos. */
create function public.entrada_do_admin() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when privado.falta_o_codigo() then 'codigo'
    when exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then 'completo'
    else 'senha' end
  from privado.administradores where id = auth.uid()
$$;


-- ---------------------------------------------------------------- o que quem pediu vê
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
    'fim_automatico', p.fim_automatico, 'sem_codigo', p.sem_codigo,
    -- Os quatro números para dizer na porta. Se a própria loja leva, não precisa.
    'codigo', case when p.status in ('aceito', 'na_loja', 'coletado') and p.entregador_id is not null
      then (select e.codigo from privado.codigos_entrega e where e.pedido_id = p.id) end,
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

create or replace function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', case agora.fim_automatico when 'sem_resposta' then 'A loja não respondeu' when 'sem_pagamento' then 'Pedido cancelado, faltou pagar' else 'Pedido cancelado' end, 'corpo', case
        when agora.fim_automatico = 'sem_resposta' then agora.loja_nome || ' não respondeu a tempo. Nada foi cobrado, e você pode pedir em outra loja.'
        when agora.fim_automatico = 'sem_pagamento' then 'O tempo para pagar acabou. Se ainda quiser, é só pedir de novo.'
        when agora.pix_automatico and agora.pagamento = 'credito' then 'O valor volta sozinho para o seu cartão.'
        when agora.pix_automatico then 'O Pix volta sozinho para a sua conta.'
        when agora.pagamento = 'credito' and agora.pix_confirmado_em is not null then 'Fale com ' || agora.loja_nome || ' para receber o valor de volta.'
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
        'corpo', coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você.'
          || coalesce(' Na entrega, diga o código ' || case when agora.entregador_id is not null then (select e.codigo from privado.codigos_entrega e where e.pedido_id = agora.id) end || '.', ''))
    when agora.retirada and agora.pronto and not antes.pronto then
      jsonb_build_object('fim', false, 'titulo', 'Pedido pronto', 'corpo', 'Pode buscar em ' || agora.loja_nome || '.')
    when antes.confirmado_em is null and agora.confirmado_em is not null then case
      when agora.pagamento = 'pix' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta o Pix',
          'corpo', 'Toque para pagar e ' || agora.loja_nome || ' começar a preparar.')
      when agora.pagamento = 'credito' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta pagar',
          'corpo', 'Toque para colocar o cartão e ' || agora.loja_nome || ' começar a preparar.')
      else jsonb_build_object('fim', false, 'titulo', 'Pedido aceito', 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando.' else ' prepara para o horário marcado.' end) end
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', case agora.pagamento when 'credito' then 'Pagamento aprovado' else 'Pix recebido' end, 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando seu pedido.' else ' prepara para o horário marcado.' end)
  end
$$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.bloquear_cliente, public.desbloquear_cliente, public.clientes_bloqueados, public.trocar_entregador,
  public.avancar_entrega, public.entrada_do_admin from public, anon, authenticated;
grant execute on function public.bloquear_cliente, public.desbloquear_cliente, public.clientes_bloqueados, public.trocar_entregador,
  public.avancar_entrega, public.entrada_do_admin to authenticated;
