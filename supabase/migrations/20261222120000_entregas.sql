-- iziFood entregas: empresas publicam pedidos, entregadores aceitam e levam.
-- Toda mudança de pedido passa pelas funções deste arquivo. O app não tem
-- permissão de escrever direto em pedidos, então a regra vale para qualquer cliente.

create schema if not exists privado;
revoke all on schema privado from public;

create type public.tipo_perfil as enum ('empresa', 'entregador');

-- recebido:     pedido registrado, entregador ainda não foi chamado
-- buscando:     visível para os entregadores online da cidade
-- aceito:       entregador a caminho da loja
-- na_loja:      entregador esperando na loja
-- coletado:     entregador a caminho do cliente
-- entregue, nao_entregue e cancelado são finais
create type public.status_pedido as enum (
  'recebido', 'buscando', 'aceito', 'na_loja', 'coletado', 'entregue', 'nao_entregue', 'cancelado'
);

create type public.forma_pagamento as enum ('pago', 'dinheiro', 'cartao');

-- "São Paulo" e "sao paulo " precisam ser a mesma cidade.
create function public.chave_cidade(cidade text, uf text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(
    translate(lower(trim(cidade)), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'),
    '[^a-z0-9]+', '-', 'g'
  ) || '-' || lower(trim(uf))
$$;

create table public.perfis (
  id uuid primary key references auth.users (id) on delete cascade,
  tipo public.tipo_perfil not null,
  nome text not null check (length(trim(nome)) between 2 and 80),
  telefone text not null check (telefone ~ '^[0-9]{10,11}$'),
  cidade text not null check (length(trim(cidade)) between 2 and 80),
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  cidade_chave text not null generated always as (public.chave_cidade(cidade, uf)) stored,
  endereco text check (length(endereco) <= 200), -- só empresa
  veiculo text check (veiculo in ('moto', 'bicicleta', 'carro', 'a_pe')), -- só entregador
  placa text check (length(placa) <= 10),
  online boolean not null default false,
  criado_em timestamptz not null default now(),
  check (tipo <> 'empresa' or length(trim(coalesce(endereco, ''))) >= 5),
  check (tipo <> 'entregador' or veiculo is not null)
);
create index perfis_entregadores_online on public.perfis (cidade_chave) where tipo = 'entregador' and online;

-- Só o que um entregador pode ver ANTES de aceitar. Dados do cliente ficam em pedidos_cliente.
create table public.pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  origem text not null default 'manual' check (origem in ('manual', 'catalogo')),
  status public.status_pedido not null,
  pronto boolean not null default false,
  empresa_id uuid not null references public.perfis (id),
  loja_nome text not null,
  loja_telefone text not null,
  loja_endereco text not null,
  cidade_chave text not null,
  destino_bairro text not null check (length(trim(destino_bairro)) between 2 and 80),
  taxa_centavos integer not null check (taxa_centavos between 0 and 100000),
  pagamento public.forma_pagamento not null,
  entregador_id uuid references public.perfis (id),
  entregador_nome text,
  entregador_telefone text,
  entregador_veiculo text,
  entregador_placa text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (status in ('recebido', 'buscando', 'cancelado') or entregador_id is not null),
  check (status not in ('recebido', 'buscando') or entregador_id is null)
);
create index pedidos_empresa on public.pedidos (empresa_id, criado_em desc);
create index pedidos_entregador on public.pedidos (entregador_id, criado_em desc);
create index pedidos_buscando on public.pedidos (cidade_chave) where status = 'buscando';

create table public.pedidos_cliente (
  pedido_id uuid primary key references public.pedidos (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 2 and 80),
  telefone text not null check (telefone ~ '^[0-9]{10,11}$'),
  endereco text not null check (length(trim(endereco)) between 5 and 200),
  complemento text check (length(complemento) <= 200),
  itens text not null check (length(trim(itens)) between 1 and 2000),
  valor_centavos integer not null check (valor_centavos between 0 and 10000000),
  troco_centavos integer check (troco_centavos >= valor_centavos),
  observacao text check (length(observacao) <= 500)
);

create table public.pedido_eventos (
  id bigint generated always as identity primary key,
  pedido_id uuid not null references public.pedidos (id) on delete cascade,
  tipo text not null, -- um status_pedido, 'pronto' ou 'desistencia'
  autor_id uuid,
  criado_em timestamptz not null default now()
);
create index pedido_eventos_pedido on public.pedido_eventos (pedido_id, id);

-- Caixa de notificações. Cada linha nova chega no app por realtime e no celular por push.
create table public.avisos (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  pedido_id uuid not null references public.pedidos (id) on delete cascade,
  tipo text not null,
  titulo text not null,
  corpo text not null,
  lido_em timestamptz,
  criado_em timestamptz not null default now()
);
create index avisos_usuario on public.avisos (usuario_id, id desc);

create table public.dispositivos (
  -- O servidor faz POST neste endereço, então só aceitamos os serviços de push dos navegadores.
  endpoint text primary key check (
    endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
  ),
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  criado_em timestamptz not null default now()
);
create index dispositivos_usuario on public.dispositivos (usuario_id);

-- ---------------------------------------------------------------- permissões

alter table public.perfis enable row level security;
alter table public.pedidos enable row level security;
alter table public.pedidos_cliente enable row level security;
alter table public.pedido_eventos enable row level security;
alter table public.avisos enable row level security;
alter table public.dispositivos enable row level security;

revoke all on public.perfis, public.pedidos, public.pedidos_cliente, public.pedido_eventos,
  public.avisos, public.dispositivos from anon, authenticated;

grant select on public.perfis, public.pedidos, public.pedidos_cliente, public.pedido_eventos, public.avisos
  to authenticated;
-- tipo fica de fora do update: empresa não vira entregador e vice-versa.
grant insert (id, tipo, nome, telefone, cidade, uf, endereco, veiculo, placa) on public.perfis to authenticated;
grant update (nome, telefone, cidade, uf, endereco, veiculo, placa, online) on public.perfis to authenticated;
grant update (lido_em) on public.avisos to authenticated;
grant select on public.avisos to service_role;
grant select, delete on public.dispositivos to service_role;

create policy "vê o próprio perfil" on public.perfis for select to authenticated
  using (id = (select auth.uid()));
create policy "cria o próprio perfil" on public.perfis for insert to authenticated
  with check (id = (select auth.uid()));
create policy "edita o próprio perfil" on public.perfis for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "empresa vê seus pedidos" on public.pedidos for select to authenticated
  using (empresa_id = (select auth.uid()));
create policy "entregador vê suas entregas" on public.pedidos for select to authenticated
  using (entregador_id = (select auth.uid()));
create policy "entregador vê pedidos abertos na cidade" on public.pedidos for select to authenticated
  using (
    status = 'buscando'
    and cidade_chave = (
      select p.cidade_chave from public.perfis p where p.id = (select auth.uid()) and p.tipo = 'entregador'
    )
  );

create policy "empresa vê o cliente" on public.pedidos_cliente for select to authenticated
  using (exists (
    select 1 from public.pedidos p where p.id = pedido_id and p.empresa_id = (select auth.uid())
  ));
-- O endereço do cliente some para o entregador quando a entrega termina.
create policy "entregador vê o cliente durante a entrega" on public.pedidos_cliente for select to authenticated
  using (exists (
    select 1 from public.pedidos p
    where p.id = pedido_id and p.entregador_id = (select auth.uid())
      and p.status in ('aceito', 'na_loja', 'coletado')
  ));

create policy "participantes veem os eventos" on public.pedido_eventos for select to authenticated
  using (exists (
    select 1 from public.pedidos p
    where p.id = pedido_id and (select auth.uid()) in (p.empresa_id, p.entregador_id)
  ));

create policy "vê os próprios avisos" on public.avisos for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy "marca os próprios avisos como lidos" on public.avisos for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));

