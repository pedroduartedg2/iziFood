-- Retirada no balcão, cupom de desconto, nota do pedido, foto de quem entrega e ganhos do entregador.

-- ------------------------------------------------------------------ retirada

alter table public.lojas add column retirada boolean not null default false;
grant insert (retirada), update (retirada) on public.lojas to authenticated;

-- Quem busca não paga taxa nem passa por entregador: vai de "recebido" direto para "entregue".
alter table public.pedidos add column retirada boolean not null default false;
alter table public.pedidos add constraint pedidos_retirada
  check (not retirada or (status in ('recebido', 'entregue', 'cancelado') and taxa_centavos = 0 and entregador_id is null));

create function public.entregar_no_balcao(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'entregue', atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and retirada
    and status = 'recebido' and confirmado_em is not null
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  if pedido.pagamento = 'pix' and pedido.pix_confirmado_em is null then
    raise exception 'Confirme que o Pix caiu antes de entregar.';
  end if;
  perform privado.registrar(pedido.id, 'entregue');
end $$;

-- -------------------------------------------------------------------- cupons

create table public.cupons (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas (id) on delete cascade,
  codigo text not null check (codigo ~ '^[A-Z0-9]{3,20}$'),
  tipo text not null check (tipo in ('porcento', 'valor')),
  -- Porcento ou centavos. O desconto é só nos produtos e nunca zera o pedido.
  valor integer not null check (valor > 0 and (tipo <> 'porcento' or valor <= 90)),
  minimo_centavos integer not null default 0 check (minimo_centavos between 0 and 10000000),
  um_por_cliente boolean not null default true,
  limite integer check (limite > 0),
  valido_ate date,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (loja_id, codigo),
  check (tipo <> 'valor' or minimo_centavos > valor)
);
alter table public.cupons enable row level security;
revoke all on public.cupons from anon, authenticated;
-- Mudar as regras de um cupom já divulgado confunde quem viu: a loja só liga, desliga ou exclui.
grant select, delete, insert (loja_id, codigo, tipo, valor, minimo_centavos, um_por_cliente, limite, valido_ate),
  update (ativo) on public.cupons to authenticated;
create policy "equipe vê os cupons" on public.cupons for select to authenticated
  using (loja_id in (select public.minhas_empresas()));
create policy "gerente cria cupons" on public.cupons for insert to authenticated
  with check (loja_id in (select public.minhas_empresas('gerente')));
create policy "gerente liga e desliga cupons" on public.cupons for update to authenticated
  using (loja_id in (select public.minhas_empresas('gerente')))
  with check (loja_id in (select public.minhas_empresas('gerente')));
create policy "gerente exclui cupons" on public.cupons for delete to authenticated
  using (loja_id in (select public.minhas_empresas('gerente')));

alter table public.pedidos_cliente
  add column cupom_id uuid references public.cupons (id) on delete set null,
  add column cupom text,
  add column desconto_centavos integer not null default 0 check (desconto_centavos >= 0),
  add column nota smallint check (nota between 1 and 5),
  add column comentario text check (length(comentario) <= 300),
  add column avaliado_em timestamptz;
create index pedidos_cliente_cupom on public.pedidos_cliente (cupom_id) where cupom_id is not null;

-- Pedido que não deu certo devolve o uso.
create function privado.usos_do_cupom(qual uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.pedidos_cliente c join public.pedidos p on p.id = c.pedido_id
  where c.cupom_id = qual and p.status not in ('cancelado', 'nao_entregue')
$$;

create function privado.cupom_valido(loja uuid, texto text) returns public.cupons
language sql stable security definer set search_path = '' as $$
  select c.* from public.cupons c join public.perfis p on p.id = c.loja_id
  where c.loja_id = loja and c.codigo = upper(trim(texto)) and c.ativo
    and (c.valido_ate is null or c.valido_ate >= (now() at time zone privado.fuso(p.uf))::date)
    and (c.limite is null or privado.usos_do_cupom(c.id) < c.limite)
$$;

create function public.ver_cupom(p_slug text, p_codigo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cupom public.cupons := privado.cupom_valido((select id from public.lojas where slug = p_slug), p_codigo);
begin
  if cupom.id is null then
    raise exception 'Este cupom não existe ou não vale mais.';
  end if;
  return jsonb_build_object('codigo', cupom.codigo, 'tipo', cupom.tipo, 'valor', cupom.valor,
    'minimo_centavos', cupom.minimo_centavos);
end $$;

create function public.cupons_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return (
    select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
      'usos', privado.usos_do_cupom(c.id), 'vale', (privado.cupom_valido(c.loja_id, c.codigo)).id is not null
    ) order by c.criado_em desc), '[]')
    from public.cupons c where c.loja_id = p_empresa_id
  );
