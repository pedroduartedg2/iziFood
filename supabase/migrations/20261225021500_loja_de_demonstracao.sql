-- Loja de demonstração: abre só pelo link, para o representante mostrar. Não entra na lista, na busca nem nas cidades.
-- Só quem opera o iziFood liga: a coluna fica fora do que a loja pode mudar.
alter table public.lojas add column demonstracao boolean not null default false;

create or replace function public.listar_lojas() returns table (
  slug text, nome text, descricao text, categoria text, cidade text, uf text, cidade_chave text,
  taxa_centavos integer, taxa_varia boolean, aberta boolean, abre text, foto text, avaliacao jsonb, cidades jsonb
)
language sql stable security definer set search_path = '' as $$
  select l.slug, p.nome, l.descricao, l.categoria, p.cidade, p.uf, p.cidade_chave,
    coalesce((select min((b ->> 'preco_centavos')::int) from jsonb_array_elements(l.bairros) b), l.taxa_centavos),
    (select count(distinct b ->> 'preco_centavos') > 1 from jsonb_array_elements(l.bairros) b),
    a.aberta, privado.proxima_abertura(l, p),
    coalesce(l.logo, (select x.foto from public.produtos x
      where x.loja_id = l.id and x.disponivel and x.foto is not null order by x.criado_em limit 1)),
    (select privado.nota_publica(n.media, n.total) from privado.nota_da_loja(l.id) n),
    l.cidades
  from public.lojas l
  join public.perfis p on p.id = l.id
  cross join lateral (select privado.aberta_agora(l, p) as aberta) a
  where p.situacao = 'aprovado' and not l.demonstracao
    and exists (select 1 from public.produtos x where x.loja_id = l.id and x.disponivel)
  order by a.aberta desc, p.nome
$$;

create or replace function public.buscar_produtos(p_busca text, p_cidade text default null) returns table (
  id uuid, nome text, descricao text, preco_centavos integer, varia boolean, foto text,
  loja text, loja_slug text, loja_cidade text, aberta boolean, abre text
)
language sql stable security definer set search_path = '' as $$
  with palavras as (
    -- "pizzas" também acha "pizza"
    select case when length(x) > 3 then rtrim(x, 's') else x end as palavra
    from unnest(string_to_array(privado.simples(left(p_busca, 60)), ' ')) x where x <> ''
  ), lojas as (
    select l.id, l.slug, p.nome, p.cidade, a.aberta, privado.proxima_abertura(l, p) as abre
    from public.lojas l
    join public.perfis p on p.id = l.id
    cross join lateral (select privado.aberta_agora(l, p) as aberta) a
    where p.situacao = 'aprovado' and not l.demonstracao and (nullif(p_cidade, '') is null or p.cidade_chave = p_cidade or exists (
      select 1 from jsonb_array_elements(l.cidades) c where public.chave_cidade(c ->> 'cidade', c ->> 'uf') = p_cidade
    ))
  )
  select x.id, x.nome, x.descricao, x.preco_centavos, jsonb_array_length(x.tamanhos) > 1, x.foto,
    l.nome, l.slug, l.cidade, l.aberta, l.abre
  from lojas l
  join public.produtos x on x.loja_id = l.id and x.disponivel
  cross join lateral (select privado.simples(x.nome) as nome,
    privado.simples(concat_ws(' ', x.nome, x.categoria, x.descricao)) as tudo) t
  where length(privado.simples(p_busca)) >= 2
    and not exists (select 1 from palavras where position(palavra in t.tudo) = 0)
  order by l.aberta desc,
    -- Quem tem a palavra no nome vem antes de quem só tem na descrição.
    exists (select 1 from palavras where position(palavra in t.nome) = 0), x.nome, l.nome
  limit 40
$$;

drop function public.admin_perfis();
create function public.admin_perfis() returns table (
  id uuid, tipo public.tipo_perfil, situacao text, nome text, telefone text, cidade text, uf text,
  endereco text, veiculo text, placa text, criado_em timestamptz, loja_slug text, vinculos text[],
  mensalidade_centavos integer, comissao_bps integer, preco_proprio boolean, pendencia text,
  nota numeric, avaliacoes integer, demonstracao boolean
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
        from privado.precos x where x.empresa_id = p.id order by x.id desc limit 1), false),
      privado.pendencia_entregador(p.id), n.media, n.total, coalesce(l.demonstracao, false)
    from public.perfis p
    left join public.lojas l on l.id = p.id
    cross join lateral privado.preco(p.id, now()) v
    cross join lateral (
      select * from privado.nota_da_loja(p.id) where p.tipo = 'empresa'
      union all select * from privado.nota_do_entregador(p.id) where p.tipo = 'entregador'
    ) n
    where p.situacao <> 'encerrado'
    order by p.criado_em desc
    limit 500;
end $$;

create function public.admin_demonstracao(p_id uuid, p_liga boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  update public.lojas set demonstracao = p_liga where id = p_id;
end $$;

-- Quem opera não é da equipe da loja. A marca passa pelo gatilho porque só a função acima consegue mudá-la.
create or replace function privado.limitar_atendente() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  livre text[] := case tg_table_name when 'lojas' then array['aberta', 'demonstracao'] else array['disponivel'] end;
  empresa uuid := (to_jsonb(new) ->> case tg_table_name when 'lojas' then 'id' else 'loja_id' end)::uuid;
begin
  if auth.uid() is null then
    return new; -- manutenção pelo painel do Supabase
  end if;
  if to_jsonb(new) - livre is distinct from to_jsonb(old) - livre then
    perform privado.exigir_papel(empresa, 'gerente');
  end if;
  if to_jsonb(new) -> 'chave_pix' is distinct from to_jsonb(old) -> 'chave_pix' then
    perform privado.exigir_papel(empresa, 'dono');
  end if;
  return new;
end $$;

revoke execute on function public.admin_perfis, public.admin_demonstracao from public, anon, authenticated;
grant execute on function public.admin_perfis, public.admin_demonstracao to authenticated;
