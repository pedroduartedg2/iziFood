-- Renovação automática: a loja cadastra o cartão uma vez, e o Mercado Pago cobra todo mês o que estiver em aberto,
-- da mensalidade à renovação do plano anual. Lá é uma assinatura mensal, e a função pix acerta o valor antes de cada cobrança.
-- O número do cartão nunca passa por aqui.

create table privado.renovacoes (
  id uuid primary key default gen_random_uuid(),
  -- A loja pode sumir antes de a assinatura ser cancelada lá.
  empresa_id uuid references public.perfis (id) on delete set null,
  situacao text not null default 'criando' check (situacao in ('criando', 'ativa', 'cancelando', 'encerrada')),
  mp_id text unique,
  final text check (final ~ '^\d{4}$'),
  dia date not null, -- a próxima cobrança
  centavos integer, -- o valor que está marcado lá
  faturas uuid[] not null default '{}', -- o que esse valor paga
  por uuid references auth.users (id) on delete set null,
  cartao_em timestamptz not null default clock_timestamp(),
  criada_em timestamptz not null default now(),
  conferida_em timestamptz not null default now()
);
create unique index renovacoes_uma on privado.renovacoes (empresa_id) where situacao in ('criando', 'ativa');
create index renovacoes_empresa on privado.renovacoes (empresa_id);
create index renovacoes_por on privado.renovacoes (por);

-- Cada cobrança que o Mercado Pago fez, com as tentativas dela.
create table privado.debitos (
  mp_id text primary key,
  renovacao_id uuid not null references privado.renovacoes (id) on delete cascade,
  situacao text not null check (situacao in ('andando', 'recusada', 'paga')),
  faturas uuid[] not null,
  centavos integer not null,
  pagamento text,
  devolver_centavos integer not null default 0, -- o que foi cobrado a mais
  devolvida_em timestamptz,
  criada_em timestamptz not null default clock_timestamp()
);
create index debitos_renovacao on privado.debitos (renovacao_id);
alter table privado.renovacoes enable row level security;
alter table privado.debitos enable row level security;

-- O que a próxima cobrança paga. A renovação do anual entra na última cobrança antes de ele vencer.
-- Anual que a loja mensal só pediu para ver não entra, nem o que ela disse que já pagou.
create function privado.no_cartao(r privado.renovacoes, out ids uuid[], out centavos integer)
language sql stable security definer set search_path = '' as $$
  select case when x.total >= 100 then x.ids else '{}' end, case when x.total >= 100 then x.total else 0 end
  from (
    select coalesce(array_agg(f.id order by f.anual_de is not null, f.mes), '{}') as ids, coalesce(sum(f.total_centavos), 0)::int as total
    from public.faturas f
    join public.perfis p on p.id = f.empresa_id and p.situacao = 'aprovado'
    where f.empresa_id = r.empresa_id and f.paga_em is null and f.informada_em is null
      and (f.anual_de is null or (privado.plano_anual(f.empresa_id)).anual_ate < (r.dia + interval '1 month')::date)
      and not exists (select 1 from public.lojas l where l.id = f.empresa_id and l.demonstracao)
  ) x
$$;

-- O cartão atual foi recusado, e a fatura continua aberta.
create function privado.cartao_recusado(r privado.renovacoes) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.debitos d join public.faturas f on f.id = any (d.faturas)
    where d.renovacao_id = r.id and d.situacao = 'recusada' and d.criada_em > r.cartao_em and f.paga_em is null)
$$;

-- O dia em que o cartão paga esta fatura sozinho. Vazio: a loja precisa pagar.
create function privado.cartao_paga_em(f_id uuid) returns date
language sql stable security definer set search_path = '' as $$
  select r.dia from public.faturas f
  join privado.renovacoes r on r.empresa_id = f.empresa_id and r.situacao = 'ativa'
  cross join lateral privado.no_cartao(r) n
  where f.id = f_id and r.dia >= privado.hoje() and not privado.cartao_recusado(r)
    and (f.id = any (n.ids) or exists (select 1 from privado.debitos d
      where d.renovacao_id = r.id and d.situacao = 'andando' and f.id = any (d.faturas)))