end $$;

-- ------------------------------------------------------------- nota do pedido

-- Quem tem o link do pedido avalia, e pode corrigir por 30 dias.
create function public.avaliar_pedido(p_token uuid, p_nota integer, p_comentario text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_nota is null or p_nota not between 1 and 5 then
    raise exception 'Escolha de 1 a 5 estrelas.';
  end if;
  update public.pedidos_cliente c
  set nota = p_nota, comentario = nullif(left(trim(p_comentario), 300), ''), avaliado_em = now()
  from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
  where k.token = p_token and c.pedido_id = p.id and p.status = 'entregue'
    and p.atualizado_em > now() - interval '30 days';
  if not found then
    raise exception 'Este pedido não pode mais ser avaliado.';
  end if;
end $$;

create function public.avaliacoes_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return (
    with notas as (
      select p.numero, c.nota, c.comentario, c.avaliado_em
      from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
      where p.empresa_id = p_empresa_id and c.nota is not null
    )
    select jsonb_build_object(
      'media', (select round(avg(nota), 1) from notas),
      'total', (select count(*) from notas),
      'ultimas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.avaliado_em desc), '[]')
        from (select * from notas order by avaliado_em desc limit 20) x)
    )
  );
end $$;

-- ------------------------------------------------------- ganhos do entregador

create index pedidos_ganhos on public.pedidos (entregador_id, atualizado_em) where status = 'entregue';

create function privado.ganhos(quem uuid, p_periodo text, momento timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = quem);
  hoje date := (momento at time zone tz)::date;
  inicio date := case p_periodo when 'hoje' then hoje when 'semana' then hoje - 6 when 'mes' then date_trunc('month', hoje)::date end;
begin
  if inicio is null then
    raise exception 'Período inválido.';
  end if;
  return (
    with feitas as (
      select (atualizado_em at time zone tz)::date as dia, sum(taxa_centavos) as total, count(*) as pedidos
      from public.pedidos
      where entregador_id = quem and status = 'entregue'
        and atualizado_em >= inicio::timestamp at time zone tz and atualizado_em <= momento
      group by 1
    )
    select jsonb_build_object(
      'total', coalesce(sum(f.total), 0), 'pedidos', coalesce(sum(f.pedidos), 0),
      'dias', jsonb_agg(jsonb_build_object('dia', d::date, 'total', coalesce(f.total, 0), 'pedidos', coalesce(f.pedidos, 0)) order by d)
    )
    from generate_series(inicio::timestamp, hoje::timestamp, interval '1 day') d left join feitas f on f.dia = d::date
  );
end $$;

