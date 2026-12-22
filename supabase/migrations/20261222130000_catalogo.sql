-- Catálogo: a loja publica produtos, o cliente pede sem criar conta e acompanha por um link secreto.
-- Quem não tem login não lê nenhuma tabela. Tudo passa pelas funções públicas do fim do arquivo.

create table public.lojas (
  id uuid primary key references public.perfis (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 40),
  descricao text check (length(descricao) <= 160),
  categoria text not null check (length(trim(categoria)) between 2 and 40),
  taxa_centavos integer not null check (taxa_centavos between 0 and 100000),
  minimo_centavos integer not null default 0 check (minimo_centavos between 0 and 1000000),
  aberta boolean not null default false,
  criado_em timestamptz not null default now()
);

create table public.produtos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 2 and 80),
  descricao text check (length(descricao) <= 300),
  categoria text not null check (length(trim(categoria)) between 2 and 40),
  preco_centavos integer not null check (preco_centavos between 1 and 1000000),
  foto text check (foto like loja_id::text || '/%'), -- caminho no bucket "produtos"
  disponivel boolean not null default true,
  criado_em timestamptz not null default now()
);
create index produtos_loja on public.produtos (loja_id);

-- Nome e preço são copiados: mudar o cardápio não muda pedidos antigos.
create table public.pedido_itens (
  id bigint generated always as identity primary key,
  pedido_id uuid not null references public.pedidos (id) on delete cascade,
  produto_id uuid references public.produtos (id) on delete set null,
  nome text not null,
  preco_centavos integer not null,
  quantidade integer not null check (quantidade between 1 and 50),
  observacao text check (length(observacao) <= 140)
);
create index pedido_itens_pedido on public.pedido_itens (pedido_id);
create index pedido_itens_produto on public.pedido_itens (produto_id);

-- Fica fora de pedidos para o entregador nunca enxergar o link do cliente.
create table public.pedido_links (
  token uuid primary key,
  pedido_id uuid not null unique references public.pedidos (id) on delete cascade
);

-- Pedido do catálogo só vale depois que a loja confirma. O manual já nasce confirmado.
alter table public.pedidos add column confirmado_em timestamptz default now();

alter table public.lojas enable row level security;
alter table public.produtos enable row level security;
alter table public.pedido_itens enable row level security;
alter table public.pedido_links enable row level security;

revoke all on public.lojas, public.produtos, public.pedido_itens, public.pedido_links from anon, authenticated;
grant select on public.lojas, public.produtos, public.pedido_itens to authenticated;
grant insert (id, slug, descricao, categoria, taxa_centavos, minimo_centavos),
  update (slug, descricao, categoria, taxa_centavos, minimo_centavos, aberta) on public.lojas to authenticated;
grant insert (id, loja_id, nome, descricao, categoria, preco_centavos, foto, disponivel),
  update (nome, descricao, categoria, preco_centavos, foto, disponivel), delete on public.produtos to authenticated;

create policy "vê a própria loja" on public.lojas for select to authenticated
  using (id = (select auth.uid()));
create policy "empresa cria a própria loja" on public.lojas for insert to authenticated
  with check (id = (select p.id from public.perfis p where p.id = (select auth.uid()) and p.tipo = 'empresa'));
create policy "edita a própria loja" on public.lojas for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "cuida dos próprios produtos" on public.produtos for all to authenticated
  using (loja_id = (select auth.uid())) with check (loja_id = (select auth.uid()));
create policy "empresa vê os itens" on public.pedido_itens for select to authenticated
  using (exists (
    select 1 from public.pedidos p where p.id = pedido_id and p.empresa_id = (select auth.uid())
  ));

-- ----------------------------------------------------------------------- fotos

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produtos', 'produtos', true, 1048576, array['image/webp', 'image/jpeg', 'image/png']);

