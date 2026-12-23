-- Nome e foto de quem está logado. O nome continua valendo na equipe das lojas e no perfil de entregador.

create table public.contas (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text check (length(trim(nome)) between 2 and 80),
  foto text check (foto like id::text || '/%') -- caminho no bucket "pessoas"
);
alter table public.contas enable row level security;
revoke all on public.contas from anon, authenticated;
grant select on public.contas to authenticated;
-- Escrita só por salvar_conta, que leva o nome para os outros lugares.
create policy "vê a própria conta e a de quem trabalha com você" on public.contas for select to authenticated
  using (id = (select auth.uid())
    or id in (select e.usuario_id from public.equipe e where e.empresa_id in (select public.minhas_empresas()))
    or id in (select f.entregador_id from public.entregadores_fixos f where f.empresa_id in (select public.minhas_empresas())));

-- null: a pessoa ainda não disse o nome. "Dono" é só o texto que a loja nova recebe.
create function privado.nome_da_conta(quem uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nome from public.perfis where id = quem and tipo = 'entregador'),
    (select nome from public.contas where id = quem),
    (select nome from public.equipe where usuario_id = quem and nome <> 'Dono' order by criado_em limit 1)
  )
$$;

create function public.minha_conta() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', u.id, 'email', u.email, 'nome', privado.nome_da_conta(u.id),
    'foto', (select foto from public.contas where id = u.id))
  from auth.users u where u.id = auth.uid()
$$;

create function public.salvar_conta(p_nome text, p_foto text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := auth.uid();
  novo text := nullif(trim(p_nome), '');
begin
  if eu is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  insert into public.contas as c (id, nome, foto) values (eu, novo, p_foto)
  on conflict (id) do update set nome = coalesce(excluded.nome, c.nome), foto = excluded.foto;
  if novo is null then
    return; -- só trocou a foto
  end if;
  -- O aviso acompanha o nome, para sair junto quando a pessoa excluir a conta.
  update public.avisos a set corpo = novo || substr(a.corpo, length(e.nome) + 1)
  from public.equipe e
  where e.usuario_id = eu and a.empresa_id = e.empresa_id and a.tipo = 'equipe'
    and starts_with(a.corpo, e.nome || ' entrou como ');
  update public.avisos a set corpo = novo || ' aceitou seu convite.'
  from public.entregadores_fixos f, public.perfis p
  where f.entregador_id = eu and p.id = eu and a.empresa_id = f.empresa_id and a.tipo = 'equipe'
    and a.corpo = p.nome || ' aceitou seu convite.';
  update public.equipe set nome = novo where usuario_id = eu and nome <> novo;
  update public.perfis set nome = novo where id = eu and tipo = 'entregador' and nome <> novo;
end $$;

create or replace function public.criar_empresa(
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
  values (nova.id, auth.uid(), 'dono', coalesce(privado.nome_da_conta(auth.uid()), 'Dono'));
  return nova;
end $$;

-- ----------------------------------------------------------------------- fotos

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pessoas', 'pessoas', true, 524288, array['image/jpeg']);

create policy "pessoa envia a própria foto" on storage.objects for insert to authenticated
  with check (bucket_id = 'pessoas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "pessoa vê a própria foto" on storage.objects for select to authenticated
  using (bucket_id = 'pessoas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "pessoa apaga a própria foto" on storage.objects for delete to authenticated
  using (bucket_id = 'pessoas' and (storage.foldername(name))[1] = (select auth.uid())::text);

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.minha_conta, public.salvar_conta from public, anon, authenticated;
grant execute on function public.minha_conta, public.salvar_conta to authenticated;
