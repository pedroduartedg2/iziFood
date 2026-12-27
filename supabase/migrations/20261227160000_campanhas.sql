-- De onde vêm os pedidos de cada loja: campanha, rede social, anúncio, busca, lista do iziFood ou link direto.
-- Nada aqui diz quem é a pessoa: a visita é só uma soma por dia, e a origem do pedido guarda por onde ele chegou.

create table privado.campanhas (
  loja_id uuid not null references public.lojas (id) on delete cascade,
  /** O nome como vai no link: sem acento, com hífen. Não muda, para os links já espalhados continuarem valendo. */
  chave text not null check (chave <> '' and length(chave) <= 60),
  nome text not null check (length(nome) between 1 and 60),
  /** Quanto a loja investiu, para saber quanto voltou. */
  gasto_centavos integer check (gasto_centavos between 1 and 100000000),
  /** Criada na tela. As outras apareceram sozinhas, pelo link que alguém abriu. */
  da_loja boolean not null default false,
  escondida boolean not null default false,
  criado_em timestamptz not null default now(),
  primary key (loja_id, chave)
);

create table privado.visitas_da_loja (
  loja_id uuid not null references public.lojas (id) on delete cascade,
  dia date not null,
  fonte text not null,
  meio text not null default '',
  campanha text not null default '',
  anuncio text not null default '',
  visitas integer not null default 1,
  primary key (loja_id, dia, fonte, meio, campanha, anuncio)
);

create table privado.origem_do_pedido (
  pedido_id uuid primary key references public.pedidos (id) on delete cascade,
  loja_id uuid not null references public.lojas (id) on delete cascade,
  fonte text not null,
  meio text not null default '',
  campanha text not null default '',
  anuncio text not null default '',
  termo text not null default ''
);
create index origem_do_pedido_campanha on privado.origem_do_pedido (loja_id, campanha);

alter table privado.campanhas enable row level security;
alter table privado.visitas_da_loja enable row level security;
alter table privado.origem_do_pedido enable row level security;

