-- Conta opcional de quem pede: os pedidos e o endereço aparecem em qualquer aparelho. Quem não entra pede como antes.
-- E a busca acha também os itens de todas as lojas.

alter table public.lojas drop constraint lojas_slug_livre;
alter table public.lojas add constraint lojas_slug_livre check (slug not in (
  'admin', 'ajuda', 'api', 'app', 'apresentar', 'assets', 'buscar', 'conta', 'contato', 'convite', 'entrar', 'inicio',
  'instalar', 'izifood', 'loja', 'lojas', 'painel', 'pedido', 'pedidos', 'perfil', 'privacidade', 'sobre', 'termos'
));

-- ------------------------------------------------------------- pedidos da conta

-- Fica no link, e não no pedido, para loja e entregador não verem de que conta ele veio.
alter table public.pedido_links
  add column cliente_id uuid references auth.users (id) on delete set null,
  -- Os itens como foram pedidos, para pedir de novo em outro aparelho.
  add column sacola jsonb check (length(sacola::text) <= 100000);
create index pedido_links_cliente on public.pedido_links (cliente_id) where cliente_id is not null;

create or replace function public.pedir(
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

  insert into public.pedido_links (token, pedido_id, cliente_id, sacola) values (p_token, pedido.id, auth.uid(), p_itens);
  perform privado.registrar(pedido.id, 'recebido');
  perform privado.avisar(dono.id, pedido, 'novo_pedido',
    case when p_agendado is null then 'Novo pedido' else 'Pedido marcado' end || ': R$ ' || replace(to_char(p_total_centavos / 100.0, 'FM999990.00'), '.', ','),
    'Pedido nº ' || pedido.numero || ': ' || trim(p_nome) || ', '
      || case when p_retirada then 'vai buscar no balcão' else destino.resumo end
      || coalesce(', para ' || to_char(p_agendado, 'DD/MM "às" HH24:MI'), '') || '.');
end $$;

create function privado.foto_da_loja(p_loja uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(l.logo, (select x.foto from public.produtos x
    where x.loja_id = l.id and x.disponivel and x.foto is not null order by x.criado_em limit 1))
  from public.lojas l where l.id = p_loja
$$;

-- Os pedidos deste aparelho, pelos links guardados nele, e os da conta de quem entrou.
create function public.meus_pedidos(p_tokens uuid[] default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.acompanhar(m.token) || jsonb_build_object(
    'token', m.token, 'sacola', m.sacola, 'loja_foto', privado.foto_da_loja(m.empresa_id)
  ) order by m.criado_em desc), '[]')
  from (
    select k.token, k.sacola, p.empresa_id, p.criado_em
    from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
    where k.token = any (p_tokens[1:50]) or k.cliente_id = auth.uid()
    order by p.criado_em desc limit 50
  ) m
$$;

-- Leva para a conta os pedidos feitos neste aparelho antes de entrar. Devolve quais, destes, já são dela.
create function public.guardar_pedidos(p_tokens uuid[]) returns uuid[]
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  update public.pedido_links set cliente_id = auth.uid() where token = any (p_tokens[1:50]) and cliente_id is null;
  return array(select token from public.pedido_links where token = any (p_tokens[1:50]) and cliente_id = auth.uid() order by token);
end $$;

-- ------------------------------------------------------------- endereço da conta

-- Separado de contas, que quem trabalha junto pode ver.
create table privado.clientes (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 2 and 80),
  telefone text not null check (telefone ~ '^[0-9]{10,11}$'),
  endereco text not null check (length(endereco) <= 200), -- vazio para quem só busca na loja
  bairro text not null check (length(bairro) <= 60),
  cidade text check (length(cidade) <= 80), -- chave da cidade
  complemento text not null check (length(complemento) <= 200)
);

create function public.minha_entrega() returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(c) - 'id' from privado.clientes c where c.id = auth.uid()
$$;

