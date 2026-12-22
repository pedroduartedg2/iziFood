-- Uma loja deixa de ser um login. Pessoas entram em uma ou mais unidades com um papel,
-- e a loja pode ter entregadores fixos. Os dois entram por um link de convite.

-- -------------------------------------------------------------------- equipe

alter table public.perfis drop constraint perfis_id_fkey;
-- Só o entregador é a própria conta. A empresa tem id próprio e vive enquanto tiver histórico.
alter table public.perfis add column conta_id uuid
  generated always as (case when tipo = 'entregador' then id end) stored
  references auth.users (id) on delete cascade;

create table public.equipe (
  empresa_id uuid not null references public.perfis (id) on delete cascade,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  papel text not null check (papel in ('dono', 'gerente', 'atendente')),
  nome text not null check (length(trim(nome)) between 2 and 80),
  criado_em timestamptz not null default now(),
  primary key (empresa_id, usuario_id)
);
create index equipe_usuario on public.equipe (usuario_id);
insert into public.equipe (empresa_id, usuario_id, papel, nome)
  select id, id, 'dono', 'Dono' from public.perfis where tipo = 'empresa';

create table public.entregadores_fixos (
  empresa_id uuid not null references public.perfis (id) on delete cascade,
  entregador_id uuid not null references public.perfis (id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (empresa_id, entregador_id)
);
create index entregadores_fixos_entregador on public.entregadores_fixos (entregador_id);

create table privado.convites (
  token uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.perfis (id) on delete cascade,
  papel text not null check (papel in ('gerente', 'atendente', 'entregador')),
  expira_em timestamptz not null default now() + interval '7 days'
);

-- Unidades em que a pessoa logada tem pelo menos este papel. É a base de todas as permissões da loja.
create function public.minhas_empresas(p_minimo text default 'atendente') returns setof uuid
language sql stable security definer set search_path = '' as $$
  select empresa_id from public.equipe
  where usuario_id = auth.uid()
    and array_position(array['atendente', 'gerente', 'dono'], papel)
      >= array_position(array['atendente', 'gerente', 'dono'], p_minimo)
$$;

create function privado.exigir_papel(empresa uuid, minimo text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if empresa is null or empresa not in (select public.minhas_empresas(minimo)) then
    raise exception 'Você não tem permissão para fazer isso nesta loja.' using errcode = '42501';
  end if;
end $$;

-- Avisos e aparelhos são da pessoa, não da loja.
alter table public.avisos drop constraint avisos_usuario_id_fkey;
alter table public.avisos add foreign key (usuario_id) references auth.users (id) on delete cascade;
alter table public.avisos add column empresa_id uuid references public.perfis (id) on delete cascade;
update public.avisos a set empresa_id = a.usuario_id
  from public.perfis p where p.id = a.usuario_id and p.tipo = 'empresa';
alter table public.dispositivos drop constraint dispositivos_usuario_id_fkey;
alter table public.dispositivos add foreign key (usuario_id) references auth.users (id) on delete cascade;

-- Avisa todo mundo da unidade. Quem cuida de mais de uma vê de qual se trata.
create function privado.avisar_equipe(
  p_empresa uuid, p_tipo text, p_titulo text, p_corpo text, p_pedido uuid default null, p_minimo text default 'atendente'
) returns void
language sql security definer set search_path = '' as $$
  insert into public.avisos (usuario_id, empresa_id, pedido_id, tipo, titulo, corpo)
  select e.usuario_id, p_empresa, p_pedido, p_tipo, p_titulo,
    case when (select count(*) from public.equipe o where o.usuario_id = e.usuario_id) > 1
      then p.nome || '. ' else '' end || p_corpo
  from public.equipe e join public.perfis p on p.id = e.empresa_id
  where e.empresa_id = p_empresa and (p_minimo <> 'dono' or e.papel = 'dono')
$$;

create or replace function privado.avisar(usuario uuid, pedido public.pedidos, tipo text, titulo text, corpo text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if usuario = pedido.empresa_id then
    perform privado.avisar_equipe(usuario, tipo, titulo, corpo, pedido.id);
  else
    insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
    values (usuario, pedido.id, tipo, titulo, corpo);
  end if;
end $$;

create or replace function privado.avisar_cadastro() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.avisos (usuario_id, tipo, titulo, corpo)
  select a.id, 'novo_cadastro', 'Novo cadastro para aprovar', new.nome || ', ' || new.cidade || ' - ' || new.uf
  from privado.administradores a
  where a.id is distinct from auth.uid();
  return null;
end $$;

-- ---------------------------------------------------------------- permissões

alter table public.equipe enable row level security;
alter table public.entregadores_fixos enable row level security;
revoke all on public.equipe, public.entregadores_fixos from anon, authenticated;
grant select on public.equipe, public.entregadores_fixos to authenticated;

create policy "vê a equipe das próprias unidades" on public.equipe for select to authenticated
  using (empresa_id in (select public.minhas_empresas()));
create policy "loja e entregador veem o vínculo" on public.entregadores_fixos for select to authenticated
  using (entregador_id = (select auth.uid()) or empresa_id in (select public.minhas_empresas()));

drop policy "vê o próprio perfil" on public.perfis;
drop policy "cria o próprio perfil" on public.perfis;
drop policy "edita o próprio perfil" on public.perfis;
create policy "vê o próprio perfil e as próprias unidades" on public.perfis for select to authenticated
  using (id = (select auth.uid()) or id in (select public.minhas_empresas()));
-- Empresa nasce por criar_empresa, que já coloca o dono na equipe.
create policy "entregador cria o próprio perfil" on public.perfis for insert to authenticated
  with check (id = (select auth.uid()) and tipo = 'entregador');
create policy "edita o próprio perfil e as próprias unidades" on public.perfis for update to authenticated
  using (id = (select auth.uid()) or id in (select public.minhas_empresas('gerente')))
  with check (id = (select auth.uid()) or id in (select public.minhas_empresas('gerente')));

drop policy "empresa vê seus pedidos" on public.pedidos;
create policy "equipe vê os pedidos da unidade" on public.pedidos for select to authenticated
  using (empresa_id in (select public.minhas_empresas()));
drop policy "empresa vê o cliente" on public.pedidos_cliente;
create policy "equipe vê o cliente" on public.pedidos_cliente for select to authenticated
  using (exists (
    select 1 from public.pedidos p where p.id = pedido_id and p.empresa_id in (select public.minhas_empresas())
  ));
drop policy "participantes veem os eventos" on public.pedido_eventos;
create policy "participantes veem os eventos" on public.pedido_eventos for select to authenticated
  using (exists (
    select 1 from public.pedidos p where p.id = pedido_id
      and (p.entregador_id = (select auth.uid()) or p.empresa_id in (select public.minhas_empresas()))
  ));
drop policy "empresa vê os itens" on public.pedido_itens;
create policy "equipe vê os itens" on public.pedido_itens for select to authenticated
  using (exists (
    select 1 from public.pedidos p where p.id = pedido_id and p.empresa_id in (select public.minhas_empresas())
  ));

drop policy "vê a própria loja" on public.lojas;
drop policy "empresa cria a própria loja" on public.lojas;
drop policy "edita a própria loja" on public.lojas;
create policy "equipe vê a loja" on public.lojas for select to authenticated
  using (id in (select public.minhas_empresas()));
create policy "dono cria a loja" on public.lojas for insert to authenticated
  with check (id in (select public.minhas_empresas('dono')));
create policy "equipe edita a loja" on public.lojas for update to authenticated
  using (id in (select public.minhas_empresas())) with check (id in (select public.minhas_empresas()));

drop policy "cuida dos próprios produtos" on public.produtos;
create policy "equipe vê os produtos" on public.produtos for select to authenticated
  using (loja_id in (select public.minhas_empresas()));
create policy "gerente cria produtos" on public.produtos for insert to authenticated
  with check (loja_id in (select public.minhas_empresas('gerente')));
create policy "equipe edita produtos" on public.produtos for update to authenticated
  using (loja_id in (select public.minhas_empresas())) with check (loja_id in (select public.minhas_empresas()));
create policy "gerente exclui produtos" on public.produtos for delete to authenticated
  using (loja_id in (select public.minhas_empresas('gerente')));

drop policy "loja envia fotos na própria pasta" on storage.objects;
drop policy "loja vê as próprias fotos" on storage.objects;
drop policy "loja apaga as próprias fotos" on storage.objects;
create policy "gerente envia fotos na pasta da loja" on storage.objects for insert to authenticated
  with check (bucket_id = 'produtos'
    and (storage.foldername(name))[1] in (select x::text from public.minhas_empresas('gerente') x));
create policy "gerente vê as fotos da loja" on storage.objects for select to authenticated
  using (bucket_id = 'produtos'
    and (storage.foldername(name))[1] in (select x::text from public.minhas_empresas('gerente') x));
create policy "gerente apaga as fotos da loja" on storage.objects for delete to authenticated
  using (bucket_id = 'produtos'
    and (storage.foldername(name))[1] in (select x::text from public.minhas_empresas('gerente') x));

-- Atendente só abre e fecha a loja e marca produto em falta. A chave Pix é só do dono.
create function privado.limitar_atendente() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  livre text := case tg_table_name when 'lojas' then 'aberta' else 'disponivel' end;
  empresa uuid := (to_jsonb(new) ->> case tg_table_name when 'lojas' then 'id' else 'loja_id' end)::uuid;
begin
  if auth.uid() is null then
    return new; -- manutenção pelo painel do Supabase
  end if;
  if to_jsonb(new) - livre is distinct from to_jsonb(old) - livre then
    perform privado.exigir_papel(empresa, 'gerente');
  end if;
  if to_jsonb(new) -> 'chave_pix' is distinct from to_jsonb(old) -> 'chave_pix' then
    perform privado.exigir_papel(empresa, 'dono');
  end if;
  return new;
end $$;
create trigger lojas_por_papel before update on public.lojas
  for each row execute function privado.limitar_atendente();
create trigger produtos_por_papel before update on public.produtos
  for each row execute function privado.limitar_atendente();

-- ------------------------------------------------------------------ unidades

create function public.criar_empresa(
  p_nome text, p_telefone text, p_endereco text, p_cidade text, p_uf text
) returns public.perfis
language plpgsql security definer set search_path = '' as $$
declare
  nova public.perfis;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  if (select count(*) from public.minhas_empresas('dono')) >= 50 then
    raise exception 'Você chegou ao limite de unidades. Fale com o iziFood.';
  end if;
  insert into public.perfis (id, tipo, nome, telefone, endereco, cidade, uf)
  values (gen_random_uuid(), 'empresa', trim(p_nome), p_telefone, trim(p_endereco), trim(p_cidade), p_uf)
  returning * into nova;
  insert into public.equipe (empresa_id, usuario_id, papel, nome)
  values (nova.id, auth.uid(), 'dono',
    coalesce((select e.nome from public.equipe e where e.usuario_id = auth.uid() order by e.criado_em limit 1), 'Dono'));
  return nova;
end $$;

-- ------------------------------------------------------------------ convites

create function public.criar_convite(p_empresa_id uuid, p_papel text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  novo uuid;
begin
  perform privado.exigir_papel(p_empresa_id, case when p_papel = 'entregador' then 'gerente' else 'dono' end);
  delete from privado.convites where expira_em < now();
  insert into privado.convites (empresa_id, papel) values (p_empresa_id, p_papel) returning token into novo;
  return novo;
end $$;

create function public.ver_convite(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('loja', p.nome, 'papel', c.papel)
  from privado.convites c join public.perfis p on p.id = c.empresa_id
  where c.token = p_token and c.expira_em > now()
$$;

-- Vale uma vez. Devolve a unidade para o app já abrir nela.
create function public.aceitar_convite(p_token uuid, p_nome text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  convite privado.convites;
  eu public.perfis;
  quem text;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  delete from privado.convites where token = p_token and expira_em > now() returning * into convite;
  if convite.token is null then
    raise exception 'Este convite já foi usado ou venceu. Peça outro para a loja.';
  end if;

  if convite.papel = 'entregador' then
    eu := privado.perfil_atual('entregador');
    quem := eu.nome;
    insert into public.entregadores_fixos (empresa_id, entregador_id)
    values (convite.empresa_id, eu.id) on conflict do nothing;
    perform privado.avisar_equipe(convite.empresa_id, 'equipe', 'Novo entregador fixo', quem || ' aceitou seu convite.');
  else
    if exists (select 1 from public.equipe where empresa_id = convite.empresa_id and usuario_id = auth.uid()) then
      raise exception 'Você já faz parte desta loja. O convite continua valendo para outra pessoa.';
    end if;
    quem := trim(p_nome);
    perform privado.avisar_equipe(convite.empresa_id, 'equipe', 'Novo na equipe', quem || ' entrou como ' || convite.papel || '.',
      null, 'dono');
    insert into public.equipe (empresa_id, usuario_id, papel, nome)
    values (convite.empresa_id, auth.uid(), convite.papel, quem);
  end if;
  return convite.empresa_id;
end $$;

create function public.mudar_papel(p_empresa_id uuid, p_usuario_id uuid, p_papel text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  if p_usuario_id = auth.uid() then
    raise exception 'Você não pode mudar o seu próprio papel.';
  end if;
  update public.equipe set papel = p_papel where empresa_id = p_empresa_id and usuario_id = p_usuario_id;
end $$;

-- O dono tira qualquer pessoa, e cada um pode sair. A loja nunca fica sem dono.
create function public.remover_da_equipe(p_empresa_id uuid, p_usuario_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_usuario_id <> auth.uid() then
    perform privado.exigir_papel(p_empresa_id, 'dono');
  end if;
  perform 1 from public.equipe where empresa_id = p_empresa_id and papel = 'dono' order by usuario_id for update;
  if not exists (
    select 1 from public.equipe where empresa_id = p_empresa_id and papel = 'dono' and usuario_id <> p_usuario_id
  ) then
    raise exception 'A loja precisa de pelo menos um dono.';
  end if;
  delete from public.equipe where empresa_id = p_empresa_id and usuario_id = p_usuario_id;
  -- Os avisos têm nome de cliente.
  delete from public.avisos where empresa_id = p_empresa_id and usuario_id = p_usuario_id;
end $$;

create function public.listar_fixos(p_empresa_id uuid) returns table (
  id uuid, nome text, telefone text, veiculo text, online boolean, situacao text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  return query
    select p.id, p.nome, p.telefone, p.veiculo, p.online, p.situacao
    from public.entregadores_fixos f join public.perfis p on p.id = f.entregador_id
    where f.empresa_id = p_empresa_id order by p.online desc, p.nome;
end $$;

create function public.remover_fixo(p_empresa_id uuid, p_entregador_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_entregador_id <> auth.uid() then
    perform privado.exigir_papel(p_empresa_id, 'gerente');
  end if;
  delete from public.entregadores_fixos where empresa_id = p_empresa_id and entregador_id = p_entregador_id;
end $$;

-- ------------------------------------------------------- pedidos e entregadores

-- true: só os entregadores fixos da loja veem o pedido.
alter table public.pedidos add column so_fixos boolean not null default false;

-- Fixo da loja vê os pedidos dela mesmo morando em outra cidade.
create function privado.pode_entregar(entregador public.perfis, pedido public.pedidos) returns boolean
language sql stable security definer set search_path = '' as $$
  select entregador.tipo = 'entregador' and entregador.situacao = 'aprovado' and (
    (not pedido.so_fixos and entregador.cidade_chave = pedido.cidade_chave)
    or exists (
      select 1 from public.entregadores_fixos f
      where f.empresa_id = pedido.empresa_id and f.entregador_id = entregador.id
    )
  )
$$;

drop policy "entregador vê pedidos abertos na cidade" on public.pedidos;
create policy "entregador vê pedidos abertos para ele" on public.pedidos for select to authenticated
  using (status = 'buscando' and exists (
    select 1 from public.perfis e
    where e.id = (select auth.uid()) and e.tipo = 'entregador' and e.situacao = 'aprovado' and (
      (not so_fixos and e.cidade_chave = pedidos.cidade_chave)
      or exists (
        select 1 from public.entregadores_fixos f
        where f.empresa_id = pedidos.empresa_id and f.entregador_id = e.id
      )
    )
  ));

create or replace function privado.avisar_entregadores(pedido public.pedidos, exceto uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
  select p.id, pedido.id, 'nova_entrega',
    'Nova entrega: R$ ' || replace(to_char(pedido.taxa_centavos / 100.0, 'FM999990.00'), '.', ','),
    pedido.loja_nome || ' → ' || pedido.destino_bairro
  from public.perfis p
  where p.tipo = 'entregador' and p.online and privado.pode_entregar(p, pedido) and p.id is distinct from exceto
$$;

create or replace function public.aceitar_pedido(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
  pedido public.pedidos;
begin
  -- Dois aceites ao mesmo tempo: o segundo espera a trava, reavalia o where e não encontra nada.
  update public.pedidos p set
    status = 'aceito', entregador_id = eu.id, entregador_nome = eu.nome,
    entregador_telefone = eu.telefone, entregador_veiculo = eu.veiculo, entregador_placa = eu.placa,
    atualizado_em = now()
  where id = p_id and status = 'buscando' and (
    (not so_fixos and cidade_chave = eu.cidade_chave)
    or exists (select 1 from public.entregadores_fixos f where f.empresa_id = p.empresa_id and f.entregador_id = eu.id)
  )
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Essa entrega não está mais disponível.';
  end if;
  perform privado.registrar(pedido.id, 'aceito');
  perform privado.avisar(pedido.empresa_id, pedido, 'aceito', eu.nome || ' aceitou a entrega',
    'Pedido nº ' || pedido.numero || ': está a caminho da loja.');
end $$;

create function privado.exigir_fixos(empresa uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.entregadores_fixos where empresa_id = empresa) then
    raise exception 'Sua loja ainda não tem entregadores fixos.';
  end if;
end $$;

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
  p_so_fixos boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  loja public.perfis;
  pedido public.pedidos;
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  if p_so_fixos then
    perform privado.exigir_fixos(p_empresa_id);
  end if;
  select * into loja from public.perfis where id = p_empresa_id;
  insert into public.pedidos (
    status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento, so_fixos
  ) values (
    case when p_chamar_agora then 'buscando' else 'recebido' end::public.status_pedido,
    loja.id, loja.nome, loja.telefone, loja.endereco || ', ' || loja.cidade || ' - ' || loja.uf, loja.cidade_chave,
    trim(p_cliente_bairro), p_taxa_centavos, p_pagamento, p_so_fixos
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao
  ) values (
    pedido.id, trim(p_cliente_nome), p_cliente_telefone,
    trim(p_cliente_endereco) || ', ' || trim(p_cliente_bairro) || ', ' || loja.cidade || ' - ' || loja.uf,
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

-- Também abre para a cidade um pedido que só os fixos estavam vendo.
drop function public.chamar_entregador(uuid);
create function public.chamar_entregador(p_id uuid, p_so_fixos boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'buscando', so_fixos = p_so_fixos, atualizado_em = now(),
    confirmado_em = coalesce(confirmado_em, now())
  where id = p_id and empresa_id in (select public.minhas_empresas())
    and (status = 'recebido' or (status = 'buscando' and so_fixos and not p_so_fixos))
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  if pedido.pagamento = 'pix' and pedido.pix_confirmado_em is null then
    raise exception 'Confirme que o Pix caiu antes de chamar o entregador.';
  end if;
  if p_so_fixos then
    perform privado.exigir_fixos(pedido.empresa_id);
  end if;
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar_entregadores(pedido);
end $$;

create or replace function public.marcar_pronto(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set pronto = true, atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and not pronto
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

create or replace function public.cancelar_pedido(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'cancelado', atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas())
    and status in ('recebido', 'buscando', 'aceito', 'na_loja')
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

create or replace function public.confirmar_pedido(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pedidos set confirmado_em = now(), atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and status = 'recebido' and confirmado_em is null;
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, 'confirmado');
end $$;

create or replace function public.confirmar_pix(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pedidos set pix_confirmado_em = now(), atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and pagamento = 'pix'
    and pix_confirmado_em is null and status = 'recebido' and confirmado_em is not null;
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, 'pix_confirmado');
end $$;

drop function public.entregadores_online();
create function public.entregadores_online(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  return (
    select jsonb_build_object(
      'fixos', count(*) filter (where f.entregador_id is not null),
      'todos', count(*) filter (where f.entregador_id is not null or e.cidade_chave = l.cidade_chave))
    from public.perfis l
    join public.perfis e on e.tipo = 'entregador' and e.online and e.situacao = 'aprovado'
    left join public.entregadores_fixos f on f.empresa_id = l.id and f.entregador_id = e.id
    where l.id = p_empresa_id
  );
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.minhas_empresas, public.criar_empresa, public.criar_convite, public.ver_convite, public.aceitar_convite,
  public.mudar_papel, public.remover_da_equipe, public.listar_fixos, public.remover_fixo, public.criar_pedido,
  public.chamar_entregador, public.entregadores_online
from public, anon, authenticated;
grant execute on function
  public.minhas_empresas, public.criar_empresa, public.criar_convite, public.aceitar_convite,
  public.mudar_papel, public.remover_da_equipe, public.listar_fixos, public.remover_fixo, public.criar_pedido,
  public.chamar_entregador, public.entregadores_online
to authenticated;
grant execute on function public.ver_convite to anon, authenticated;