create function privado.limpo(texto text, tamanho integer) returns text
language sql immutable set search_path = '' as $$
  select trim(left(trim(regexp_replace(coalesce(texto, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), tamanho))
$$;
create function privado.chave_de_campanha(nome text) returns text
language sql immutable set search_path = '' as $$ select trim(left(replace(privado.simples(nome), ' ', '-'), 60), '-') $$;
create function privado.eh_anuncio(meio text) returns boolean
language sql immutable set search_path = '' as $$ select meio ~ '^(cpc|ppc|cpm|cpv|paid.*|ads?|anuncio|pago)$' $$;

/** O que veio no link, limpo e do mesmo jeito sempre. Campanha nova entra na lista da loja, até um limite. */
create function privado.ler_origem(p_loja uuid, p_origem jsonb) returns privado.origem_do_pedido
language plpgsql security definer set search_path = '' as $$
declare
  o privado.origem_do_pedido;
  nome text := privado.limpo(p_origem ->> 'campanha', 60);
begin
  o.loja_id := p_loja;
  o.fonte := coalesce(nullif(trim(left(regexp_replace(lower(coalesce(p_origem ->> 'fonte', '')), '[^a-z0-9.]+', '-', 'g'), 40), '-.'), ''), 'direto');
  o.meio := trim(left(regexp_replace(lower(coalesce(p_origem ->> 'meio', '')), '[^a-z0-9]+', '-', 'g'), 40), '-');
  o.campanha := privado.chave_de_campanha(nome);
  o.anuncio := privado.limpo(p_origem ->> 'anuncio', 80);
  o.termo := privado.limpo(p_origem ->> 'termo', 80);
  if o.campanha <> '' and not exists (select 1 from privado.campanhas c where c.loja_id = p_loja and c.chave = o.campanha) then
    -- Um link qualquer pode inventar nomes. Depois de 300, eles contam só para a fonte.
    if (select count(*) from privado.campanhas c where c.loja_id = p_loja and not c.da_loja) >= 300 then
      o.campanha := '';
    else
      insert into privado.campanhas (loja_id, chave, nome) values (p_loja, o.campanha, nome) on conflict do nothing;
    end if;
  end if;
  return o;
end $$;

create function public.visitar_loja(p_slug text, p_origem jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja record;
  o privado.origem_do_pedido;
  hoje date;
begin
  select l.id, (now() at time zone privado.fuso(p.uf))::date as hoje into loja
  from public.lojas l join public.perfis p on p.id = l.id
  where l.slug = p_slug and p.situacao = 'aprovado' and not l.demonstracao;
  -- Quem trabalha na loja abre o próprio link o tempo todo.
  if loja.id is null or exists (select 1 from public.equipe e where e.empresa_id = loja.id and e.usuario_id = auth.uid()) then
    return;
  end if;
  o := privado.ler_origem(loja.id, p_origem);
  hoje := loja.hoje;
  update privado.visitas_da_loja v set visitas = v.visitas + 1
  where v.loja_id = loja.id and v.dia = hoje and v.fonte = o.fonte and v.meio = o.meio and v.campanha = o.campanha and v.anuncio = o.anuncio;
  if found then
    return;
  end if;
  if (select count(*) from privado.visitas_da_loja v where v.loja_id = loja.id and v.dia = hoje) >= 300 then
    o.fonte := 'outros';
    o.meio := '';
    o.campanha := '';
    o.anuncio := '';
  end if;
  insert into privado.visitas_da_loja (loja_id, dia, fonte, meio, campanha, anuncio) values (loja.id, hoje, o.fonte, o.meio, o.campanha, o.anuncio)
  on conflict (loja_id, dia, fonte, meio, campanha, anuncio) do update set visitas = privado.visitas_da_loja.visitas + 1;
end $$;

/** Vem logo depois do pedido, à parte: se falhar, o pedido já está feito. Só vale a primeira vez. */
create function public.origem_do_meu_pedido(p_token uuid, p_origem jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido record;
  o privado.origem_do_pedido;
begin
  select p.id, p.empresa_id into pedido
  from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
  where k.token = p_token and p.origem = 'catalogo' and p.criado_em > now() - interval '1 hour';
  if pedido.id is null or exists (select 1 from privado.origem_do_pedido x where x.pedido_id = pedido.id) then
    return;
  end if;
  o := privado.ler_origem(pedido.empresa_id, p_origem);
  o.pedido_id := pedido.id;
  insert into privado.origem_do_pedido select o.* on conflict do nothing;
end $$;

/** Os pedidos entregues que vieram pelo cardápio, com a origem de cada um. Mesma conta da tela de vendas. */
create function privado.vendas_por_origem(p_empresa uuid, de timestamptz, ate timestamptz)
returns table (pedido_id uuid, quando timestamptz, valor integer, novo boolean, fonte text, pago boolean, campanha text, anuncio text, termo text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.atualizado_em, c.valor_centavos,
    c.telefone is not null and not exists (
      select 1 from public.pedidos_cliente c2 join public.pedidos p2 on p2.id = c2.pedido_id
      where c2.telefone = c.telefone and p2.empresa_id = p_empresa and p2.status = 'entregue' and p2.atualizado_em < p.atualizado_em),
    o.fonte, privado.eh_anuncio(o.meio), o.campanha, o.anuncio, o.termo
  from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
  left join privado.origem_do_pedido o on o.pedido_id = p.id
  where p.empresa_id = p_empresa and p.status = 'entregue' and p.origem = 'catalogo' and p.atualizado_em >= de and p.atualizado_em <= ate
$$;

create function privado.campanhas_em(p_empresa uuid, p_dias integer, momento timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = p_empresa);
  hoje date := (momento at time zone tz)::date;
  inicio date := hoje - (p_dias - 1);
begin
  if p_dias is null or p_dias not in (7, 30, 90) then
    raise exception 'Período inválido.';
  end if;
  return (
    with v as materialized (select * from privado.vendas_por_origem(p_empresa, inicio::timestamp at time zone tz, momento)),
    a as materialized (
      select x.fonte, privado.eh_anuncio(x.meio) as pago, x.campanha, x.visitas from privado.visitas_da_loja x
      where x.loja_id = p_empresa and x.dia between inicio and hoje
    ),
    origens as (
      select fonte, pago, sum(visitas) as visitas, sum(pedidos) as pedidos, sum(total) as total, sum(novos) as novos
      from (
        select fonte, pago, visitas, 0 as pedidos, 0 as total, 0 as novos from a
        union all select fonte, pago, 0, 1, valor, novo::int from v where fonte is not null
      ) x group by fonte, pago
    ),
    somas as (
      select campanha, sum(visitas) as visitas, sum(pedidos) as pedidos, sum(total) as total, sum(novos) as novos, array_agg(distinct fonte) as fontes
      from (
        select campanha, fonte, visitas, 0 as pedidos, 0 as total, 0 as novos from a
        union all select campanha, fonte, 0, 1, valor, novo::int from v
      ) x where campanha <> '' group by campanha
    )
    select jsonb_build_object(
      'slug', (select slug from public.lojas where id = p_empresa),
      'total', (select coalesce(sum(valor), 0) from v),
      'pedidos', (select count(*) from v),
      'visitas', (select coalesce(sum(visitas), 0) from a),
      'de_campanha', (select jsonb_build_object('total', coalesce(sum(valor), 0), 'pedidos', count(*), 'novos', count(*) filter (where novo)) from v where campanha <> ''),
      -- De antes de o app anotar, ou de quem fechou a página na hora.
      'sem_origem', (select count(*) from v where fonte is null),
      'origens', (select coalesce(jsonb_agg(to_jsonb(origens) order by total desc, visitas desc, fonte, pago), '[]') from origens),
      'campanhas', (select coalesce(jsonb_agg(jsonb_build_object(
          'chave', c.chave, 'nome', c.nome, 'da_loja', c.da_loja, 'visitas', coalesce(s.visitas, 0), 'pedidos', coalesce(s.pedidos, 0),
          'total', coalesce(s.total, 0), 'novos', coalesce(s.novos, 0), 'fontes', coalesce(to_jsonb(s.fontes), '[]')
        ) order by coalesce(s.total, 0) desc, coalesce(s.visitas, 0) desc, c.criado_em desc), '[]')
        from privado.campanhas c left join somas s on s.campanha = c.chave
        -- As que a loja criou ficam sempre à vista. As outras, só quando têm movimento no período.
        where c.loja_id = p_empresa and not c.escondida and (c.da_loja or s.campanha is not null))
    )
  );
end $$;

/** Uma campanha do começo ao fim, que é como se compara com o que foi gasto nela. */
create function privado.campanha_inteira(p_empresa uuid, p_chave text, momento timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = p_empresa);
  hoje date := (momento at time zone tz)::date;
  c privado.campanhas;
begin
  select * into c from privado.campanhas where loja_id = p_empresa and chave = p_chave;
  if c.chave is null then
    raise exception 'Campanha não encontrada.';
  end if;
  return (
    with v as materialized (select * from privado.vendas_por_origem(p_empresa, c.criado_em - interval '1 day', momento) where campanha = p_chave),
    a as materialized (select x.*, privado.eh_anuncio(x.meio) as pago from privado.visitas_da_loja x where x.loja_id = p_empresa and x.campanha = p_chave),
    fontes as (
      select fonte, pago, sum(visitas) as visitas, sum(pedidos) as pedidos, sum(total) as total from (
        select fonte, pago, visitas, 0 as pedidos, 0 as total from a union all select fonte, pago, 0, 1, valor from v
      ) x group by fonte, pago
    ),
    anuncios as (
      select anuncio as nome, sum(visitas) as visitas, sum(pedidos) as pedidos, sum(total) as total from (
        select anuncio, visitas, 0 as pedidos, 0 as total from a union all select anuncio, 0, 1, valor from v
      ) x where anuncio <> '' group by anuncio order by 4 desc, 2 desc, 1 limit 10
    ),
    termos as (select termo as nome, count(*) as pedidos, sum(valor) as total from v where termo <> '' group by termo order by 3 desc, 1 limit 10),
    itens as (
      select (array_agg(i.nome order by i.id desc))[1] as nome, sum(i.quantidade) as quantidade
      from v join public.pedido_itens i on i.pedido_id = v.pedido_id group by coalesce(i.produto_id::text, i.nome) order by 2 desc, 1 limit 3
    )
    select jsonb_build_object(
      'chave', c.chave, 'nome', c.nome, 'gasto', c.gasto_centavos, 'desde', (c.criado_em at time zone tz)::date,
      'visitas', (select coalesce(sum(visitas), 0) from a),
      'pedidos', (select count(*) from v), 'total', (select coalesce(sum(valor), 0) from v), 'novos', (select count(*) from v where novo),
      'fontes', (select coalesce(jsonb_agg(to_jsonb(fontes) order by total desc, visitas desc, fonte, pago), '[]') from fontes),
      'anuncios', (select coalesce(jsonb_agg(to_jsonb(anuncios) order by total desc, visitas desc, nome), '[]') from anuncios),
      'termos', (select coalesce(jsonb_agg(to_jsonb(termos) order by total desc, nome), '[]') from termos),
      'itens', (select coalesce(jsonb_agg(to_jsonb(itens) order by quantidade desc, nome), '[]') from itens),
      'dias', (
        select jsonb_agg(jsonb_build_object('dia', d::date, 'total', coalesce(x.total, 0), 'pedidos', coalesce(x.pedidos, 0)) order by d)
        from generate_series(hoje::timestamp - interval '13 days', hoje::timestamp, interval '1 day') d
        left join (select (quando at time zone tz)::date as dia, sum(valor) as total, count(*) as pedidos from v group by 1) x on x.dia = d::date
      )
    )
  );
end $$;

create function public.campanhas_da_loja(p_empresa_id uuid, p_dias integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return privado.campanhas_em(p_empresa_id, p_dias);
end $$;

create function public.ver_campanha(p_empresa_id uuid, p_chave text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return privado.campanha_inteira(p_empresa_id, p_chave);
end $$;

/** Devolve o nome que vai no link. */
create function public.criar_campanha(p_empresa_id uuid, p_nome text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  limpo text := privado.limpo(p_nome, 60);
  nova text := privado.chave_de_campanha(p_nome);
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if length(nova) < 2 then
    raise exception 'Dê um nome para a campanha, com pelo menos 2 letras.';
  end if;
  if not exists (select 1 from public.lojas where id = p_empresa_id) then
    raise exception 'Crie o catálogo da loja primeiro.';
  end if;
  if exists (select 1 from privado.campanhas where loja_id = p_empresa_id and chave = nova and da_loja and not escondida) then
    raise exception 'Você já tem uma campanha com esse nome.';
  end if;
  if (select count(*) from privado.campanhas where loja_id = p_empresa_id and da_loja and not escondida) >= 200 then
    raise exception 'Você chegou a 200 campanhas. Tire as que não usa mais.';
  end if;
  insert into privado.campanhas (loja_id, chave, nome, da_loja) values (p_empresa_id, nova, limpo, true)
  on conflict (loja_id, chave) do update set nome = excluded.nome, da_loja = true, escondida = false;
  return nova;
end $$;

/** O nome novo vale só na tela. O do link continua o mesmo. */
create function public.ajustar_campanha(p_empresa_id uuid, p_chave text, p_nome text, p_gasto_centavos integer default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if length(privado.limpo(p_nome, 60)) < 2 then
    raise exception 'Dê um nome para a campanha, com pelo menos 2 letras.';
  end if;
  if p_gasto_centavos not between 0 and 100000000 then
    raise exception 'Confira o valor gasto.';
  end if;
  update privado.campanhas set nome = privado.limpo(p_nome, 60), gasto_centavos = nullif(p_gasto_centavos, 0), da_loja = true
  where loja_id = p_empresa_id and chave = p_chave;
  if not found then
    raise exception 'Campanha não encontrada.';
  end if;
end $$;

/** Com pedido, só sai da lista: a venda continua contada em "De onde vieram". */
create function public.tirar_campanha(p_empresa_id uuid, p_chave text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if exists (select 1 from privado.origem_do_pedido where loja_id = p_empresa_id and campanha = p_chave)
    or exists (select 1 from privado.visitas_da_loja where loja_id = p_empresa_id and campanha = p_chave) then
    update privado.campanhas set escondida = true where loja_id = p_empresa_id and chave = p_chave;
  else
    delete from privado.campanhas where loja_id = p_empresa_id and chave = p_chave;
  end if;
end $$;

-- As visitas ficam um ano. Nome que apareceu sozinho e nunca vendeu sai depois de 90 dias parado.
select cron.schedule('limpar-visitas', '37 6 * * *', $$
  delete from privado.visitas_da_loja where dia < current_date - 365;
  delete from privado.campanhas c where not c.da_loja and c.criado_em < now() - interval '90 days'
    and not exists (select 1 from privado.origem_do_pedido o where o.loja_id = c.loja_id and o.campanha = c.chave)
    and not exists (select 1 from privado.visitas_da_loja v where v.loja_id = c.loja_id and v.campanha = c.chave and v.dia > current_date - 90);
$$);

revoke execute on function privado.limpo, privado.chave_de_campanha, privado.eh_anuncio, privado.ler_origem, privado.vendas_por_origem,
  privado.campanhas_em, privado.campanha_inteira, public.visitar_loja, public.origem_do_meu_pedido, public.campanhas_da_loja, public.ver_campanha,
  public.criar_campanha, public.ajustar_campanha, public.tirar_campanha from public, anon, authenticated;
grant execute on function public.visitar_loja, public.origem_do_meu_pedido to anon, authenticated;
grant execute on function public.campanhas_da_loja, public.ver_campanha, public.criar_campanha, public.ajustar_campanha, public.tirar_campanha to authenticated;