-- ------------------------------------------------------------ funções internas

create function privado.perfil_atual(esperado public.tipo_perfil) returns public.perfis
language plpgsql stable security definer set search_path = '' as $$
declare
  eu public.perfis;
begin
  select * into eu from public.perfis where id = auth.uid();
  if eu.id is null or eu.tipo <> esperado then
    raise exception 'Sua conta não pode fazer isso.' using errcode = '42501';
  end if;
  return eu;
end $$;

create function privado.registrar(pedido uuid, evento text) returns void
language sql security definer set search_path = '' as $$
  insert into public.pedido_eventos (pedido_id, tipo, autor_id) values (pedido, evento, auth.uid())
$$;

create function privado.avisar(usuario uuid, pedido public.pedidos, tipo text, titulo text, corpo text) returns void
language sql security definer set search_path = '' as $$
  insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
  values (usuario, pedido.id, tipo, titulo, corpo)
$$;

create function privado.avisar_entregadores(pedido public.pedidos, exceto uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
  select p.id, pedido.id, 'nova_entrega',
    'Nova entrega: R$ ' || replace(to_char(pedido.taxa_centavos / 100.0, 'FM999990.00'), '.', ','),
    pedido.loja_nome || ' → ' || pedido.destino_bairro
  from public.perfis p
  where p.tipo = 'entregador' and p.online and p.cidade_chave = pedido.cidade_chave
    and p.id is distinct from exceto
$$;

-- ------------------------------------------------------------ ações da empresa

create function public.criar_pedido(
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
  p_chamar_agora boolean default true
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('empresa');
  pedido public.pedidos;
begin
  insert into public.pedidos (
    status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento
  ) values (
    case when p_chamar_agora then 'buscando' else 'recebido' end::public.status_pedido,
    eu.id, eu.nome, eu.telefone, eu.endereco || ', ' || eu.cidade || ' - ' || eu.uf, eu.cidade_chave,
    trim(p_cliente_bairro), p_taxa_centavos, p_pagamento
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao
  ) values (
    pedido.id, trim(p_cliente_nome), p_cliente_telefone,
    trim(p_cliente_endereco) || ', ' || trim(p_cliente_bairro) || ', ' || eu.cidade || ' - ' || eu.uf,
    nullif(trim(p_cliente_complemento), ''), trim(p_itens), p_valor_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end,
    nullif(trim(p_observacao), '')
  );

  perform privado.registrar(pedido.id, 'recebido');
  if p_chamar_agora then
    perform privado.registrar(pedido.id, 'buscando');
    perform privado.avisar_entregadores(pedido);
  end if;
  return pedido.id;
end $$;

create function public.chamar_entregador(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'buscando', atualizado_em = now()
  where id = p_id and empresa_id = auth.uid() and status = 'recebido'
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar_entregadores(pedido);
end $$;

create function public.marcar_pronto(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set pronto = true, atualizado_em = now()
  where id = p_id and empresa_id = auth.uid() and not pronto
    and status in ('recebido', 'buscando', 'aceito', 'na_loja')
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(pedido.id, 'pronto');
  if pedido.entregador_id is not null then
    perform privado.avisar(pedido.entregador_id, pedido, 'pronto', 'Pedido pronto para coleta',
      pedido.loja_nome || ' já separou o pedido nº ' || pedido.numero || '.');
  end if;
end $$;

create function public.cancelar_pedido(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'cancelado', atualizado_em = now()
  where id = p_id and empresa_id = auth.uid() and status in ('recebido', 'buscando', 'aceito', 'na_loja')
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido não pode mais ser cancelado.';
  end if;
  perform privado.registrar(pedido.id, 'cancelado');
  if pedido.entregador_id is not null then
    perform privado.avisar(pedido.entregador_id, pedido, 'cancelado', 'Entrega cancelada',
      pedido.loja_nome || ' cancelou o pedido nº ' || pedido.numero || '. Não precisa mais ir.');
  end if;
end $$;

-- --------------------------------------------------------- ações do entregador

create function public.aceitar_pedido(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
  pedido public.pedidos;
begin
  -- Dois aceites ao mesmo tempo: o segundo espera a trava, reavalia o where e não encontra nada.
  update public.pedidos set
    status = 'aceito', entregador_id = eu.id, entregador_nome = eu.nome,
    entregador_telefone = eu.telefone, entregador_veiculo = eu.veiculo, entregador_placa = eu.placa,
    atualizado_em = now()
  where id = p_id and status = 'buscando' and cidade_chave = eu.cidade_chave
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Essa entrega não está mais disponível.';
  end if;
  perform privado.registrar(pedido.id, 'aceito');
  perform privado.avisar(pedido.empresa_id, pedido, 'aceito', eu.nome || ' aceitou a entrega',
    'Pedido nº ' || pedido.numero || ': está a caminho da loja.');
end $$;

create function public.avancar_entrega(p_id uuid, p_status public.status_pedido) returns void
language plpgsql security definer set search_path = '' as $$
declare
  anterior public.status_pedido := case p_status
    when 'na_loja' then 'aceito'
    when 'coletado' then 'na_loja'
    when 'entregue' then 'coletado'
    when 'nao_entregue' then 'coletado'
  end;
  pedido public.pedidos;
begin
  update public.pedidos set status = p_status, atualizado_em = now()
  where id = p_id and entregador_id = auth.uid() and status = anterior
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Esta entrega já foi atualizada.';
  end if;
  perform privado.registrar(pedido.id, p_status::text);
  perform privado.avisar(pedido.empresa_id, pedido, p_status::text,
    case p_status
      when 'na_loja' then pedido.entregador_nome || ' chegou para coletar'
      when 'coletado' then 'Pedido saiu para entrega'
      when 'entregue' then 'Pedido entregue'
      else 'Entrega não realizada'
    end,
    'Pedido nº ' || pedido.numero || case p_status
      when 'na_loja' then ': pode entregar o pacote.'
      when 'coletado' then ': ' || pedido.entregador_nome || ' está indo até o cliente.'
      when 'entregue' then ': ' || pedido.entregador_nome || ' concluiu a entrega.'
      else ': fale com ' || pedido.entregador_nome || ' para combinar a devolução.'
    end);
end $$;

create function public.desistir_entrega(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
  pedido public.pedidos;
begin
  update public.pedidos set
    status = 'buscando', entregador_id = null, entregador_nome = null,
    entregador_telefone = null, entregador_veiculo = null, entregador_placa = null,
    atualizado_em = now()
  where id = p_id and entregador_id = eu.id and status in ('aceito', 'na_loja')
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Depois da coleta não dá mais para desistir.';
  end if;
  perform privado.registrar(pedido.id, 'desistencia');
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar(pedido.empresa_id, pedido, 'desistencia', eu.nome || ' desistiu da entrega',
    'Pedido nº ' || pedido.numero || ': já estamos chamando outro entregador.');
  perform privado.avisar_entregadores(pedido, eu.id);
end $$;

-- ---------------------------------------------------------------- dispositivos

-- Se outra pessoa entrar no mesmo aparelho, o aparelho passa a ser dela.
create function public.registrar_dispositivo(p_endpoint text, p_p256dh text, p_auth text) returns void
language sql security definer set search_path = '' as $$
  insert into public.dispositivos (endpoint, usuario_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth
$$;

create function public.remover_dispositivo(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.dispositivos where endpoint = p_endpoint and usuario_id = auth.uid()
$$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema privado from public, anon, authenticated;
grant execute on function
  public.chave_cidade, public.criar_pedido, public.chamar_entregador, public.marcar_pronto,
  public.cancelar_pedido, public.aceitar_pedido, public.avancar_entrega, public.desistir_entrega,
  public.registrar_dispositivo, public.remover_dispositivo
to authenticated;

-- ------------------------------------------------------------- realtime e push

alter publication supabase_realtime add table public.avisos;

create extension if not exists pg_net with schema extensions;

-- Chama a edge function enviar-push. Sem os segredos push_url e push_segredo no Vault,
-- o push fica desligado e o resto do app funciona normalmente.
create function privado.enviar_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  url text;
  segredo text;
begin
  select decrypted_secret into url from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into segredo from vault.decrypted_secrets where name = 'push_segredo';
  if url is not null and segredo is not null and exists (select 1 from novos) then
    perform net.http_post(
      url := url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-segredo', segredo),
      body := jsonb_build_object('avisos', (select jsonb_agg(id) from novos))
    );
  end if;
  return null;
end $$;
revoke execute on function privado.enviar_push from public, anon, authenticated;

create trigger avisos_push after insert on public.avisos
  referencing new table as novos for each statement execute function privado.enviar_push();
