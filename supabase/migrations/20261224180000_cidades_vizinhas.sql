-- A loja pode entregar também em cidades vizinhas, cada uma com a sua taxa.
-- Bairros e taxa única continuam valendo só para a cidade da loja.

create function public.cidades_validas(lista jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(lista) <> 'array' then false else
    jsonb_array_length(lista) <= 30
    and not exists (
      select 1 from jsonb_array_elements(lista) c
      where jsonb_typeof(c) <> 'object'
        or jsonb_typeof(c -> 'cidade') is distinct from 'string'
        or length(c ->> 'cidade') not between 2 and 60
        or c ->> 'cidade' <> trim(c ->> 'cidade')
        or jsonb_typeof(c -> 'uf') is distinct from 'string'
        or c ->> 'uf' !~ '^[A-Z]{2}$'
        or jsonb_typeof(c -> 'preco_centavos') is distinct from 'number'
        or c ->> 'preco_centavos' !~ '^[0-9]{1,7}$'
    )
    and jsonb_array_length(lista) = (
      select count(distinct public.chave_cidade(c ->> 'cidade', c ->> 'uf')) from jsonb_array_elements(lista) c)
  end
$$;

-- [{"cidade": "Carangola", "uf": "MG", "preco_centavos": 1500}]
alter table public.lojas add column cidades jsonb not null default '[]'
  constraint lojas_cidades_check check (public.cidades_validas(cidades));
grant insert (cidades), update (cidades) on public.lojas to authenticated;

create type privado.destino_entrega as (
  cidade text,
  uf text,
  taxa integer, -- null: a loja cobra por bairro e não atende esse
  resumo text -- o que o entregador vê antes de aceitar
);

create function privado.destino(loja public.lojas, dono public.perfis, p_cidade text, p_bairro text)
returns privado.destino_entrega
language plpgsql stable set search_path = '' as $$
declare
  d privado.destino_entrega;
begin
  if p_cidade is null or p_cidade = dono.cidade_chave then
    d.cidade := dono.cidade;
    d.uf := dono.uf;
    d.taxa := loja.taxa_centavos;
    d.resumo := trim(p_bairro);
    if jsonb_array_length(loja.bairros) > 0 then
      d.taxa := (select (b ->> 'preco_centavos')::int from jsonb_array_elements(loja.bairros) b
        where b ->> 'nome' = trim(p_bairro));
    end if;
    return d;
  end if;
  select c ->> 'cidade', c ->> 'uf', (c ->> 'preco_centavos')::int into d.cidade, d.uf, d.taxa
  from jsonb_array_elements(loja.cidades) c
  where public.chave_cidade(c ->> 'cidade', c ->> 'uf') = p_cidade;
  if d.cidade is null then
    raise exception 'Esta loja não entrega nessa cidade.';
  end if;
  -- destino_bairro guarda até 80 letras: se faltar espaço, quem encurta é o bairro.
  d.resumo := left(trim(p_bairro), 78 - length(d.cidade)) || ', ' || d.cidade;
  return d;
end $$;

drop function public.pedir(uuid, text, jsonb, integer, text, text, text, text, public.forma_pagamento, text, integer, text,
  boolean, text, timestamp);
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
  p_observacao text default null,
  p_retirada boolean default false,
  p_cupom text default null,
  p_agendado timestamp default null, -- no fuso da loja
  p_cidade text default null -- chave da cidade; null é a da loja
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja public.lojas;
  dono public.perfis;
  pedido public.pedidos;
  linhas jsonb;
  subtotal bigint;
  destino privado.destino_entrega;
  taxa integer := 0;
  cupom public.cupons;
  desconto integer := 0;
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
  select * into dono from public.perfis where id = loja.id;
  if p_agendado is not null then
    if p_agendado not in (select privado.vagas(loja, dono)) then
      raise exception 'Esse horário não está mais disponível. Escolha outro.';
    end if;
  elsif not privado.aberta_agora(loja, dono) then
    raise exception 'A loja está fechada agora.';
  end if;

  if p_pagamento = 'pago' or (p_pagamento = 'pix' and loja.chave_pix is null) then
    raise exception 'Escolha outra forma de pagamento.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 50 then
    raise exception 'Sua sacola está vazia ou tem itens demais.';
  end if;

  if p_retirada then
    if not loja.retirada then
      raise exception 'Esta loja não está com retirada no balcão agora.';
    end if;
  else
    select * into destino from privado.destino(loja, dono, p_cidade, p_bairro);
    taxa := destino.taxa;
    if taxa is null then
      raise exception 'Esta loja não entrega nesse bairro.';
    end if;
  end if;

  -- Freio simples contra pedidos falsos em série.
  if (
    select count(*) from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.empresa_id = loja.id and p.status = 'recebido' and p.confirmado_em is null and c.telefone = p_telefone
  ) >= 3 then
    raise exception 'Você já tem pedidos esperando a confirmação desta loja.';
  end if;

  select * into linhas, subtotal, resumo from privado.montar_itens(loja.id, p_itens);

  if nullif(trim(p_cupom), '') is not null then
    -- A trava deixa um pedido por vez usar o cupom, para o limite valer.
    perform 1 from public.cupons where loja_id = loja.id and codigo = upper(trim(p_cupom)) for update;
    cupom := privado.cupom_valido(loja.id, p_cupom);
    if cupom.id is null then
      raise exception 'Este cupom não vale mais. Tire o cupom para continuar.';
    end if;
    if cupom.um_por_cliente and exists (
      select 1 from public.pedidos_cliente c join public.pedidos p on p.id = c.pedido_id
      where c.cupom_id = cupom.id and c.telefone = p_telefone and p.status not in ('cancelado', 'nao_entregue')
    ) then
      raise exception 'Você já usou este cupom. Tire o cupom para continuar.';
    end if;
    if subtotal < cupom.minimo_centavos then
      raise exception 'O pedido não chegou ao valor mínimo do cupom.';
    end if;
    desconto := case cupom.tipo when 'porcento' then subtotal * cupom.valor / 100 else cupom.valor end;
  end if;

  if jsonb_array_length(linhas) is distinct from jsonb_array_length(p_itens)
    or subtotal - desconto + taxa <> p_total_centavos then
    raise exception 'O cardápio mudou. Confira sua sacola e envie de novo.';
  end if;
  if subtotal < loja.minimo_centavos then
    raise exception 'O pedido não chegou ao valor mínimo da loja.';
  end if;

  insert into public.pedidos (
    origem, status, confirmado_em, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento, retirada, agendado_para
  ) values (
    'catalogo', 'recebido', null, dono.id, dono.nome, dono.telefone,
    dono.endereco || ', ' || dono.cidade || ' - ' || dono.uf, dono.cidade_chave,
    case when p_retirada then 'Retirada' else destino.resumo end, taxa, p_pagamento, p_retirada,
    p_agendado at time zone privado.fuso(dono.uf)
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao,
    cupom_id, cupom, desconto_centavos
  ) values (
    pedido.id, trim(p_nome), p_telefone,
    case when not p_retirada then
      trim(p_endereco) || ', ' || trim(p_bairro) || ', ' || destino.cidade || ' - ' || destino.uf end,
    case when not p_retirada then nullif(trim(p_complemento), '') end, resumo, p_total_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end, nullif(trim(p_observacao), ''),
    cupom.id, cupom.codigo, desconto
  );

  insert into public.pedido_itens (pedido_id, produto_id, nome, opcoes, preco_centavos, quantidade, observacao)
  select pedido.id, (l ->> 'produto_id')::uuid, l ->> 'nome', l ->> 'opcoes', (l ->> 'preco')::int,
    (l ->> 'quantidade')::int, l ->> 'observacao'
  from jsonb_array_elements(linhas) l;

  insert into public.pedido_links (token, pedido_id) values (p_token, pedido.id);
  perform privado.registrar(pedido.id, 'recebido');
  perform privado.avisar(dono.id, pedido, 'novo_pedido',
    case when p_agendado is null then 'Novo pedido' else 'Pedido marcado' end || ': R$ ' || replace(to_char(p_total_centavos / 100.0, 'FM999990.00'), '.', ','),
    'Pedido nº ' || pedido.numero || ': ' || trim(p_nome) || ', '
      || case when p_retirada then 'vai buscar no balcão' else destino.resumo end
      || coalesce(', para ' || to_char(p_agendado, 'DD/MM "às" HH24:MI'), '') || '.');
end $$;

drop function public.criar_pedido(uuid, text, text, text, text, text, integer, integer, public.forma_pagamento, text, integer,
  text, boolean, boolean, boolean);
create function public.criar_pedido(
  p_empresa_id uuid,
  p_cliente_nome text,
  p_cliente_telefone text,
  p_cliente_endereco text,
  p_cliente_bairro text,
  p_itens text,
  p_valor_centavos integer,
  p_taxa_centavos integer,
  p_pagamento public.forma_pagamento,
  p_cliente_complemento text default null,
  p_troco_centavos integer default null,
  p_observacao text default null,
  p_chamar_agora boolean default true,
  p_so_fixos boolean default false,
  p_retirada boolean default false,
  p_cidade text default null -- chave da cidade; null é a da loja
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  loja public.perfis;
  catalogo public.lojas;
  destino privado.destino_entrega;
  pedido public.pedidos;
  chamar boolean := p_chamar_agora and not p_retirada;
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  if p_so_fixos and not p_retirada then
    perform privado.exigir_fixos(p_empresa_id);
  end if;
  select * into loja from public.perfis where id = p_empresa_id;
  select * into catalogo from public.lojas where id = p_empresa_id;
  -- Aqui a loja digita a taxa, então só importa a cidade.
  select * into destino from privado.destino(catalogo, loja, case when not p_retirada then p_cidade end, p_cliente_bairro);
  insert into public.pedidos (
    status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento, so_fixos, retirada, pronto
  ) values (
    case when chamar then 'buscando' else 'recebido' end::public.status_pedido,
    loja.id, loja.nome, loja.telefone, loja.endereco || ', ' || loja.cidade || ' - ' || loja.uf, loja.cidade_chave,
    case when p_retirada then 'Retirada' else destino.resumo end,
    case when p_retirada then 0 else p_taxa_centavos end, p_pagamento, p_so_fixos and not p_retirada, p_retirada, chamar
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao
  ) values (
    pedido.id, trim(p_cliente_nome), p_cliente_telefone,
    case when not p_retirada then
      trim(p_cliente_endereco) || ', ' || trim(p_cliente_bairro) || ', ' || destino.cidade || ' - ' || destino.uf end,
    case when not p_retirada then nullif(trim(p_cliente_complemento), '') end, trim(p_itens), p_valor_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end,
    nullif(trim(p_observacao), '')
  );

  perform privado.registrar(pedido.id, 'recebido');
  if chamar then
    perform privado.registrar(pedido.id, 'buscando');
    perform privado.avisar_entregadores(pedido);
  end if;
  return pedido.id;
end $$;

-- Quem mora na cidade vizinha também acha a loja.
drop function public.listar_lojas();
create function public.listar_lojas() returns table (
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
  where p.situacao = 'aprovado'
    and exists (select 1 from public.produtos x where x.loja_id = l.id and x.disponivel)
  order by a.aberta desc, p.nome
$$;

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'cidades', l.cidades,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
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
        'preco_centavos', x.preco_centavos, 'foto', x.foto, 'tamanhos', x.tamanhos, 'adicionais', x.adicionais
      ) order by x.criado_em, x.id)
      from public.produtos x where x.loja_id = l.id and x.disponivel
    ), '[]')
  )
  from public.lojas l join public.perfis p on p.id = l.id
  where l.slug = p_slug
$$;

revoke execute on function privado.destino from public, anon, authenticated;
revoke execute on function public.cidades_validas, public.pedir, public.criar_pedido, public.listar_lojas from public, anon, authenticated;
grant execute on function public.cidades_validas, public.criar_pedido to authenticated;
grant execute on function public.pedir, public.listar_lojas to anon, authenticated;
