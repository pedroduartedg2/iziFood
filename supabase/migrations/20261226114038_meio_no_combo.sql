-- Meio a meio dentro do combo: quando a parte deixa escolher entre pizzas do mesmo tamanho, a pessoa pode levar dois sabores.
-- Vale nas seções em que a loja já ligou o meio a meio.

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
        with sabores as (
          select y.id, y.nome, c.opcao ->> 'tamanho' as tamanho, (c.opcao ->> 'preco_centavos')::int as preco, c.ordem,
            y.categoria = any (loja.meio_secoes) as divide
          from jsonb_array_elements(g.parte -> 'opcoes') with ordinality c (opcao, ordem)
          join public.produtos y on y.id = (c.opcao ->> 'produto_id')::uuid
            and y.loja_id = p_loja and y.disponivel and y.combo = '[]'
          where case when y.tamanhos = '[]' then c.opcao ->> 'tamanho' is null
            else exists (select 1 from jsonb_array_elements(y.tamanhos) t where t ->> 'nome' = c.opcao ->> 'tamanho') end
        )
        select z.preco from (
          select s.preco, s.ordem from sabores s where concat_ws(' ', s.nome, s.tamanho) = i.escolhas[g.n::int]
          union all
          -- Dois sabores do mesmo tamanho na mesma pizza. O que cada um soma no combo segue a regra da loja.
          select case when loja.meio_preco = 'maior' then greatest(a.preco, b.preco) else ceil((a.preco + b.preco) / 2.0)::int end, 1000
          from sabores a join sabores b on b.id <> a.id and b.tamanho is not distinct from a.tamanho
          where a.divide and b.divide
            and concat_ws(' ', 'Meio a meio: ' || a.nome || ' + ' || b.nome, a.tamanho) = i.escolhas[g.n::int]
        ) z order by z.ordem limit 1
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
