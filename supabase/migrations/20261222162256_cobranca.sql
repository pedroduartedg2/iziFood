-- Cobrança das lojas: mensalidade e comissão sobre pedidos do catálogo entregues.
-- Tudo começa em zero. Quem opera o iziFood define os valores em /admin.
-- As datas de cobrança seguem o horário de Brasília.

create function privado.hoje() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

create table privado.cobranca (
  unica boolean primary key default true check (unica),
  dias_gratis integer not null default 30 check (dias_gratis between 0 and 365),
  dia_vencimento integer not null default 10 check (dia_vencimento between 1 and 28),
  tolerancia_dias integer not null default 5 check (tolerancia_dias between 0 and 60),
  chave_pix text check (length(chave_pix) between 5 and 77 and chave_pix !~ '\s'),
  recebedor text check (length(recebedor) <= 80),
  cidade text check (length(cidade) <= 80)
);
insert into privado.cobranca default values;

-- Guarda cada mudança: a mensalidade usa o preço do dia 1º, e a comissão, o do momento da entrega.
-- empresa_id null é o preço padrão. Valor null numa loja significa "usar o padrão".
create table privado.precos (
  id bigint generated always as identity primary key,
  empresa_id uuid references public.perfis (id) on delete cascade,
  mensalidade_centavos integer check (mensalidade_centavos between 0 and 1000000),
  comissao_bps integer check (comissao_bps between 0 and 5000), -- 800 = 8%
  criado_em timestamptz not null default now(),
  check (empresa_id is not null or (mensalidade_centavos is not null and comissao_bps is not null))
);
create index precos_empresa on privado.precos (empresa_id, id desc);

create table privado.contratos (
  empresa_id uuid primary key references public.perfis (id) on delete cascade,
  cobrar_desde date not null
);
insert into privado.contratos select id, privado.hoje() + 30 from public.perfis
  where tipo = 'empresa' and situacao = 'aprovado';

create table privado.comissoes (
  pedido_id uuid primary key references public.pedidos (id) on delete cascade,
  empresa_id uuid not null references public.perfis (id) on delete cascade,
  mes date not null,
  base_centavos integer not null, -- só os produtos: a taxa de entrega é do entregador
  valor_centavos integer not null
);
create index comissoes_mes on privado.comissoes (empresa_id, mes);

create table public.faturas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.perfis (id) on delete cascade,
  mes date not null,
  pedidos integer not null,
  vendas_centavos bigint not null,
  comissao_centavos bigint not null,
  mensalidade_centavos integer not null,
  total_centavos bigint not null generated always as (comissao_centavos + mensalidade_centavos) stored,
  vence_em date not null,
  informada_em timestamptz, -- a loja avisou que pagou
  paga_em timestamptz,      -- o iziFood conferiu
  criado_em timestamptz not null default now(),
  unique (empresa_id, mes)
);
alter table public.faturas enable row level security;
revoke all on public.faturas from anon, authenticated;
grant select on public.faturas to authenticated;
create policy "dono vê as faturas" on public.faturas for select to authenticated
  using (empresa_id in (select public.minhas_empresas('dono')));

create function privado.preco(empresa uuid, momento timestamptz, out mensalidade integer, out comissao integer)
language sql stable security definer set search_path = '' as $$
  select coalesce(l.mensalidade_centavos, g.mensalidade_centavos, 0), coalesce(l.comissao_bps, g.comissao_bps, 0)
  from (select 1) x
  left join lateral (
    select * from privado.precos where empresa_id = empresa and criado_em <= momento order by id desc limit 1
  ) l on true
  left join lateral (
    select * from privado.precos where empresa_id is null and criado_em <= momento order by id desc limit 1
  ) g on true
$$;

create function privado.registrar_comissao() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  base integer;
  bps integer;
begin
  if not exists (
    select 1 from privado.contratos where empresa_id = new.empresa_id and cobrar_desde <= privado.hoje()
  ) then
    return null;
  end if;
  select c.valor_centavos - new.taxa_centavos into base from public.pedidos_cliente c where c.pedido_id = new.id;
  bps := (privado.preco(new.empresa_id, now())).comissao;
  insert into privado.comissoes (pedido_id, empresa_id, mes, base_centavos, valor_centavos)
  values (new.id, new.empresa_id, date_trunc('month', privado.hoje())::date, base, round(base::numeric * bps / 10000))
  on conflict do nothing;
  return null;
end $$;
create trigger pedido_entregue after update of status on public.pedidos
  for each row when (new.status = 'entregue' and old.status <> 'entregue' and new.origem = 'catalogo')
  execute function privado.registrar_comissao();