create function public.guardar_entrega(
  p_nome text, p_telefone text, p_endereco text, p_bairro text, p_cidade text, p_complemento text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  insert into privado.clientes values (auth.uid(), trim(p_nome), p_telefone, coalesce(trim(p_endereco), ''),
    coalesce(trim(p_bairro), ''), nullif(p_cidade, ''), coalesce(trim(p_complemento), ''))
  on conflict (id) do update set nome = excluded.nome, telefone = excluded.telefone, endereco = excluded.endereco,
    bairro = excluded.bairro, cidade = excluded.cidade, complemento = excluded.complemento;
  -- Quem ainda não disse o nome na conta fica com este.
  if privado.nome_da_conta(auth.uid()) is null then
    insert into public.contas (id, nome) values (auth.uid(), trim(p_nome))
    on conflict (id) do update set nome = excluded.nome;
  end if;
end $$;

-- ------------------------------------------------------------- busca

-- Sem acento, em minúsculas e sem pontuação: "X-Búrguer" vira "x burguer".
create function privado.simples(texto text) returns text
language sql immutable set search_path = '' as $$
  select trim(regexp_replace(
    translate(lower(coalesce(texto, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z0-9]+', ' ', 'g'))
$$;

-- Itens das lojas que aparecem no catálogo. Cada palavra precisa estar no nome, na descrição ou na seção do item.
create function public.buscar_produtos(p_busca text, p_cidade text default null) returns table (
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
    where p.situacao = 'aprovado' and (nullif(p_cidade, '') is null or p.cidade_chave = p_cidade or exists (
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

-- ------------------------------------------------------------- apagar

-- Tira o que é da pessoa destes pedidos. O link do pedido deixa de abrir.
create function privado.apagar_pedidos(alvos uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pedido_itens set observacao = null where pedido_id = any (alvos);
  update public.pedidos_cliente c set nome = 'Dados apagados', telefone = null, endereco = null,
    complemento = null, observacao = null, comentario = null,
    -- O resumo tem as observações escritas pela pessoa.
    itens = (select string_agg(i.quantidade || 'x ' || i.nome || coalesce(' - ' || i.opcoes, ''), E'\n' order by i.id)
      from public.pedido_itens i where i.pedido_id = c.pedido_id)
  where pedido_id = any (alvos);
  delete from public.avisos where pedido_id = any (alvos); -- têm o nome
  delete from public.pedido_links where pedido_id = any (alvos);
end $$;

-- Vale para os pedidos deste aparelho e para os da conta de quem entrou, com o endereço guardado nela.
create or replace function public.apagar_meus_dados(p_tokens uuid[]) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  alvos uuid[];
  tokens uuid[];
begin
  if cardinality(p_tokens) > 50 then
    raise exception 'Apague até 50 pedidos por vez.';
  end if;
  select array_agg(p.id), array_agg(k.token) into alvos, tokens
  from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
  where (k.token = any (p_tokens) or k.cliente_id = auth.uid()) and p.status in ('entregue', 'nao_entregue', 'cancelado');
  perform privado.apagar_pedidos(alvos);
  delete from privado.clientes where id = auth.uid();
  return coalesce(tokens, '{}');
end $$;

create or replace function privado.impede_exclusao(quem uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from privado.administradores where id = quem)
      and (select count(*) from privado.administradores) = 1
      then 'Só a sua conta administra o iziFood. Libere outra antes de excluir esta.'
    when exists (select 1 from public.pedidos where entregador_id = quem and status in ('aceito', 'na_loja', 'coletado'))
      then 'Você tem uma entrega em andamento. Termine antes de excluir a conta.'
    -- Pedido esquecido aberto não prende a conta para sempre.
    when exists (select 1 from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
      where k.cliente_id = quem and p.status not in ('entregue', 'nao_entregue', 'cancelado')
        and coalesce(p.agendado_para, p.criado_em) > now() - interval '1 day')
      then 'Você tem um pedido a caminho. Espere ele chegar antes de excluir a conta.'
    when exists (select 1 from public.pedidos where entregador_id = quem and devolver_centavos is not null and acertado_em is null)
      then 'Você tem dinheiro para acertar com uma loja. Resolva antes de excluir a conta.'
    when exists (select 1 from public.pedidos where empresa_id in (select privado.lojas_so_de(quem))
      and devolver_centavos is not null and acertado_em is null)
      then 'Sua loja tem dinheiro para receber de entregador. Feche o acerto antes de excluir a conta.'
    else (
      select 'A loja ' || p.loja_nome || ' tem pedido em andamento. Termine ou cancele antes de excluir a conta.'
      from public.pedidos p
      where p.empresa_id in (select privado.lojas_so_de(quem))
        and p.status not in ('entregue', 'nao_entregue', 'cancelado')
      limit 1
    )
  end
$$;

create or replace function public.excluir_minha_conta() returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := auth.uid();
  fecham uuid[];
  impede text;
begin
  if eu is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  -- Trava os donos, para dois não saírem ao mesmo tempo, e os cadastros, para não entrar pedido no meio.
  perform 1 from privado.administradores order by id for update;
  perform 1 from public.equipe
  where papel = 'dono' and empresa_id in (select empresa_id from public.equipe where usuario_id = eu)
  order by empresa_id, usuario_id for update;
  fecham := array(select privado.lojas_so_de(eu));
  perform 1 from public.perfis where id = eu or id = any (fecham) order by id for update;
  impede := privado.impede_exclusao(eu);
  if impede is not null then
    raise exception '%', impede;
  end if;

  perform privado.apagar_pedidos(array(select pedido_id from public.pedido_links where cliente_id = eu));
  -- Avisos de outras pessoas que citam o nome de quem está saindo.
  delete from public.avisos a using public.perfis p
  where (p.id = eu or p.id = any (fecham)) and a.tipo = 'novo_cadastro'
    and a.corpo = p.nome || ', ' || p.cidade || ' - ' || p.uf;
  delete from public.avisos a using public.entregadores_fixos f, public.perfis p
  where f.entregador_id = eu and p.id = eu and a.empresa_id = f.empresa_id and a.tipo = 'equipe'
    and a.corpo = p.nome || ' aceitou seu convite.';
  delete from public.avisos a using public.equipe e
  where e.usuario_id = eu and a.empresa_id = e.empresa_id and a.tipo = 'equipe'
    and starts_with(a.corpo, e.nome || ' entrou como ');
  delete from public.avisos where pedido_id in (
    select id from public.pedidos where entregador_id = eu
    union select pedido_id from public.pedido_eventos where autor_id = eu and tipo = 'desistencia'
  );

  perform privado.encerrar_loja(x, eu) from unnest(fecham) x;
  update public.pedidos set entregador_id = null, entregador_nome = null, entregador_telefone = null,
    entregador_veiculo = null, entregador_placa = null
  where entregador_id = eu;
  update public.pedido_eventos set autor_id = null where autor_id = eu;
  -- Leva junto o perfil de entregador, a equipe, os avisos, os aparelhos e o login.
  delete from auth.users where id = eu;
  perform privado.limpar_encerradas();
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.meus_pedidos, public.guardar_pedidos, public.minha_entrega, public.guardar_entrega,
  public.buscar_produtos from public, anon, authenticated;
grant execute on function public.meus_pedidos, public.buscar_produtos to anon, authenticated;
grant execute on function public.guardar_pedidos, public.minha_entrega, public.guardar_entrega to authenticated;