create policy "loja envia fotos na própria pasta" on storage.objects for insert to authenticated
  with check (bucket_id = 'produtos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "loja vê as próprias fotos" on storage.objects for select to authenticated
  using (bucket_id = 'produtos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "loja apaga as próprias fotos" on storage.objects for delete to authenticated
  using (bucket_id = 'produtos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ------------------------------------------------------------ ações da empresa

create function public.confirmar_pedido(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pedidos set confirmado_em = now(), atualizado_em = now()
  where id = p_id and empresa_id = auth.uid() and status = 'recebido' and confirmado_em is null;
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, 'confirmado');
end $$;

-- Igual à versão anterior, e chamar o entregador também confirma o pedido.
create or replace function public.chamar_entregador(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'buscando', atualizado_em = now(), confirmado_em = coalesce(confirmado_em, now())
  where id = p_id and empresa_id = auth.uid() and status = 'recebido'
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar_entregadores(pedido);
end $$;

-- ------------------------------------------------- funções públicas, sem login

create function public.listar_lojas() returns table (
  slug text, nome text, descricao text, categoria text, cidade text, uf text, cidade_chave text,
  taxa_centavos integer, minimo_centavos integer, aberta boolean, foto text
)
language sql stable security definer set search_path = '' as $$
  select l.slug, p.nome, l.descricao, l.categoria, p.cidade, p.uf, p.cidade_chave,
    l.taxa_centavos, l.minimo_centavos, l.aberta,
    (select x.foto from public.produtos x
     where x.loja_id = l.id and x.disponivel and x.foto is not null order by x.criado_em limit 1)
  from public.lojas l join public.perfis p on p.id = l.id
  where exists (select 1 from public.produtos x where x.loja_id = l.id and x.disponivel)
  order by l.aberta desc, p.nome
$$;

create function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos,
    'minimo_centavos', l.minimo_centavos, 'aberta', l.aberta,
    'produtos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'nome', x.nome, 'descricao', x.descricao, 'categoria', x.categoria,
        'preco_centavos', x.preco_centavos, 'foto', x.foto
      ) order by x.criado_em, x.id)
      from public.produtos x where x.loja_id = l.id and x.disponivel
    ), '[]')
  )
  from public.lojas l join public.perfis p on p.id = l.id
  where l.slug = p_slug
$$;

