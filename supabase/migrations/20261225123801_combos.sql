-- Combo: um produto feito de outros da mesma loja. Cada parte tem um ou mais produtos, e a pessoa leva um de cada.
-- [{"nome": "Bebida", "opcoes": [{"produto_id": "...", "tamanho": null, "preco_centavos": 0}]}]
-- preco_centavos é quanto essa opção soma no preço do combo.
create function public.combo_valido(lista jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(lista) <> 'array' then false else
    jsonb_array_length(lista) <= 12
    and not exists (
      select 1 from jsonb_array_elements(lista) g
      where case when jsonb_typeof(g) <> 'object' or jsonb_typeof(g -> 'opcoes') is distinct from 'array' then true else
        jsonb_typeof(g -> 'nome') is distinct from 'string'
        or length(trim(g ->> 'nome')) not between 1 and 40
        or jsonb_array_length(g -> 'opcoes') not between 1 and 30
        or exists (
          select 1 from jsonb_array_elements(g -> 'opcoes') o
          where jsonb_typeof(o) <> 'object'
            or coalesce(o ->> 'produto_id', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
            or coalesce(jsonb_typeof(o -> 'tamanho'), 'null') not in ('null', 'string')
            or jsonb_typeof(o -> 'preco_centavos') is distinct from 'number'
            or o ->> 'preco_centavos' !~ '^[0-9]{1,7}$'
        ) end
    )
  end
$$;

alter table public.produtos
  add column combo jsonb not null default '[]' check (public.combo_valido(combo)),
  add constraint produtos_combo_sem_tamanho check (combo = '[]' or tamanhos = '[]');
grant insert (combo), update (combo) on public.produtos to authenticated;

create or replace function privado.montar_itens(p_loja uuid, p_itens jsonb, out linhas jsonb, out subtotal bigint, out resumo text)
language plpgsql stable security definer set search_path = '' as $$
begin
  select jsonb_agg(to_jsonb(l)) into linhas from (
    select x.id as produto_id, x.nome, i.quantidade, nullif(trim(i.observacao), '') as observacao,
      nullif(concat_ws(', ', i.tamanho, nullif(array_to_string(i.escolhas, ', '), ''), nullif(array_to_string(i.adicionais, ', '), '')), '') as opcoes,
      case
        when jsonb_array_length(x.tamanhos) = 0 and i.tamanho is null then x.preco_centavos
        else (select (t ->> 'preco_centavos')::int from jsonb_array_elements(x.tamanhos) t where t ->> 'nome' = i.tamanho)
      end + extra.preco + partes.preco as preco
    from jsonb_to_recordset(p_itens)
      as i (produto_id uuid, quantidade integer, observacao text, tamanho text, adicionais text[], escolhas text[])
    join public.produtos x on x.id = i.produto_id and x.loja_id = p_loja and x.disponivel
    cross join lateral (
      select case when count(*) = coalesce(cardinality(i.adicionais), 0)
        then coalesce(sum((a ->> 'preco_centavos')::int), 0)::int end as preco
      from jsonb_array_elements(x.adicionais) a where a ->> 'nome' = any (i.adicionais)
    ) extra
    cross join lateral (
      -- Cada parte do combo pede uma escolha, na ordem do cadastro. Produto em falta não conta.
      select case when count(o.preco) = coalesce(cardinality(i.escolhas), 0) and count(o.preco) = jsonb_array_length(x.combo)
        then coalesce(sum(o.preco), 0)::int end as preco
      from jsonb_array_elements(x.combo) with ordinality g (parte, n)
      left join lateral (
        select (c.opcao ->> 'preco_centavos')::int as preco
        from jsonb_array_elements(g.parte -> 'opcoes') with ordinality c (opcao, ordem)
        join public.produtos y on y.id = (c.opcao ->> 'produto_id')::uuid
          and y.loja_id = p_loja and y.disponivel and y.combo = '[]'
        where concat_ws(' ', y.nome, c.opcao ->> 'tamanho') = i.escolhas[g.n::int]
          and case when y.tamanhos = '[]' then c.opcao ->> 'tamanho' is null
            else exists (select 1 from jsonb_array_elements(y.tamanhos) t where t ->> 'nome' = c.opcao ->> 'tamanho') end
        order by c.ordem limit 1
      ) o on true
    ) partes
    where i.quantidade between 1 and 50
  ) l where l.preco is not null;

  select sum((l ->> 'preco')::bigint * (l ->> 'quantidade')::int),
    string_agg((l ->> 'quantidade') || 'x ' || (l ->> 'nome')
      || coalesce(' - ' || (l ->> 'opcoes'), '') || coalesce(' (' || (l ->> 'observacao') || ')', ''), E'\n')
  into subtotal, resumo
  from jsonb_array_elements(linhas) l;
end $$;

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'cidades', l.cidades,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
    'aceita_credito', privado.aceita_credito(l.id),
    'retirada', l.retirada, 'endereco', case when l.retirada then p.endereco end,
    'tem_cupom', exists (
      select 1 from public.cupons c where c.loja_id = l.id and (privado.cupom_valido(l.id, c.codigo)).id is not null
    ),
    'agenda', exists (select 1 from privado.vagas(l, p)),
    'fidelidade', case when l.fidelidade_pedidos is not null
      then jsonb_build_object('pedidos', l.fidelidade_pedidos, 'porcento', l.fidelidade_porcento) end,
    'aberta', privado.aberta_agora(l, p), 'abre', privado.proxima_abertura(l, p),
    'avaliacao', (select privado.nota_publica(n.media, n.total) from privado.nota_da_loja(l.id) n),
    'produtos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'nome', x.nome, 'descricao', x.descricao, 'categoria', x.categoria,
        'preco_centavos', x.preco_centavos, 'foto', x.foto, 'tamanhos', x.tamanhos, 'adicionais', x.adicionais,
        'combo', x.combo
      ) order by x.criado_em, x.id)
      from public.produtos x where x.loja_id = l.id and x.disponivel
    ), '[]')
  )
  from public.lojas l join public.perfis p on p.id = l.id
  where l.slug = p_slug
$$;
