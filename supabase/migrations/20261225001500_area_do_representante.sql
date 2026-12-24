-- Área do representante de vendas, em /representante. Quem opera o iziFood libera o e-mail, e a pessoa entra
-- com a conta comum. Os PDFs ficam num balde privado: só abrem para quem está liberado.

alter table public.lojas drop constraint lojas_slug_livre;
alter table public.lojas add constraint lojas_slug_livre check (slug not in (
  'admin', 'ajuda', 'api', 'app', 'apresentar', 'assets', 'buscar', 'conta', 'contato', 'convite', 'entrar', 'inicio',
  'instalar', 'izifood', 'loja', 'lojas', 'painel', 'pedido', 'pedidos', 'perfil', 'privacidade', 'representante', 'sobre', 'termos'
));

create table privado.representantes (
  email text primary key check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200),
  nome text not null check (length(trim(nome)) between 2 and 80),
  criado_em timestamptz not null default now()
);
create table privado.materiais (
  id uuid primary key default gen_random_uuid(),
  titulo text not null unique check (length(trim(titulo)) between 2 and 80),
  arquivo text not null check (length(arquivo) <= 200), -- caminho no balde "material"
  criado_em timestamptz not null default clock_timestamp()
);

alter table privado.representantes enable row level security;
alter table privado.materiais enable row level security;

-- O e-mail precisa estar confirmado: sem isso, alguém criaria a conta com o e-mail do representante.
create function privado.nome_do_representante() returns text
language sql stable security definer set search_path = '' as $$
  select r.nome from auth.users u join privado.representantes r on r.email = lower(u.email)
  where u.id = auth.uid() and u.email_confirmed_at is not null
$$;
create function public.ve_material() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.sou_admin() or privado.nome_do_representante() is not null
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('material', 'material', false, 20971520, array['application/pdf']);
create policy "o material abre para o representante" on storage.objects for select to authenticated
  using (bucket_id = 'material' and (select public.ve_material()));
create policy "quem opera envia o material" on storage.objects for insert to authenticated
  with check (bucket_id = 'material' and (select public.sou_admin()));
create policy "quem opera apaga o material" on storage.objects for delete to authenticated
  using (bucket_id = 'material' and (select public.sou_admin()));

-- Vazio para quem não está liberado.
create function public.area_do_representante() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('nome', privado.nome_do_representante(), 'materiais', (
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'titulo', m.titulo, 'arquivo', m.arquivo) order by m.criado_em), '[]')
    from privado.materiais m))
  where public.ve_material()
$$;

create function public.admin_representantes() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('email', r.email, 'nome', r.nome,
    'tem_conta', exists (select 1 from auth.users u where lower(u.email) = r.email and u.email_confirmed_at is not null)) order by r.nome), '[]')
    from privado.representantes r);
end $$;

create function public.admin_liberar_representante(p_email text, p_nome text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  insert into privado.representantes (email, nome) values (lower(trim(p_email)), trim(p_nome))
  on conflict (email) do update set nome = excluded.nome;
end $$;

create function public.admin_tirar_representante(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  delete from privado.representantes where email = p_email;
end $$;

-- Mesmo título troca o arquivo e devolve o antigo, para o app apagar.
create function public.admin_guardar_material(p_titulo text, p_arquivo text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  antigo text;
begin
  perform privado.exigir_admin();
  select arquivo into antigo from privado.materiais where titulo = trim(p_titulo) for update;
  insert into privado.materiais (titulo, arquivo) values (trim(p_titulo), p_arquivo)
  on conflict (titulo) do update set arquivo = excluded.arquivo;
  return antigo;
end $$;

create function public.admin_apagar_material(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  antigo text;
begin
  perform privado.exigir_admin();
  delete from privado.materiais where id = p_id returning arquivo into antigo;
  return antigo;
end $$;

-- Quem exclui a conta sai da lista.
create function privado.esquecer_representante() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from privado.representantes where email = lower(old.email);
  return old;
end $$;
create trigger esquecer_representante after delete on auth.users
  for each row execute function privado.esquecer_representante();

revoke execute on function privado.nome_do_representante, privado.esquecer_representante from public, anon, authenticated;
revoke execute on function public.ve_material, public.area_do_representante, public.admin_representantes, public.admin_liberar_representante,
  public.admin_tirar_representante, public.admin_guardar_material, public.admin_apagar_material from public, anon, authenticated;
grant execute on function public.ve_material, public.area_do_representante, public.admin_representantes, public.admin_liberar_representante,
  public.admin_tirar_representante, public.admin_guardar_material, public.admin_apagar_material to authenticated;
