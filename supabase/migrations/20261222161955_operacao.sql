-- Aprovação de cadastros, Pix direto para a loja, horário automático,
-- tamanhos e adicionais, e taxa de entrega por bairro.

-- ------------------------------------------------------------------ aprovação

create table privado.administradores (
  id uuid primary key references auth.users (id) on delete cascade
);

alter table public.perfis add column situacao text not null default 'pendente'
  check (situacao in ('pendente', 'aprovado', 'bloqueado'));

-- Avisos sobre o cadastro não têm pedido.
alter table public.avisos alter column pedido_id drop not null;

create function privado.exigir_aprovacao() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  quem uuid := case when tg_op = 'INSERT' then new.empresa_id else new.entregador_id end;
begin
  if (select situacao from public.perfis where id = quem) is distinct from 'aprovado' then
    raise exception 'O cadastro ainda não foi aprovado.';
  end if;
  return new;
end $$;
create trigger pedido_de_loja_aprovada before insert on public.pedidos
  for each row execute function privado.exigir_aprovacao();
create trigger aceite_de_entregador_aprovado before update of entregador_id on public.pedidos
  for each row when (new.entregador_id is not null and new.entregador_id is distinct from old.entregador_id)
  execute function privado.exigir_aprovacao();

drop policy "entregador vê pedidos abertos na cidade" on public.pedidos;
create policy "entregador vê pedidos abertos na cidade" on public.pedidos for select to authenticated
  using (
    status = 'buscando'
    and cidade_chave = (
      select p.cidade_chave from public.perfis p
      where p.id = (select auth.uid()) and p.tipo = 'entregador' and p.situacao = 'aprovado'
    )
  );

create or replace function privado.avisar_entregadores(pedido public.pedidos, exceto uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
  select p.id, pedido.id, 'nova_entrega',
    'Nova entrega: R$ ' || replace(to_char(pedido.taxa_centavos / 100.0, 'FM999990.00'), '.', ','),
    pedido.loja_nome || ' → ' || pedido.destino_bairro
  from public.perfis p
  where p.tipo = 'entregador' and p.online and p.situacao = 'aprovado' and p.cidade_chave = pedido.cidade_chave
    and p.id is distinct from exceto
$$;

create function public.sou_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.administradores where id = auth.uid())
$$;