create function public.resumo_ganhos(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return privado.ganhos((privado.perfil_atual('entregador')).id, p_periodo);
end $$;

-- ------------------------------------------------- funções que já existiam

-- Mesmas regras de antes, agora com retirada e cupom.
drop function public.pedir;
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
  p_cupom text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja public.lojas;
  dono public.perfis;
  pedido public.pedidos;
  linhas jsonb;
  subtotal bigint;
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
  if not privado.aberta_agora(loja, dono) then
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
    taxa := loja.taxa_centavos;
    if jsonb_array_length(loja.bairros) > 0 then
      select (b ->> 'preco_centavos')::int into taxa
      from jsonb_array_elements(loja.bairros) b where b ->> 'nome' = trim(p_bairro);
      if taxa is null then
        raise exception 'Esta loja não entrega nesse bairro.';
      end if;
    end if;
  end if;

  -- Freio simples contra pedidos falsos em série.
  if (
    select count(*) from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.empresa_id = loja.id and p.status = 'recebido' and p.confirmado_em is null and c.telefone = p_telefone
  ) >= 3 then
    raise exception 'Você já tem pedidos esperando a confirmação desta loja.';
  end if;

  -- O preço sai sempre do cadastro. Tamanho ou adicional que não existe deixa o preço nulo e derruba a linha.
  select jsonb_agg(to_jsonb(l)) into linhas from (
    select x.id as produto_id, x.nome, i.quantidade, nullif(trim(i.observacao), '') as observacao,
      nullif(concat_ws(', ', i.tamanho, nullif(array_to_string(i.adicionais, ', '), '')), '') as opcoes,
      case
        when jsonb_array_length(x.tamanhos) = 0 and i.tamanho is null then x.preco_centavos
        else (select (t ->> 'preco_centavos')::int from jsonb_array_elements(x.tamanhos) t where t ->> 'nome' = i.tamanho)
      end + extra.preco as preco
    from jsonb_to_recordset(p_itens)
      as i (produto_id uuid, quantidade integer, observacao text, tamanho text, adicionais text[])
    join public.produtos x on x.id = i.produto_id and x.loja_id = loja.id and x.disponivel
    cross join lateral (
      select case when count(*) = coalesce(cardinality(i.adicionais), 0)
        then coalesce(sum((a ->> 'preco_centavos')::int), 0)::int end as preco
      from jsonb_array_elements(x.adicionais) a where a ->> 'nome' = any (i.adicionais)
    ) extra
    where i.quantidade between 1 and 50
  ) l where l.preco is not null;

  select sum((l ->> 'preco')::bigint * (l ->> 'quantidade')::int),
    string_agg((l ->> 'quantidade') || 'x ' || (l ->> 'nome')
      || coalesce(' - ' || (l ->> 'opcoes'), '') || coalesce(' (' || (l ->> 'observacao') || ')', ''), E'\n')
  into subtotal, resumo
  from jsonb_array_elements(linhas) l;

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
    destino_bairro, taxa_centavos, pagamento, retirada
  ) values (
    'catalogo', 'recebido', null, dono.id, dono.nome, dono.telefone,
    dono.endereco || ', ' || dono.cidade || ' - ' || dono.uf, dono.cidade_chave,
    case when p_retirada then 'Retirada' else trim(p_bairro) end, taxa, p_pagamento, p_retirada
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao,
    cupom_id, cupom, desconto_centavos
  ) values (
    pedido.id, trim(p_nome), p_telefone,
    case when not p_retirada then trim(p_endereco) || ', ' || trim(p_bairro) || ', ' || dono.cidade || ' - ' || dono.uf end,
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
    'Novo pedido: R$ ' || replace(to_char(p_total_centavos / 100.0, 'FM999990.00'), '.', ','),
    'Pedido nº ' || pedido.numero || ': ' || trim(p_nome) || ', '
      || case when p_retirada then 'vai buscar no balcão' else trim(p_bairro) end || '.');
end $$;

create or replace function public.acompanhar(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', p.numero, 'status', p.status, 'confirmado', p.confirmado_em is not null, 'pronto', p.pronto,
    'criado_em', p.criado_em, 'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone, 'loja_slug', l.slug,
    'entregador_nome', split_part(p.entregador_nome, ' ', 1), 'entregador_veiculo', p.entregador_veiculo,
    -- A foto só aparece enquanto a pessoa está com o pedido.
    'entregador_foto', case when p.status in ('aceito', 'na_loja', 'coletado')
      then (select foto from public.contas where id = p.entregador_id) end,
    'retirada', p.retirada, 'loja_endereco', case when p.retirada then p.loja_endereco end,
    'cupom', c.cupom, 'desconto_centavos', c.desconto_centavos, 'nota', c.nota, 'comentario', c.comentario,
    'taxa_centavos', p.taxa_centavos, 'total_centavos', c.valor_centavos,
    'pagamento', p.pagamento, 'troco_centavos', c.troco_centavos,
    'pix_informado', p.pix_informado_em is not null, 'pix_confirmado', p.pix_confirmado_em is not null,
    -- A chave só aparece quando é hora de pagar: loja aceitou e ainda não recebeu.
    'pix', case when p.pagamento = 'pix' and p.status = 'recebido' and p.confirmado_em is not null
        and p.pix_confirmado_em is null and l.chave_pix is not null
      then jsonb_build_object('chave', l.chave_pix, 'nome', d.nome, 'cidade', d.cidade) end,
    'itens', (
      select jsonb_agg(jsonb_build_object(
        'nome', i.nome, 'opcoes', i.opcoes, 'quantidade', i.quantidade, 'preco_centavos', i.preco_centavos,
        'observacao', i.observacao
      ) order by i.id) from public.pedido_itens i where i.pedido_id = p.id
    )
  )
  from public.pedido_links k
  join public.pedidos p on p.id = k.pedido_id
  join public.pedidos_cliente c on c.pedido_id = p.id
  join public.perfis d on d.id = p.empresa_id
  left join public.lojas l on l.id = p.empresa_id
  where k.token = p_token
$$;

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
    'retirada', l.retirada, 'endereco', case when l.retirada then p.endereco end,
    'tem_cupom', exists (
      select 1 from public.cupons c where c.loja_id = l.id and (privado.cupom_valido(l.id, c.codigo)).id is not null
    ),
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

