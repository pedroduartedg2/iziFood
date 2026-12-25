-- As cidades que cada representante atende, para as lojas de demonstração abrirem na que ele escolher.
alter table privado.representantes add column cidades jsonb not null default '[]' check (jsonb_typeof(cidades) = 'array');

-- Quem opera o iziFood e não é representante vê as cidades de todos.
create or replace function public.area_do_representante() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('nome', privado.nome_do_representante(), 'cidades', (
    select coalesce(jsonb_agg(distinct c), '[]')
    from privado.representantes r cross join jsonb_array_elements(r.cidades) c
    where privado.nome_do_representante() is null
      or r.email = (select lower(u.email) from auth.users u where u.id = auth.uid())
  ), 'materiais', (
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'titulo', m.titulo, 'arquivo', m.arquivo) order by m.criado_em), '[]')
    from privado.materiais m))
  where public.ve_material()
$$;

create or replace function public.admin_representantes() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('email', r.email, 'nome', r.nome, 'cidades', r.cidades,
    'tem_conta', exists (select 1 from auth.users u where lower(u.email) = r.email and u.email_confirmed_at is not null)) order by r.nome), '[]')
    from privado.representantes r);
end $$;

-- Também corrige quem já está liberado. Sem p_cidades, elas ficam como estão.
drop function public.admin_liberar_representante(text, text);
create function public.admin_liberar_representante(p_email text, p_nome text, p_cidades jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  novas jsonb;
begin
  perform privado.exigir_admin();
  if p_cidades is not null then
    if jsonb_typeof(p_cidades) <> 'array' or jsonb_array_length(p_cidades) not between 1 and 50 then
      raise exception 'Escolha de 1 a 50 cidades.' using errcode = '22023';
    end if;
    select jsonb_agg(distinct jsonb_build_object('cidade', trim(c ->> 'cidade'), 'uf', c ->> 'uf')) into novas from jsonb_array_elements(p_cidades) c;
    if exists (select 1 from jsonb_array_elements(novas) c
      where coalesce(length(c ->> 'cidade'), 0) not between 2 and 80 or coalesce(c ->> 'uf', '') !~ '^[A-Z]{2}$') then
      raise exception 'Confira as cidades.' using errcode = '22023';
    end if;
  end if;
  insert into privado.representantes as r (email, nome, cidades) values (lower(trim(p_email)), trim(p_nome), coalesce(novas, '[]'))
  on conflict (email) do update set nome = excluded.nome, cidades = coalesce(novas, r.cidades);
end $$;
revoke execute on function public.admin_liberar_representante(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_liberar_representante(text, text, jsonb) to authenticated;