-- Fecha os meses que já acabaram. Roda quando a loja ou o admin abre a cobrança, e repetir não duplica.
create function privado.fechar_faturas(so_empresa uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  config privado.cobranca;
  este_mes date := date_trunc('month', privado.hoje())::date;
  nova record;
begin
  select * into config from privado.cobranca;
  for nova in
    insert into public.faturas (
      empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em
    )
    select c.empresa_id, m.mes, k.pedidos, k.vendas, k.comissao, v.mensalidade,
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
    where (so_empresa is null or c.empresa_id = so_empresa) and k.comissao + v.mensalidade > 0
    on conflict (empresa_id, mes) do nothing
    returning *
  loop
    perform privado.avisar_equipe(nova.empresa_id, 'fatura', 'Fatura do iziFood',
      'R$ ' || replace(to_char(nova.total_centavos / 100.0, 'FM999999990.00'), '.', ',')
      || ', vence em ' || to_char(nova.vence_em, 'DD/MM') || '.', null, 'dono');
  end loop;
end $$;

-- Depois da tolerância o catálogo fecha. Avisar que pagou reabre até o iziFood conferir.
create function privado.em_atraso(empresa uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.faturas f, privado.cobranca c
    where f.empresa_id = empresa and f.paga_em is null and f.informada_em is null
      and f.vence_em + c.tolerancia_dias < privado.hoje()
  )
$$;

alter function privado.aberta_agora(public.lojas, public.perfis, timestamptz) rename to no_horario;
create function privado.aberta_agora(loja public.lojas, dono public.perfis, momento timestamptz default now())
returns boolean
language sql stable set search_path = '' as $$
  select privado.no_horario(loja, dono, momento) and not privado.em_atraso(loja.id)
$$;
alter function privado.proxima_abertura(public.lojas, public.perfis, timestamptz) rename to proximo_horario;
create function privado.proxima_abertura(loja public.lojas, dono public.perfis, momento timestamptz default now())
returns text
language sql stable set search_path = '' as $$
  select case when not privado.em_atraso(loja.id) then privado.proximo_horario(loja, dono, momento) end
$$;

-- --------------------------------------------------------------------- loja

-- Para mostrar o preço antes do cadastro.
create function public.precos() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mensalidade_centavos', p.mensalidade, 'comissao_bps', p.comissao, 'dias_gratis', c.dias_gratis)
  from privado.cobranca c, privado.preco(null, now()) p
$$;

create function public.cobranca_da_loja(p_empresa_id uuid) returns jsonb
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
      'pix', case when c.chave_pix is not null
        then jsonb_build_object('chave', c.chave_pix, 'nome', c.recebedor, 'cidade', c.cidade) end,
      'faturas', coalesce((
        select jsonb_agg(to_jsonb(f) || jsonb_build_object('vencida', f.paga_em is null and f.vence_em < privado.hoje())
          order by f.mes desc)
        from public.faturas f where f.empresa_id = p_empresa_id), '[]'))
    from privado.cobranca c, privado.preco(p_empresa_id, now()) p
  );
end $$;

create function public.informar_fatura(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  fatura public.faturas;
begin
  update public.faturas set informada_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas('dono')) and paga_em is null and informada_em is null
  returning * into fatura;
  if fatura.id is null then
    raise exception 'Esta fatura já foi atualizada.';
  end if;
  insert into public.avisos (usuario_id, tipo, titulo, corpo)
  select a.id, 'fatura_informada', 'Loja avisou que pagou a fatura', p.nome || '. Confira na sua conta.'
  from privado.administradores a, public.perfis p where p.id = fatura.empresa_id;
end $$;

-- -------------------------------------------------------------------- admin

create function privado.exigir_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.sou_admin() then
    raise exception 'Sua conta não administra o iziFood.' using errcode = '42501';
  end if;
end $$;

