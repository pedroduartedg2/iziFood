-- Link próprio da loja: endereço curto na raiz do site e logo.

-- Palavras que já são páginas do app.
alter table public.lojas add constraint lojas_slug_livre check (slug not in (
  'admin', 'api', 'assets', 'ajuda', 'app', 'contato', 'convite', 'entrar', 'izifood', 'loja', 'lojas',
  'painel', 'pedido', 'pedidos', 'privacidade', 'sobre', 'termos'
));
alter table public.lojas add column logo text check (logo like id::text || '/%');
grant insert (logo), update (logo) on public.lojas to authenticated;

create or replace function public.listar_lojas() returns table (
  slug text, nome text, descricao text, categoria text, cidade text, uf text, cidade_chave text,
  taxa_centavos integer, taxa_varia boolean, aberta boolean, abre text, foto text
)
language sql stable security definer set search_path = '' as $$
  select l.slug, p.nome, l.descricao, l.categoria, p.cidade, p.uf, p.cidade_chave,
    coalesce((select min((b ->> 'preco_centavos')::int) from jsonb_array_elements(l.bairros) b), l.taxa_centavos),
    (select count(distinct b ->> 'preco_centavos') > 1 from jsonb_array_elements(l.bairros) b),
    a.aberta, privado.proxima_abertura(l, p),
    coalesce(l.logo, (select x.foto from public.produtos x
      where x.loja_id = l.id and x.disponivel and x.foto is not null order by x.criado_em limit 1))
  from public.lojas l
  join public.perfis p on p.id = l.id
  cross join lateral (select privado.aberta_agora(l, p) as aberta) a
  where p.situacao = 'aprovado'
    and exists (select 1 from public.produtos x where x.loja_id = l.id and x.disponivel)
  order by a.aberta desc, p.nome
$$;

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
    'aberta', privado.aberta_agora(l, p), 'abre', privado.proxima_abertura(l, p),
    'produtos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'nome', x.nome, 'descricao', x.descricao, 'categoria', x.categoria,
        'preco_centavos', x.preco_centavos, 'foto', x.foto, 'tamanhos', x.tamanhos, 'adicionais', x.adicionais
      ) order by x.criado_em, x.id)
      from public.produtos x where x.loja_id = l.id and x.disponivel
    ), '[]')
  )
  from public.lojas l join public.perfis p on p.id = l.id
  where l.slug = p_slug
$$;
