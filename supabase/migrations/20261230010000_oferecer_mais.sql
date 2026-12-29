-- Ao fechar a sacola, a loja oferece mais alguma coisa: o que combina, que o app escolhe, ou os itens que ela marcar.
alter table public.lojas
  add column oferta_modo text not null default 'auto' check (oferta_modo in ('auto', 'escolhidos', 'nenhum')),
  -- Só no modo escolhidos, na ordem em que aparecem.
  add column oferta uuid[] not null default '{}' check (cardinality(oferta) <= 6),
  add column oferta_titulo text not null default 'Que tal levar também?' check (char_length(trim(oferta_titulo)) between 2 and 40);
grant insert (oferta_modo, oferta, oferta_titulo), update (oferta_modo, oferta, oferta_titulo) on public.lojas to authenticated;

-- No automático vai o que mais saiu, do maior para o menor, e o aparelho tira o que não combina com a sacola.
-- Os mesmos limites dos mais pedidos: 60 dias e 300 pedidos, porque isto roda a cada visita ao cardápio.
create function privado.oferta(l public.lojas) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when l.oferta_modo <> 'nenhum' then jsonb_build_object(
    'titulo', trim(l.oferta_titulo), 'auto', l.oferta_modo = 'auto', 'produtos', case l.oferta_modo
      when 'auto' then coalesce((
        select jsonb_agg(c.id order by c.pedidos desc, c.id) from (
          select i.produto_id as id, count(distinct i.pedido_id) as pedidos
          from (
            select id from public.pedidos
            where empresa_id = l.id and status = 'entregue' and atualizado_em > now() - interval '60 days'
            order by atualizado_em desc limit 300
          ) u join public.pedido_itens i on i.pedido_id = u.id
          join public.produtos x on x.id = i.produto_id and x.loja_id = l.id and x.disponivel
          group by i.produto_id order by pedidos desc, i.produto_id limit 60
        ) c), '[]')
      else coalesce((
        select jsonb_agg(x.id order by d.n) from unnest(l.oferta) with ordinality d (id, n)
        join public.produtos x on x.id = d.id and x.loja_id = l.id and x.disponivel), '[]')
    end) end
$$;
revoke execute on function privado.oferta from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ver_loja(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'cidades', l.cidades, 'meio_secoes', l.meio_secoes, 'meio_preco', l.meio_preco,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
    'aceita_credito', privado.aceita_credito(l.id),
    'pix_automatico', l.chave_pix is not null and exists (select 1 from privado.contas_mp m where m.loja_id = l.id),
    'no_local', l.no_local, 'mesas', l.mesas,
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
    'oferta', privado.oferta(l),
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
$function$;