drop function public.admin_perfis();
create function public.admin_perfis() returns table (
  id uuid, tipo public.tipo_perfil, situacao text, nome text, telefone text, cidade text, uf text,
  endereco text, veiculo text, placa text, criado_em timestamptz, loja_slug text, vinculos text[],
  mensalidade_centavos integer, comissao_bps integer, preco_proprio boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return query
    select p.id, p.tipo, p.situacao, p.nome, p.telefone, p.cidade, p.uf, p.endereco, p.veiculo, p.placa,
      p.criado_em, l.slug,
      -- Outras unidades do mesmo dono, ou lojas em que o entregador é fixo.
      case p.tipo when 'empresa' then array(
        select distinct o.nome from public.equipe e
        join public.equipe e2 on e2.usuario_id = e.usuario_id and e2.papel = 'dono' and e2.empresa_id <> p.id
        join public.perfis o on o.id = e2.empresa_id
        where e.empresa_id = p.id and e.papel = 'dono'
      ) else array(
        select o.nome from public.entregadores_fixos f join public.perfis o on o.id = f.empresa_id
        where f.entregador_id = p.id order by o.nome
      ) end,
      v.mensalidade, v.comissao,
      coalesce((select x.mensalidade_centavos is not null or x.comissao_bps is not null
        from privado.precos x where x.empresa_id = p.id order by x.id desc limit 1), false)
    from public.perfis p
    left join public.lojas l on l.id = p.id
    cross join lateral privado.preco(p.id, now()) v
    order by p.criado_em desc
    limit 500;
end $$;

create or replace function public.admin_decidir(p_id uuid, p_situacao text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  alvo public.perfis;
  titulo text := case p_situacao when 'aprovado' then 'Cadastro aprovado' else 'Cadastro atualizado' end;
  corpo text := case p_situacao
    when 'aprovado' then 'Tudo certo, você já pode começar.'
    when 'bloqueado' then 'Seu cadastro foi suspenso.'
    else 'Seu cadastro voltou para análise.'
  end;
begin
  perform privado.exigir_admin();
  update public.perfis set situacao = p_situacao, online = online and p_situacao = 'aprovado'
  where id = p_id and situacao <> p_situacao
  returning * into alvo;
  if alvo.id is null then
    raise exception 'Este cadastro já foi atualizado.';
  end if;
  if alvo.tipo = 'entregador' then
    insert into public.avisos (usuario_id, tipo, titulo, corpo) values (p_id, 'cadastro', titulo, corpo);
    return;
  end if;
  if p_situacao = 'aprovado' then
    -- O período grátis conta da primeira aprovação.
    insert into privado.contratos (empresa_id, cobrar_desde)
    select p_id, privado.hoje() + dias_gratis from privado.cobranca on conflict do nothing;
  end if;
  perform privado.avisar_equipe(p_id, 'cadastro', titulo, corpo);
end $$;

create function public.admin_cobranca() returns jsonb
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
      'faturas', coalesce((
        select jsonb_agg(x.linha) from (
          select to_jsonb(f) || jsonb_build_object('nome', l.nome, 'telefone', l.telefone,
            'vencida', f.paga_em is null and f.vence_em < privado.hoje()) as linha
          from public.faturas f join public.perfis l on l.id = f.empresa_id
          -- Primeiro quem avisou que pagou, depois as abertas, por fim as pagas.
          order by f.paga_em is not null, f.informada_em is null, f.vence_em, l.nome limit 300
        ) x), '[]'))
    from privado.cobranca c, privado.preco(null, now()) p
  );
end $$;

create function public.admin_salvar_cobranca(
  p_mensalidade_centavos integer, p_comissao_bps integer, p_dias_gratis integer, p_dia_vencimento integer,
  p_tolerancia_dias integer, p_chave_pix text, p_recebedor text, p_cidade text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  antes record;
begin
  perform privado.exigir_admin();
  update privado.cobranca set dias_gratis = p_dias_gratis, dia_vencimento = p_dia_vencimento,
    tolerancia_dias = p_tolerancia_dias, chave_pix = nullif(trim(p_chave_pix), ''),
    recebedor = nullif(trim(p_recebedor), ''), cidade = nullif(trim(p_cidade), '');
  select * into antes from privado.preco(null, now());
  if (antes.mensalidade, antes.comissao) is distinct from (p_mensalidade_centavos, p_comissao_bps) then
    insert into privado.precos (mensalidade_centavos, comissao_bps, criado_em)
    values (p_mensalidade_centavos, p_comissao_bps, now());
    perform privado.avisar_equipe(c.empresa_id, 'preco', 'O preço do iziFood mudou', 'Veja em Loja, Plano e faturas.', null, 'dono')
    from privado.contratos c;
  end if;
end $$;

-- Os dois valores nulos: a loja volta para o preço padrão.
create function public.admin_preco_loja(p_empresa_id uuid, p_mensalidade_centavos integer, p_comissao_bps integer)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  insert into privado.precos (empresa_id, mensalidade_centavos, comissao_bps)
  values (p_empresa_id, p_mensalidade_centavos, p_comissao_bps);
  perform privado.avisar_equipe(p_empresa_id, 'preco', 'O preço do iziFood mudou', 'Veja em Loja, Plano e faturas.', null, 'dono');
end $$;

create function public.admin_decidir_fatura(p_id uuid, p_paga boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  fatura public.faturas;
begin
  perform privado.exigir_admin();
  update public.faturas set paga_em = case when p_paga then now() end,
    informada_em = case when p_paga then informada_em end
  where id = p_id and paga_em is null and (p_paga or informada_em is not null)
  returning * into fatura;
  if fatura.id is null then
    raise exception 'Esta fatura já foi atualizada.';
  end if;
  perform privado.avisar_equipe(fatura.empresa_id, 'fatura',
    case when p_paga then 'Pagamento confirmado' else 'Pagamento não encontrado' end,
    case when p_paga then 'Recebemos sua fatura. Obrigado!'
      else 'O Pix da fatura não caiu na nossa conta. Confira e pague de novo.' end, null, 'dono');
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.precos, public.cobranca_da_loja, public.informar_fatura, public.admin_perfis, public.admin_decidir,
  public.admin_cobranca, public.admin_salvar_cobranca, public.admin_preco_loja, public.admin_decidir_fatura
from public, anon, authenticated;
grant execute on function
  public.precos, public.cobranca_da_loja, public.informar_fatura, public.admin_perfis, public.admin_decidir,
  public.admin_cobranca, public.admin_salvar_cobranca, public.admin_preco_loja, public.admin_decidir_fatura
to authenticated;
