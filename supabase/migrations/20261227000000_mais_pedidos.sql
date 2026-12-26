-- Uma seção no topo do cardápio: os mais pedidos, que o app conta sozinho, ou os itens que a loja escolher.
alter table public.lojas
  add column destaques_modo text not null default 'auto' check (destaques_modo in ('auto', 'escolhidos', 'nenhum')),
  -- Só no modo escolhidos, na ordem em que aparecem.
  add column destaques uuid[] not null default '{}' check (cardinality(destaques) <= 12),
  add column destaques_nome text not null default 'Destaques' check (char_length(trim(destaques_nome)) between 2 and 30);
grant insert (destaques_modo, destaques, destaques_nome), update (destaques_modo, destaques, destaques_nome) on public.lojas to authenticated;

-- Em quantos pedidos cada item saiu: quem leva 50 de uma vez conta uma. null: ainda não dá para dizer o que mais sai.
-- Olha só os últimos 300 pedidos, porque isto roda a cada visita ao cardápio.
create function privado.mais_pedidos(p_loja uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  with ultimos as (
    select id from public.pedidos
    where empresa_id = p_loja and status = 'entregue' and atualizado_em > now() - interval '60 days'
    order by atualizado_em desc limit 300
  ), contas as (
    select x.id, count(distinct i.pedido_id) as pedidos, sum(i.quantidade) as unidades
    from ultimos u join public.pedido_itens i on i.pedido_id = u.id
    join public.produtos x on x.id = i.produto_id and x.loja_id = p_loja and x.disponivel
    group by x.id having count(distinct i.pedido_id) >= 3
    order by pedidos desc, unidades desc, x.id limit 6
  )
  select case when count(*) >= 3 then array_agg(id order by pedidos desc, unidades desc, id) end from contas
$$;

create function privado.destaques(l public.lojas) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when cardinality(s.ids) > 0 then jsonb_build_object(
    'nome', case when l.destaques_modo = 'auto' then 'Mais pedidos' else trim(l.destaques_nome) end, 'produtos', to_jsonb(s.ids)) end
  from (select case l.destaques_modo
    when 'auto' then privado.mais_pedidos(l.id)
    when 'escolhidos' then (
      select array_agg(x.id order by d.n) from unnest(l.destaques) with ordinality d (id, n)
      join public.produtos x on x.id = d.id and x.loja_id = l.id and x.disponivel)
  end as ids) s
$$;

-- Para a loja ver o que o automático mostraria, antes de escolher.
create function public.mais_pedidos_da_loja(p_empresa_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return coalesce(privado.mais_pedidos(p_empresa_id), '{}');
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
    'pausada', coalesce(l.pausada_ate > now(), false) and l.aberta,
    'avaliacao', (select privado.nota_publica(n.media, n.total) from privado.nota_da_loja(l.id) n),
    'notas', privado.notas_da_loja(l.id), 'tempo', privado.tempo_da_loja(l.id),
    'destaques', privado.destaques(l),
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

revoke execute on function privado.mais_pedidos, privado.destaques, public.mais_pedidos_da_loja from public, anon, authenticated;
grant execute on function public.mais_pedidos_da_loja to authenticated;