-- p_token nasce no aparelho do cliente. Se a internet cair e ele reenviar, o pedido não duplica.
-- p_total_centavos é o total que o cliente viu; se a loja mudou algum preço, ele precisa rever.
create function public.pedir(
  p_token uuid,
  p_slug text,
  p_itens jsonb,
  p_total_centavos integer,
  p_nome text,
  p_telefone text,
  p_endereco text,
  p_bairro text,
  p_pagamento public.forma_pagamento,
  p_complemento text default null,
  p_troco_centavos integer default null,
  p_observacao text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja public.lojas;
  dono public.perfis;
  pedido public.pedidos;
  subtotal bigint;
  achados integer;
  resumo text;
begin
  -- Trava por token: dois envios iguais ao mesmo tempo viram um só.
  perform pg_advisory_xact_lock(hashtextextended(p_token::text, 0));
  if exists (select 1 from public.pedido_links where token = p_token) then
    return;
  end if;

  select * into loja from public.lojas where slug = p_slug;
  if loja.id is null then
    raise exception 'Loja não encontrada.';
  end if;
  if not loja.aberta then
    raise exception 'A loja está fechada agora.';
  end if;
  select * into dono from public.perfis where id = loja.id;

  if p_pagamento = 'pago' then
    raise exception 'Escolha cartão ou dinheiro na entrega.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 50 then
    raise exception 'Sua sacola está vazia ou tem itens demais.';
  end if;
  -- Freio simples contra pedidos falsos em série.
  if (
    select count(*) from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.empresa_id = loja.id and p.status = 'recebido' and p.confirmado_em is null and c.telefone = p_telefone
  ) >= 3 then
    raise exception 'Você já tem pedidos esperando a confirmação desta loja.';
  end if;

  select count(x.id), sum(x.preco_centavos::bigint * i.quantidade),
    string_agg(i.quantidade || 'x ' || x.nome || coalesce(' (' || nullif(trim(i.observacao), '') || ')', ''), E'\n')
  into achados, subtotal, resumo
  from jsonb_to_recordset(p_itens) as i (produto_id uuid, quantidade integer, observacao text)
  join public.produtos x on x.id = i.produto_id and x.loja_id = loja.id and x.disponivel
  where i.quantidade between 1 and 50;

  if achados <> jsonb_array_length(p_itens) or subtotal + loja.taxa_centavos <> p_total_centavos then
    raise exception 'O cardápio mudou. Confira sua sacola e envie de novo.' using hint = 'recarregar';
  end if;
  if subtotal < loja.minimo_centavos then
    raise exception 'O pedido não chegou ao valor mínimo da loja.';
  end if;

  insert into public.pedidos (
    origem, status, confirmado_em, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento
  ) values (
    'catalogo', 'recebido', null, dono.id, dono.nome, dono.telefone,
    dono.endereco || ', ' || dono.cidade || ' - ' || dono.uf, dono.cidade_chave,
    trim(p_bairro), loja.taxa_centavos, p_pagamento
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao
  ) values (
    pedido.id, trim(p_nome), p_telefone,
    trim(p_endereco) || ', ' || trim(p_bairro) || ', ' || dono.cidade || ' - ' || dono.uf,
    nullif(trim(p_complemento), ''), resumo, p_total_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end, nullif(trim(p_observacao), '')
  );

  insert into public.pedido_itens (pedido_id, produto_id, nome, preco_centavos, quantidade, observacao)
  select pedido.id, x.id, x.nome, x.preco_centavos, i.quantidade, nullif(trim(i.observacao), '')
  from jsonb_to_recordset(p_itens) as i (produto_id uuid, quantidade integer, observacao text)
  join public.produtos x on x.id = i.produto_id;

  insert into public.pedido_links (token, pedido_id) values (p_token, pedido.id);
  perform privado.registrar(pedido.id, 'recebido');
  perform privado.avisar(dono.id, pedido, 'novo_pedido',
    'Novo pedido: R$ ' || replace(to_char(p_total_centavos / 100.0, 'FM999990.00'), '.', ','),
    'Pedido nº ' || pedido.numero || ': ' || trim(p_nome) || ', ' || trim(p_bairro) || '.');
end $$;

-- Sem endereço nem telefone do cliente: o link pode acabar encaminhado para outra pessoa.
create function public.acompanhar(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', p.numero, 'status', p.status, 'confirmado', p.confirmado_em is not null, 'pronto', p.pronto,
    'criado_em', p.criado_em, 'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone,
    'loja_slug', (select l.slug from public.lojas l where l.id = p.empresa_id),
    'entregador_nome', split_part(p.entregador_nome, ' ', 1), 'entregador_veiculo', p.entregador_veiculo,
    'taxa_centavos', p.taxa_centavos, 'total_centavos', c.valor_centavos,
    'pagamento', p.pagamento, 'troco_centavos', c.troco_centavos,
    'itens', (
      select jsonb_agg(jsonb_build_object(
        'nome', i.nome, 'quantidade', i.quantidade, 'preco_centavos', i.preco_centavos, 'observacao', i.observacao
      ) order by i.id) from public.pedido_itens i where i.pedido_id = p.id
    )
  )
  from public.pedido_links k
  join public.pedidos p on p.id = k.pedido_id
  join public.pedidos_cliente c on c.pedido_id = p.id
  where k.token = p_token
$$;

create function public.cancelar_meu_pedido(p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos p set status = 'cancelado', atualizado_em = now()
  from public.pedido_links k
  where k.token = p_token and p.id = k.pedido_id and p.status = 'recebido' and p.confirmado_em is null
  returning p.* into pedido;
  if pedido.id is null then
    raise exception 'A loja já confirmou o pedido. Fale com ela para cancelar.';
  end if;
  perform privado.registrar(pedido.id, 'cancelado');
  perform privado.avisar(pedido.empresa_id, pedido, 'cancelado', 'Cliente cancelou o pedido',
    'Pedido nº ' || pedido.numero || ': não precisa preparar.');
end $$;

revoke execute on function
  public.confirmar_pedido, public.listar_lojas, public.ver_loja, public.pedir, public.acompanhar,
  public.cancelar_meu_pedido
from public, anon, authenticated;
grant execute on function public.confirmar_pedido to authenticated;
grant execute on function
  public.listar_lojas, public.ver_loja, public.pedir, public.acompanhar, public.cancelar_meu_pedido
to anon, authenticated;