$$;

-- No dia do vencimento das faturas. Nunca antes do dia 5, para dar tempo de fechar o mês e avisar.
create function privado.primeira_cobranca(empresa uuid) returns date
language sql stable security definer set search_path = '' as $$
  select case when d.este > privado.hoje() and exists (
      select 1 from public.faturas f where f.empresa_id = empresa and f.paga_em is null
        and (f.anual_de is null or (privado.plano_anual(empresa)).id is not null)
    ) then d.este
    else (date_trunc('month', greatest(privado.hoje(), k.cobrar_desde)) + interval '1 month')::date + d.dia - 1 end
  from privado.contratos k
  cross join lateral (
    select greatest(c.dia_vencimento, 5) as dia, date_trunc('month', privado.hoje())::date + greatest(c.dia_vencimento, 5) - 1 as este
    from privado.cobranca c
  ) d
  where k.empresa_id = empresa
$$;

-- --------------------------------------------------------------------- loja

-- Começa ou troca o cartão. Quem fala com o Mercado Pago é a função pix, em seguida.
create function public.ligar_renovacao(p_empresa_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r privado.renovacoes;
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  perform 1 from privado.contratos where empresa_id = p_empresa_id for update;
  if not found or exists (select 1 from public.lojas where id = p_empresa_id and demonstracao)
    or not exists (select 1 from public.perfis where id = p_empresa_id and situacao = 'aprovado') then
    raise exception 'A renovação automática fica disponível depois que a loja for aprovada.';
  end if;
  select * into r from privado.renovacoes where empresa_id = p_empresa_id and situacao in ('criando', 'ativa');
  if r.situacao = 'criando' then
    raise exception 'Ainda estamos conferindo o cartão anterior. Tente de novo em alguns minutos.';
  end if;
  if r.id is null then
    -- Muitos cartões seguidos é teste de cartão roubado.
    if (select count(*) from privado.renovacoes where empresa_id = p_empresa_id and criada_em > now() - interval '1 day') >= 5 then
      raise exception 'Já foram muitas tentativas hoje. Tente de novo amanhã, ou pague com Pix.';
    end if;
    insert into privado.renovacoes (empresa_id, dia, por)
    values (p_empresa_id, privado.primeira_cobranca(p_empresa_id), auth.uid()) returning * into r;
  end if;
  return r.id;
end $$;

create function public.desligar_renovacao(p_empresa_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  update privado.renovacoes set situacao = 'cancelando' where empresa_id = p_empresa_id and situacao in ('criando', 'ativa');
end $$;

-- ----------------------------------------------------- só a função pix chama

-- pausar: nada a cobrar, e o dia está chegando. Ela não fica parada o mês todo porque, com 90 dias de pausa, o Mercado Pago cancela.
create function public.renovacao_ver(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'mp_id', r.mp_id, 'situacao', r.situacao, 'dia', r.dia, 'criada_em', r.criada_em,
    'centavos', n.centavos, 'faturas', n.ids,
    'pausar', n.centavos = 0 and r.dia - privado.hoje() between 0 and 4,
    -- Sem nada em aberto ainda, a assinatura nasce com a mensalidade. No anual ela já está paga, e o valor só serve para abrir.
    'inicial', case when n.centavos > 0 then n.centavos when (privado.plano_anual(r.empresa_id)).id is not null then 100
      else greatest((privado.preco(r.empresa_id, now())).mensalidade, 100) end,
    'devolver', coalesce((select jsonb_agg(jsonb_build_object('id', d.mp_id, 'pagamento', d.pagamento, 'centavos', d.devolver_centavos))
      from privado.debitos d where d.renovacao_id = r.id and d.devolver_centavos > 0 and d.devolvida_em is null), '[]'))
  from privado.renovacoes r cross join lateral privado.no_cartao(r) n
  where r.id = p_id
$$;

-- Como ela ficou lá. Na primeira vez, está ligada.
create function public.renovacao_marcar(p_id uuid, p_mp_id text, p_dia date, p_centavos integer, p_faturas uuid[], p_final text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  antes privado.renovacoes;
begin
  select * into antes from privado.renovacoes where id = p_id for update;
  update privado.renovacoes set mp_id = p_mp_id, dia = coalesce(p_dia, dia), centavos = p_centavos, faturas = p_faturas,
    final = coalesce(p_final, final), conferida_em = now(),
    situacao = case when situacao = 'criando' then 'ativa' else situacao end
  where id = p_id and situacao <> 'encerrada';
  if antes.situacao = 'criando' then
    perform privado.preparar_renovacoes(antes.empresa_id);
    perform privado.avisar_equipe(antes.empresa_id, 'fatura', 'Renovação automática ligada',
      'O que estiver em aberto é cobrado no cartão todo dia ' || extract(day from coalesce(p_dia, antes.dia))
      || '. A gente avisa o valor antes, e você desliga quando quiser.', null, 'dono');
  end if;
end $$;

create function public.renovacao_trocar(p_id uuid, p_final text) returns void
language sql security definer set search_path = '' as $$
  update privado.renovacoes set final = p_final, cartao_em = clock_timestamp() where id = p_id and situacao = 'ativa'
$$;

create function public.renovacao_encerrar(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  antes privado.renovacoes;
begin
  select * into antes from privado.renovacoes where id = p_id for update;
  update privado.renovacoes set situacao = 'encerrada', conferida_em = now() where id = p_id;
  if antes.situacao = 'ativa' then
    perform privado.avisar_equipe(antes.empresa_id, 'fatura', 'A renovação automática parou',
      'O Mercado Pago não cobra mais o seu cartão. Cadastre de novo em Loja, Plano e faturas, ou pague com Pix.', null, 'dono');
  end if;
end $$;

-- Passou: quita o que o valor cobre e deixa o resto marcado para devolver. Recusou: a loja fica sabendo na primeira vez.
create function public.renovacao_debito(p_id uuid, p_mp_id text, p_situacao text, p_centavos integer, p_pagamento text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r privado.renovacoes;
  d privado.debitos;
  f public.faturas;
  antes text;
  sobra integer := p_centavos;
  loja text;
begin
  select * into r from privado.renovacoes where id = p_id for update;
  select * into d from privado.debitos where mp_id = p_mp_id for update;
  antes := d.situacao;
  if r.id is null or antes = 'paga' then
    return;
  end if;
  insert into privado.debitos (mp_id, renovacao_id, situacao, faturas, centavos, pagamento)
  values (p_mp_id, p_id, p_situacao, r.faturas, p_centavos, p_pagamento)
  on conflict (mp_id) do update set situacao = excluded.situacao, centavos = excluded.centavos, pagamento = excluded.pagamento
  returning * into d;
  select nome into loja from public.perfis where id = r.empresa_id;

  if p_situacao = 'recusada' and antes is distinct from 'recusada' and r.situacao = 'ativa'
    and exists (select 1 from public.faturas x where x.id = any (d.faturas) and x.paga_em is null) then
    perform privado.avisar_equipe(r.empresa_id, 'fatura', 'O cartão não passou',
      'Não deu para cobrar ' || privado.reais(p_centavos) || coalesce(' no cartão final ' || r.final, '')
      || '. Pague com Pix ou troque o cartão em Loja, Plano e faturas.', null, 'dono');
  end if;
  if p_situacao <> 'paga' then
    return;
  end if;
  for f in
    select * from public.faturas x where x.id = any (d.faturas) and x.paga_em is null order by x.anual_de is not null, x.mes for update
  loop
    -- Desligou, mas a cobrança já tinha saído: a dívida fica quitada, e os 12 meses novos não.
    if f.total_centavos <= sobra and (f.anual_de is null or r.situacao = 'ativa') then
      sobra := sobra - f.total_centavos;
      perform privado.pagar_fatura(f.id);
      perform privado.avisar_admins('fatura_paga', case when f.anual_de is null then 'Fatura paga: ' else 'Plano anual pago: ' end
        || privado.reais(f.total_centavos::int), loja || ', no cartão.');
    end if;
  end loop;
  if sobra > 0 then
    update privado.debitos set devolver_centavos = sobra where mp_id = p_mp_id;
  end if;
end $$;

create function public.renovacao_devolvida(p_mp_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d privado.debitos;
begin
  update privado.debitos set devolvida_em = now() where mp_id = p_mp_id and devolvida_em is null returning * into d;
  if d.mp_id is not null then
    perform privado.avisar_equipe((select empresa_id from privado.renovacoes where id = d.renovacao_id), 'fatura', 'Devolvemos ' || privado.reais(d.devolver_centavos),
      'O cartão foi cobrado a mais. O valor volta na fatura do cartão.', null, 'dono');
  end if;
end $$;

-- ------------------------------------------------------------------ rotinas

create function privado.acertar_renovacao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.chamar_pix(jsonb_build_object('renovacoes', jsonb_build_array(new.id)));
  return null;
end $$;
create trigger renovacao_desligada after update of situacao on privado.renovacoes
  for each row when (new.situacao = 'cancelando' and old.situacao <> 'cancelando') execute function privado.acertar_renovacao();

create function privado.loja_encerra_renovacao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update privado.renovacoes set situacao = 'cancelando' where empresa_id = new.id and situacao in ('criando', 'ativa');
  return null;
end $$;
create trigger perfil_encerra_renovacao after update of situacao on public.perfis
  for each row when (new.situacao = 'encerrado') execute function privado.loja_encerra_renovacao();

-- Uma vez por dia, e mais vezes perto da cobrança, com tentativa em curso ou quando o valor em aberto mudou.
create function privado.conferir_renovacoes() returns void
language plpgsql security definer set search_path = '' as $$
declare
  lista jsonb;
begin
  with escolhidas as (
    select r.id from privado.renovacoes r cross join lateral privado.no_cartao(r) n
    where r.conferida_em < now() - interval '4 minutes' and (
      r.situacao in ('criando', 'cancelando')
      or exists (select 1 from privado.debitos d where d.renovacao_id = r.id and d.devolver_centavos > 0 and d.devolvida_em is null)
      or r.situacao = 'ativa' and (
        r.conferida_em < now() - interval '23 hours'
        or n.centavos > 0 and (n.centavos, n.ids) is distinct from (r.centavos, r.faturas)
        or r.conferida_em < now() - interval '55 minutes' and (r.dia <= privado.hoje() + 1 or exists (select 1 from privado.debitos d
          where d.renovacao_id = r.id and d.situacao <> 'paga' and d.criada_em > now() - interval '15 days'))))
    order by r.conferida_em limit 20
  ), marcadas as (
    update privado.renovacoes r set conferida_em = now() from escolhidas e where r.id = e.id returning r.id
  )
  select jsonb_agg(id) into lista from marcadas;
  if lista is not null then
    perform privado.chamar_pix(jsonb_build_object('renovacoes', lista));
  end if;
end $$;
select cron.schedule('conferir-renovacoes', '*/5 * * * *', 'select privado.conferir_renovacoes()');

-- Três dias antes de cada cobrança, e também sete quando ela renova o anual.
create function privado.avisar_do_cartao() returns void
language sql security definer set search_path = '' as $$
  select privado.avisar_equipe(r.empresa_id, 'fatura', 'Cobrança no cartão em ' || r.dia - privado.hoje() || ' dias',
    privado.reais(n.centavos) || coalesce(' no cartão final ' || r.final, ' no seu cartão') || ', em ' || to_char(r.dia, 'DD/MM') || '.'
    || case when a.renova then ' Inclui mais 12 meses do plano anual.' else '' end
    || ' Para trocar o cartão ou desligar, abra Loja, Plano e faturas.', null, 'dono')
  from privado.renovacoes r
  cross join lateral privado.no_cartao(r) n
  cross join lateral (select exists (select 1 from public.faturas f where f.id = any (n.ids) and f.anual_de is not null) as renova) a
  where r.situacao = 'ativa' and n.centavos > 0 and (r.dia - privado.hoje() = 3 or a.renova and r.dia - privado.hoje() = 7)
$$;

-- Com cartão, a renovação nasce antes, para entrar na cobrança certa com tempo de avisar.
create or replace function privado.preparar_renovacoes(so_empresa uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.faturas as f (empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em, anual_de, anual_ate)
  select k.empresa_id, date_trunc('month', a.anual_ate + 1)::date, 0, 0, 0, v.valor, a.anual_ate,
    a.anual_ate + 1, (a.anual_ate + 1 + interval '1 year')::date - 1
  from privado.contratos k
  join public.perfis p on p.id = k.empresa_id and p.situacao = 'aprovado'
  cross join lateral privado.plano_anual(k.empresa_id) a
  cross join lateral (select privado.valor_anual(k.empresa_id) as valor) v
  where (so_empresa is null or k.empresa_id = so_empresa) and a.anual_ate <= privado.hoje()
    + case when exists (select 1 from privado.renovacoes r where r.empresa_id = k.empresa_id and r.situacao = 'ativa') then 40 else 30 end and v.valor > 0
    and not exists (select 1 from public.lojas l where l.id = k.empresa_id and l.demonstracao)
  -- O valor pode ter mudado. Com um código Pix valendo, ele fica como está.
  on conflict (empresa_id) where anual_de is not null and paga_em is null do update set mensalidade_centavos = excluded.mensalidade_centavos,
    mes = excluded.mes, vence_em = excluded.vence_em, anual_de = excluded.anual_de, anual_ate = excluded.anual_ate
  where f.informada_em is null and f.mensalidade_centavos <> excluded.mensalidade_centavos
    and not exists (select 1 from privado.cobrancas_pix x where x.fatura_id = f.id and x.situacao in ('criando', 'esperando'))
$$;

create or replace function privado.fechar_faturas(so_empresa uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  config privado.cobranca;
  este_mes date := date_trunc('month', privado.hoje())::date;
  nova record;
begin
  perform privado.preparar_renovacoes(so_empresa);
  select * into config from privado.cobranca;
  for nova in
    insert into public.faturas (
      empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, whatsapp_centavos, vence_em
    )
    select c.empresa_id, m.mes, k.pedidos, k.vendas, k.comissao, v.mensalidade, w.whatsapp,
      greatest((m.mes + interval '1 month')::date + config.dia_vencimento - 1, privado.hoje() + 5,
        -- Quem paga no cartão vence no dia da cobrança.
        (select r.dia from privado.renovacoes r where r.empresa_id = c.empresa_id and r.situacao = 'ativa' and r.dia <= privado.hoje() + 31))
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
      select case when c.cobrar_desde <= m.mes and p.situacao = 'aprovado' and privado.mes_tem_mensalidade(c.empresa_id, m.mes)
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
    on conflict (empresa_id, mes) where anual_de is null do nothing
    returning *
  loop
    perform privado.avisar_equipe(nova.empresa_id, 'fatura', 'Fatura do iziFood',
      'R$ ' || replace(to_char(nova.total_centavos / 100.0, 'FM999999990.00'), '.', ',')
      || coalesce(', no cartão em ' || to_char(privado.cartao_paga_em(nova.id), 'DD/MM'), ', vence em ' || to_char(nova.vence_em, 'DD/MM')) || '.', null, 'dono');
  end loop;
end $$;

create or replace function privado.cuidar_das_faturas() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.fechar_faturas();
  perform privado.avisar_equipe(f.empresa_id, 'fatura', m.titulo,
    'R$ ' || replace(to_char(f.total_centavos / 100.0, 'FM999999990.00'), '.', ',') || '. ' || m.corpo, null, 'dono')
  from public.faturas f
  cross join privado.cobranca c
  cross join lateral (select privado.hoje() - f.vence_em as atraso) d
  cross join lateral (select
    case
      when d.atraso = c.tolerancia_dias + 1 then 'Seu catálogo fechou'
      when d.atraso = c.tolerancia_dias then 'Último dia para pagar a fatura'
      when d.atraso = 0 then 'A fatura do iziFood vence hoje'
      when d.atraso = -3 then 'A fatura do iziFood vence em 3 dias'
    end as titulo,
    case
      when d.atraso = c.tolerancia_dias + 1 then 'Pague a fatura em Loja, Plano e faturas, e ele abre de novo.'
      when d.atraso = c.tolerancia_dias then 'Amanhã o catálogo fecha até o pagamento. Pague em Loja, Plano e faturas.'
      else 'Pague com Pix em Loja, Plano e faturas.'
    end as corpo) m
  where f.anual_de is null and f.paga_em is null and f.informada_em is null and m.titulo is not null
    and coalesce(privado.cartao_paga_em(f.id) > f.vence_em + c.tolerancia_dias, true);
  perform privado.avisar_dos_anuais();
  perform privado.avisar_do_cartao();
end $$;

create or replace function privado.avisar_dos_anuais() returns void
language plpgsql security definer set search_path = '' as $$
declare
  a record;
begin
  for a in
    select k.empresa_id, p.nome, f.anual_ate, f.anual_ate - privado.hoje() as falta, privado.reais(privado.valor_anual(k.empresa_id)) as valor
    from privado.contratos k
    join public.perfis p on p.id = k.empresa_id and p.situacao = 'aprovado'
    cross join lateral privado.plano_anual(k.empresa_id) f
    where f.anual_ate - privado.hoje() in (30, 15, 7, 3, 1, 0, -1, -3, -7, -15, -30)
      and not exists (select 1 from public.lojas l where l.id = k.empresa_id and l.demonstracao)
      and not exists (select 1 from public.faturas x
        where x.empresa_id = k.empresa_id and x.anual_de is not null and x.paga_em is null
          and (x.informada_em is not null or privado.cartao_paga_em(x.id) <= f.anual_ate))
  loop
    perform privado.avisar_equipe(a.empresa_id, 'anual',
      case
        when a.falta > 1 then 'Seu plano anual vence em ' || a.falta || ' dias'
        when a.falta = 1 then 'Seu plano anual vence amanhã'
        when a.falta = 0 then 'Seu plano anual vence hoje'
        when a.falta = -1 then 'Seu plano anual venceu'
        else 'Seu plano anual venceu há ' || -a.falta || ' dias'
      end,
      case
        when a.falta < 0 then 'Sua loja não recebe pedidos novos. Renove por ' || a.valor
          || ' em Loja, Plano e faturas, e ela volta assim que o pagamento for confirmado.'
        else 'Ele vale até ' || to_char(a.anual_ate, 'DD/MM/YYYY') || '. Sem renovar, a loja para de receber pedidos no dia seguinte. Renove por '
          || a.valor || ' em Loja, Plano e faturas. Os novos 12 meses só começam depois, e você não perde nenhum dia.'
      end, null, 'dono');
    if a.falta in (7, -1, -7) then
      perform privado.avisar_admins('anual_loja', a.nome || case when a.falta > 0 then ': plano anual vence em 7 dias'
        when a.falta = -1 then ': plano anual venceu' else ': plano anual venceu há 7 dias' end,
        'A loja ainda não renovou. Vale mandar uma mensagem.');
    end if;
  end loop;
end $$;

create or replace function public.cobranca_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  perform privado.fechar_faturas(p_empresa_id);
  return (
    select jsonb_build_object(
      'mensalidade_centavos', p.mensalidade, 'comissao_bps', p.comissao,
      'gratis_ate', (select k.cobrar_desde - 1 from privado.contratos k
        where k.empresa_id = p_empresa_id and k.cobrar_desde > privado.hoje()),
      'mes', (select jsonb_build_object('pedidos', count(*), 'vendas_centavos', coalesce(sum(base_centavos), 0),
          'comissao_centavos', coalesce(sum(valor_centavos), 0))
        from privado.comissoes where empresa_id = p_empresa_id and mes = date_trunc('month', privado.hoje())::date),
      'em_atraso', privado.em_atraso(p_empresa_id),
      'anual', (select jsonb_build_object('de', a.anual_de, 'ate', a.anual_ate, 'dias', a.anual_ate - privado.hoje(),
          'vencido', privado.anual_vencido(p_empresa_id))
        from privado.plano_anual(p_empresa_id) a where a.id is not null),
      -- 0: não oferece. Só para loja aprovada, porque o período conta da aprovação.
      'anual_centavos', case when exists (select 1 from privado.contratos k where k.empresa_id = p_empresa_id)
        then privado.valor_anual(p_empresa_id) else 0 end,
      -- em: a próxima cobrança. Sem cartão, quando seria a primeira.
      'cartao', (select jsonb_build_object('em', coalesce(r.dia, privado.primeira_cobranca(k.empresa_id)), 'final', r.final,
          'situacao', case when r.id is null then 'desligada' when r.situacao = 'criando' then 'ligando'
            when privado.cartao_recusado(r) then 'recusada' else 'ligada' end,
          'centavos', coalesce(n.centavos, 0), 'faturas', coalesce(to_jsonb(n.ids), '[]'))
        from privado.contratos k
        left join privado.renovacoes r on r.empresa_id = k.empresa_id and r.situacao in ('criando', 'ativa')
        left join lateral privado.no_cartao(r) n on r.id is not null
        where k.empresa_id = p_empresa_id and not exists (select 1 from public.lojas l where l.id = k.empresa_id and l.demonstracao)),
      'pix', case when c.chave_pix is not null
        then jsonb_build_object('chave', c.chave_pix, 'nome', c.recebedor, 'cidade', c.cidade) end,
      'faturas', coalesce((
        select jsonb_agg(to_jsonb(f) || jsonb_build_object('vencida', f.paga_em is null and f.vence_em < privado.hoje())
          order by f.mes desc, f.anual_de desc nulls last)
        from public.faturas f where f.empresa_id = p_empresa_id), '[]'))
    from privado.cobranca c, privado.preco(p_empresa_id, now()) p
  );
end $$;

create or replace function public.admin_cobranca() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  perform privado.fechar_faturas();
  return (
    select to_jsonb(c) - 'unica' || jsonb_build_object(
      'mensalidade_centavos', p.mensalidade, 'comissao_bps', p.comissao,
      'recebido_centavos', (select coalesce(sum(total_centavos), 0) from public.faturas where paga_em is not null),
      'mes_comissao_centavos', (select coalesce(sum(valor_centavos), 0) from privado.comissoes
        where mes = date_trunc('month', privado.hoje())::date),
      'anuais', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'nome', l.nome, 'anual', a.anual) order by a.anual ->> 'ate', l.nome)
        from privado.contratos k join public.perfis l on l.id = k.empresa_id and l.situacao <> 'encerrado'
        cross join lateral (select privado.resumo_anual(k.empresa_id) as anual) a where a.anual ->> 'ate' is not null), '[]'),
      'faturas', coalesce((
        select jsonb_agg(x.linha) from (
          select to_jsonb(f) || jsonb_build_object('nome', l.nome, 'telefone', l.telefone,
            'cartao_em', case when f.paga_em is null then privado.cartao_paga_em(f.id) end,
            'vencida', f.paga_em is null and f.vence_em < privado.hoje()) as linha
          from public.faturas f join public.perfis l on l.id = f.empresa_id
          -- O anual que ninguém pagou não é dívida.
          where f.anual_de is null or f.paga_em is not null and f.total_centavos > 0 or f.informada_em is not null
          -- Primeiro quem avisou que pagou, depois as abertas, por fim as pagas.
          order by f.paga_em is not null, f.informada_em is null, f.vence_em, l.nome limit 300
        ) x), '[]'))
    from privado.cobranca c, privado.preco(null, now()) p
  );
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.ligar_renovacao, public.desligar_renovacao, public.renovacao_ver, public.renovacao_marcar, public.renovacao_trocar,
  public.renovacao_encerrar, public.renovacao_debito, public.renovacao_devolvida
from public, anon, authenticated;
grant execute on function public.ligar_renovacao, public.desligar_renovacao to authenticated;
grant execute on function
  public.renovacao_ver, public.renovacao_marcar, public.renovacao_trocar, public.renovacao_encerrar, public.renovacao_debito, public.renovacao_devolvida
to service_role;
