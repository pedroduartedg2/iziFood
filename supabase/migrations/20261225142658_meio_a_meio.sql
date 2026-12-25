-- Pizza meio a meio: a loja diz em quais seções o cliente pode juntar dois sabores do mesmo tamanho.
alter table public.lojas
  add column meio_secoes text[] not null default '{}' check (cardinality(meio_secoes) <= 30),
  -- media: metade do preço de cada sabor. maior: o preço do sabor mais caro.
  add column meio_preco text not null default 'media' check (meio_preco in ('media', 'maior'));
grant insert (meio_secoes, meio_preco), update (meio_secoes, meio_preco) on public.lojas to authenticated;

/* null: o produto não tem esse tamanho. */
create function privado.preco_no_tamanho(p public.produtos, p_tamanho text) returns integer
language sql immutable set search_path = '' as $$
  select case when p.tamanhos = '[]' and p_tamanho is null then p.preco_centavos
    else (select (t ->> 'preco_centavos')::int from jsonb_array_elements(p.tamanhos) t where t ->> 'nome' = p_tamanho) end
$$;

create or replace function privado.montar_itens(p_loja uuid, p_itens jsonb, out linhas jsonb, out subtotal bigint, out resumo text)
language plpgsql stable security definer set search_path = '' as $$
begin
  select jsonb_agg(to_jsonb(l)) into linhas from (
    select
      -- Meio a meio fica fora da conta de cada sabor nas vendas: é uma linha com o próprio nome.
      case when m.id is null then x.id end as produto_id,
      -- Os sabores em ordem, para a mesma pizza ter sempre o mesmo nome.
      case when m.id is null then x.nome
        else 'Meio a meio: ' || least(x.nome, m.nome) || ' + ' || greatest(x.nome, m.nome) end as nome,
      i.quantidade, nullif(trim(i.observacao), '') as observacao,
      nullif(concat_ws(', ', i.tamanho, nullif(array_to_string(i.escolhas, ', '), ''), nullif(array_to_string(i.adicionais, ', '), '')), '') as opcoes,
      case
        when i.metade is null then inteira.preco
        when m.id is null or inteira.preco is null or outra.preco is null then null -- o outro sabor saiu, ou não tem esse tamanho
        when loja.meio_preco = 'maior' then greatest(inteira.preco, outra.preco)
        else ceil((inteira.preco + outra.preco) / 2.0)::int
      end + extra.preco + partes.preco as preco
    from jsonb_to_recordset(p_itens)
      as i (produto_id uuid, quantidade integer, observacao text, tamanho text, adicionais text[], escolhas text[], metade uuid)
    join public.produtos x on x.id = i.produto_id and x.loja_id = p_loja and x.disponivel
    join public.lojas loja on loja.id = x.loja_id
    left join public.produtos m on m.id = i.metade and m.id <> x.id and m.loja_id = p_loja and m.disponivel
      and m.combo = '[]' and x.combo = '[]' and m.categoria = any (loja.meio_secoes) and x.categoria = any (loja.meio_secoes)
    cross join lateral (select privado.preco_no_tamanho(x, i.tamanho) as preco) inteira
    cross join lateral (select privado.preco_no_tamanho(m, i.tamanho) as preco) outra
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
    'cidades', l.cidades, 'meio_secoes', l.meio_secoes, 'meio_preco', l.meio_preco,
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
    'notas', privado.notas_da_loja(l.id), 'tempo', privado.tempo_da_loja(l.id),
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

revoke execute on function privado.preco_no_tamanho from public, anon, authenticated;