create function public.admin_perfis() returns table (
  id uuid, tipo public.tipo_perfil, situacao text, nome text, telefone text, cidade text, uf text,
  endereco text, veiculo text, placa text, criado_em timestamptz, loja_slug text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.sou_admin() then
    raise exception 'Sua conta não administra o iziFood.' using errcode = '42501';
  end if;
  return query
    select p.id, p.tipo, p.situacao, p.nome, p.telefone, p.cidade, p.uf, p.endereco, p.veiculo, p.placa,
      p.criado_em, l.slug
    from public.perfis p left join public.lojas l on l.id = p.id
    order by p.criado_em desc
    limit 500;
end $$;

create function public.admin_decidir(p_id uuid, p_situacao text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.sou_admin() then
    raise exception 'Sua conta não administra o iziFood.' using errcode = '42501';
  end if;
  update public.perfis set situacao = p_situacao, online = online and p_situacao = 'aprovado'
  where id = p_id and situacao <> p_situacao;
  if not found then
    raise exception 'Este cadastro já foi atualizado.';
  end if;
  insert into public.avisos (usuario_id, tipo, titulo, corpo)
  values (p_id, 'cadastro',
    case p_situacao when 'aprovado' then 'Cadastro aprovado' else 'Cadastro atualizado' end,
    case p_situacao
      when 'aprovado' then 'Tudo certo, você já pode começar.'
      when 'bloqueado' then 'Seu cadastro foi suspenso.'
      else 'Seu cadastro voltou para análise.'
    end);
end $$;

-- ------------------------------------------- opções de produto, bairros, horário

-- Mesma forma para tamanhos, adicionais e bairros: [{"nome": "Grande", "preco_centavos": 4500}]
create function public.opcoes_validas(lista jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(lista) <> 'array' then false else
    jsonb_array_length(lista) <= 60
    and not exists (
      select 1 from jsonb_array_elements(lista) o
      where jsonb_typeof(o) <> 'object'
        or jsonb_typeof(o -> 'nome') is distinct from 'string'
        or length(trim(o ->> 'nome')) not between 1 and 60
        or o ->> 'nome' <> trim(o ->> 'nome')
        or jsonb_typeof(o -> 'preco_centavos') is distinct from 'number'
        or o ->> 'preco_centavos' !~ '^[0-9]{1,7}$'
    )
    and jsonb_array_length(lista) = (select count(distinct lower(o ->> 'nome')) from jsonb_array_elements(lista) o)
  end
$$;

-- null: a loja abre e fecha à mão. Senão, 7 dias a partir de domingo: {"abre": "18:00", "fecha": "23:30"} ou null.
create function public.horarios_validos(dias jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select dias is null or case when jsonb_typeof(dias) <> 'array' then false else
    jsonb_array_length(dias) = 7 and not exists (
      select 1 from jsonb_array_elements(dias) d
      where jsonb_typeof(d) <> 'null' and (
        coalesce(d ->> 'abre', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        or coalesce(d ->> 'fecha', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      )
    )
  end
$$;

alter table public.produtos
  add column tamanhos jsonb not null default '[]' check (public.opcoes_validas(tamanhos)),
  add column adicionais jsonb not null default '[]' check (public.opcoes_validas(adicionais));

alter table public.lojas
  add column bairros jsonb not null default '[]' check (public.opcoes_validas(bairros)),
  add column horarios jsonb check (public.horarios_validos(horarios)),
  add column chave_pix text check (length(chave_pix) between 5 and 77 and chave_pix !~ '\s');

grant insert (tamanhos, adicionais), update (tamanhos, adicionais) on public.produtos to authenticated;
grant insert (bairros, horarios, chave_pix), update (bairros, horarios, chave_pix) on public.lojas to authenticated;

alter table public.pedido_itens add column opcoes text;

create function privado.fuso(uf text) returns text
language sql immutable set search_path = '' as $$
  select case
    when uf = 'AC' then 'America/Rio_Branco'
    when uf in ('AM', 'RO', 'RR', 'MT', 'MS') then 'America/Manaus'
    else 'America/Sao_Paulo'
  end
$$;

create function privado.aberta_agora(loja public.lojas, dono public.perfis, momento timestamptz default now())
returns boolean
language plpgsql stable set search_path = '' as $$
declare
  local timestamp := momento at time zone privado.fuso(dono.uf);
  hora time := local::time;
  hoje jsonb := loja.horarios -> extract(dow from local)::int;
  ontem jsonb := loja.horarios -> ((extract(dow from local)::int + 6) % 7);
begin
  if not loja.aberta or dono.situacao <> 'aprovado' then
    return false;
  end if;
  if loja.horarios is null then
    return true;
  end if;
  -- Quem fecha depois da meia-noite tem "fecha" menor que "abre".
  return coalesce(
      hora >= (hoje ->> 'abre')::time
      and (hora < (hoje ->> 'fecha')::time or (hoje ->> 'fecha')::time <= (hoje ->> 'abre')::time), false)
    or coalesce(
      (ontem ->> 'fecha')::time <= (ontem ->> 'abre')::time and hora < (ontem ->> 'fecha')::time, false);
end $$;

create function privado.proxima_abertura(loja public.lojas, dono public.perfis, momento timestamptz default now())
returns text
language plpgsql stable set search_path = '' as $$
declare
  local timestamp := momento at time zone privado.fuso(dono.uf);
  dia int := extract(dow from local)::int;
  abre text;
begin
  if not loja.aberta or loja.horarios is null or dono.situacao <> 'aprovado' then
    return null;
  end if;
  for i in 0..7 loop
    abre := loja.horarios -> ((dia + i) % 7) ->> 'abre';
    if abre is not null and (i > 0 or abre::time > local::time) then
      return case i when 0 then 'hoje' when 1 then 'amanhã'
        else (array['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'])[(dia + i) % 7 + 1]
      end || ' às ' || abre;
    end if;
  end loop;
  return null;
end $$;

-- ------------------------------------------------------------------------ pix

-- O dinheiro cai direto na conta da loja, e ela confirma quando receber.
alter table public.pedidos
  add column pix_informado_em timestamptz,
  add column pix_confirmado_em timestamptz;

create function public.confirmar_pix(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pedidos set pix_confirmado_em = now(), atualizado_em = now()
  where id = p_id and empresa_id = auth.uid() and pagamento = 'pix' and pix_confirmado_em is null
    and status = 'recebido' and confirmado_em is not null;
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, 'pix_confirmado');
end $$;

create function public.informar_pix(p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos p set pix_informado_em = now()
  from public.pedido_links k
  where k.token = p_token and p.id = k.pedido_id and p.pagamento = 'pix' and p.status = 'recebido'
    and p.confirmado_em is not null and p.pix_informado_em is null and p.pix_confirmado_em is null
  returning p.* into pedido;
  if pedido.id is null then
    return; -- tocar duas vezes não é erro
  end if;
  perform privado.registrar(pedido.id, 'pix_informado');
  perform privado.avisar(pedido.empresa_id, pedido, 'pix_informado', 'Cliente avisou que pagou o Pix',
    'Pedido nº ' || pedido.numero || ': confira na sua conta e confirme.');
end $$;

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
  if pedido.pagamento = 'pix' and pedido.pix_confirmado_em is null then
    raise exception 'Confirme que o Pix caiu antes de chamar o entregador.';
  end if;
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar_entregadores(pedido);
end $$;

-- ---------------------------------------------------------- funções do cliente

drop function public.listar_lojas();
create function public.listar_lojas() returns table (
  slug text, nome text, descricao text, categoria text, cidade text, uf text, cidade_chave text,
  taxa_centavos integer, taxa_varia boolean, aberta boolean, abre text, foto text
)
language sql stable security definer set search_path = '' as $$
  select l.slug, p.nome, l.descricao, l.categoria, p.cidade, p.uf, p.cidade_chave,
    coalesce((select min((b ->> 'preco_centavos')::int) from jsonb_array_elements(l.bairros) b), l.taxa_centavos),
    (select count(distinct b ->> 'preco_centavos') > 1 from jsonb_array_elements(l.bairros) b),
    privado.aberta_agora(l, p) as aberta, privado.proxima_abertura(l, p),
    (select x.foto from public.produtos x
     where x.loja_id = l.id and x.disponivel and x.foto is not null order by x.criado_em limit 1)
  from public.lojas l join public.perfis p on p.id = l.id
  where p.situacao = 'aprovado'
    and exists (select 1 from public.produtos x where x.loja_id = l.id and x.disponivel)
  order by privado.aberta_agora(l, p) desc, p.nome
$$;

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria,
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

-- Cada item de p_itens: {produto_id, quantidade, observacao, tamanho, adicionais: ["Bacon"]}.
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
  p_observacao text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja public.lojas;
  dono public.perfis;
  pedido public.pedidos;
  linhas jsonb;
  subtotal bigint;
  taxa integer;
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

  taxa := loja.taxa_centavos;
  if jsonb_array_length(loja.bairros) > 0 then
    select (b ->> 'preco_centavos')::int into taxa
    from jsonb_array_elements(loja.bairros) b where b ->> 'nome' = trim(p_bairro);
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

  if jsonb_array_length(linhas) is distinct from jsonb_array_length(p_itens) or subtotal + taxa <> p_total_centavos then
    raise exception 'O cardápio mudou. Confira sua sacola e envie de novo.';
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
    trim(p_bairro), taxa, p_pagamento
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao
  ) values (
    pedido.id, trim(p_nome), p_telefone,
    trim(p_endereco) || ', ' || trim(p_bairro) || ', ' || dono.cidade || ' - ' || dono.uf,
    nullif(trim(p_complemento), ''), resumo, p_total_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end, nullif(trim(p_observacao), '')
  );

  insert into public.pedido_itens (pedido_id, produto_id, nome, opcoes, preco_centavos, quantidade, observacao)
  select pedido.id, (l ->> 'produto_id')::uuid, l ->> 'nome', l ->> 'opcoes', (l ->> 'preco')::int,
    (l ->> 'quantidade')::int, l ->> 'observacao'
  from jsonb_array_elements(linhas) l;

  insert into public.pedido_links (token, pedido_id) values (p_token, pedido.id);
  perform privado.registrar(pedido.id, 'recebido');
  perform privado.avisar(dono.id, pedido, 'novo_pedido',
    'Novo pedido: R$ ' || replace(to_char(p_total_centavos / 100.0, 'FM999990.00'), '.', ','),
    'Pedido nº ' || pedido.numero || ': ' || trim(p_nome) || ', ' || trim(p_bairro) || '.');
end $$;

create or replace function public.acompanhar(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', p.numero, 'status', p.status, 'confirmado', p.confirmado_em is not null, 'pronto', p.pronto,
    'criado_em', p.criado_em, 'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone, 'loja_slug', l.slug,
    'entregador_nome', split_part(p.entregador_nome, ' ', 1), 'entregador_veiculo', p.entregador_veiculo,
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

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.sou_admin, public.admin_perfis, public.admin_decidir, public.opcoes_validas, public.horarios_validos,
  public.confirmar_pix, public.informar_pix, public.listar_lojas
from public, anon, authenticated;
grant execute on function
  public.sou_admin, public.admin_perfis, public.admin_decidir, public.opcoes_validas, public.horarios_validos,
  public.confirmar_pix
to authenticated;
grant execute on function public.informar_pix, public.listar_lojas to anon, authenticated;

-- Para a loja saber se a demora é falta de gente na rua.
create function public.entregadores_online() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.perfis e
  where e.tipo = 'entregador' and e.online and e.situacao = 'aprovado'
    and e.cidade_chave = (select p.cidade_chave from public.perfis p where p.id = auth.uid())
$$;

-- Administrador que também tem perfil recebe um aviso a cada cadastro novo.
create function privado.avisar_cadastro() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.avisos (usuario_id, tipo, titulo, corpo)
  select p.id, 'novo_cadastro', 'Novo cadastro para aprovar', new.nome || ', ' || new.cidade || ' - ' || new.uf
  from privado.administradores a join public.perfis p on p.id = a.id
  where p.id <> new.id;
  return null;
end $$;
create trigger perfil_novo after insert on public.perfis
  for each row execute function privado.avisar_cadastro();

revoke execute on function privado.avisar_cadastro, public.entregadores_online from public, anon, authenticated;
grant execute on function public.entregadores_online to authenticated;