drop function public.criar_pedido;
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
  p_retirada boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  loja public.perfis;
  pedido public.pedidos;
  chamar boolean := p_chamar_agora and not p_retirada;
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  if p_so_fixos and not p_retirada then
    perform privado.exigir_fixos(p_empresa_id);
  end if;
  select * into loja from public.perfis where id = p_empresa_id;
  insert into public.pedidos (
    status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento, so_fixos, retirada
  ) values (
    case when chamar then 'buscando' else 'recebido' end::public.status_pedido,
    loja.id, loja.nome, loja.telefone, loja.endereco || ', ' || loja.cidade || ' - ' || loja.uf, loja.cidade_chave,
    case when p_retirada then 'Retirada' else trim(p_cliente_bairro) end,
    case when p_retirada then 0 else p_taxa_centavos end, p_pagamento, p_so_fixos and not p_retirada, p_retirada
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao
  ) values (
    pedido.id, trim(p_cliente_nome), p_cliente_telefone,
    case when not p_retirada then
      trim(p_cliente_endereco) || ', ' || trim(p_cliente_bairro) || ', ' || loja.cidade || ' - ' || loja.uf end,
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

create or replace function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', 'Pedido cancelado', 'corpo', case
        when agora.pix_informado_em is not null or agora.pix_confirmado_em is not null
          then 'Fale com ' || agora.loja_nome || ' para receber o Pix de volta.'
        when agora.confirmado_em is not null then agora.loja_nome || ' cancelou o pedido. Se tiver dúvida, fale com a loja.'
        else agora.loja_nome || ' não pôde aceitar. Nada será cobrado.' end)
    when agora.status <> antes.status and agora.status = 'entregue' then
      jsonb_build_object('fim', true, 'titulo', case when agora.retirada then 'Pedido retirado' else 'Pedido entregue' end, 'corpo', 'Bom apetite!')
    when agora.status <> antes.status and agora.status = 'nao_entregue' then
      jsonb_build_object('fim', true, 'titulo', 'Não conseguimos entregar', 'corpo', 'Fale com ' || agora.loja_nome || ' para resolver.')
    when agora.status <> antes.status and agora.status = 'coletado' then
      jsonb_build_object('fim', false, 'titulo', 'Saiu para entrega',
        'corpo', split_part(agora.entregador_nome, ' ', 1) || ' está indo até você.')
    when agora.retirada and agora.pronto and not antes.pronto then
      jsonb_build_object('fim', false, 'titulo', 'Pedido pronto', 'corpo', 'Pode buscar em ' || agora.loja_nome || '.')
    when antes.confirmado_em is null and agora.confirmado_em is not null then case
      when agora.pagamento = 'pix' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta o Pix',
          'corpo', 'Toque para pagar e ' || agora.loja_nome || ' começar a preparar.')
      else jsonb_build_object('fim', false, 'titulo', 'Pedido aceito', 'corpo', agora.loja_nome || ' está preparando.') end
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', 'Pix recebido', 'corpo', agora.loja_nome || ' está preparando seu pedido.')
  end
$$;

drop trigger pedido_avisa_cliente on public.pedidos;
create trigger pedido_avisa_cliente after update of status, confirmado_em, pix_confirmado_em, pronto on public.pedidos
  for each row execute function privado.avisar_cliente();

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
  where k.token = any (p_tokens) and p.status in ('entregue', 'nao_entregue', 'cancelado');

  update public.pedido_itens set observacao = null where pedido_id = any (alvos);
  update public.pedidos_cliente c set nome = 'Dados apagados', telefone = null, endereco = null,
    complemento = null, observacao = null, comentario = null,
    -- O resumo tem as observações escritas pela pessoa.
    itens = (select string_agg(i.quantidade || 'x ' || i.nome || coalesce(' - ' || i.opcoes, ''), E'\n' order by i.id)
      from public.pedido_itens i where i.pedido_id = c.pedido_id)
  where pedido_id = any (alvos);
  delete from public.avisos where pedido_id = any (alvos); -- têm o nome
  delete from public.pedido_links where pedido_id = any (alvos);
  return coalesce(tokens, '{}');
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.entregar_no_balcao, public.ver_cupom, public.cupons_da_loja, public.avaliar_pedido, public.avaliacoes_da_loja,
  public.resumo_ganhos, public.pedir, public.criar_pedido
from public, anon, authenticated;
grant execute on function
  public.entregar_no_balcao, public.cupons_da_loja, public.avaliacoes_da_loja, public.resumo_ganhos, public.criar_pedido
to authenticated;
grant execute on function public.pedir, public.ver_cupom, public.avaliar_pedido to anon, authenticated;
