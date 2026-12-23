-- O entregador envia o PDF da CNH digital em vez de digitar o número. Quem opera o iziFood abre o
-- arquivo, confere e aprova. Trocar a CNH de quem já foi aprovado leva o cadastro de volta para a conferência.

-- Balde privado: só a própria pessoa e quem opera o iziFood abrem.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cnh', 'cnh', false, 5242880, array['application/pdf']);
create policy "entregador envia a própria CNH" on storage.objects for insert to authenticated
  with check (bucket_id = 'cnh' and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.perfis p where p.id = (select auth.uid()) and p.tipo = 'entregador'));
create policy "a CNH abre para a pessoa e para quem opera" on storage.objects for select to authenticated
  using (bucket_id = 'cnh' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.sou_admin())));
create policy "entregador apaga a própria CNH" on storage.objects for delete to authenticated
  using (bucket_id = 'cnh' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- O número já está no PDF. A regra antiga, que juntava número, categoria e validade, sai com a coluna.
alter table privado.entregador_documentos drop column cnh_numero;
update privado.entregador_documentos set cnh_categoria = null, cnh_validade = null;
alter table privado.entregador_documentos
  add column cnh_arquivo text check (length(cnh_arquivo) <= 200), -- caminho no balde "cnh"
  add check ((cnh_arquivo is null) = (cnh_categoria is null) and (cnh_arquivo is null) = (cnh_validade is null));

create or replace function privado.pendencia_entregador(quem uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when d.entregador_id is null then 'Complete seu cadastro para fazer entregas.'
    when p.veiculo not in ('moto', 'carro') then null
    when d.cnh_arquivo is null then 'Envie sua CNH digital para entregar de ' || p.veiculo::text || '.'
    when p.veiculo = 'moto' and d.cnh_categoria not like '%A%' then 'Para entregar de moto, a CNH precisa ter a categoria A.'
    when p.veiculo = 'carro' and d.cnh_categoria = 'A' then 'Para entregar de carro, a CNH precisa ter a categoria B ou maior.'
    when d.cnh_validade < privado.hoje() then 'Sua CNH venceu. Envie a nova para voltar a entregar.'
  end
  from public.perfis p left join privado.entregador_documentos d on d.entregador_id = p.id
  where p.id = quem and p.tipo = 'entregador'
$$;

drop function public.salvar_documentos(text, text, text, text, text, date, text, text, date);
create function public.salvar_documentos(
  p_contato_nome text, p_contato_telefone text, p_aceite text,
  p_cnh_arquivo text default null, p_cnh_categoria text default null, p_cnh_validade date default null,
  p_mei text default null, p_seguro text default null, p_seguro_validade date default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
  antes privado.entregador_documentos;
  agora privado.entregador_documentos;
  outra_cnh boolean;
  falta text;
begin
  if nullif(trim(p_aceite), '') is null then
    raise exception 'Leia e aceite as condições para continuar.';
  end if;
  perform 1 from public.perfis where id = eu.id for update;
  select * into antes from privado.entregador_documentos where entregador_id = eu.id;
  p_cnh_arquivo := nullif(p_cnh_arquivo, '');
  if p_cnh_arquivo <> coalesce(antes.cnh_arquivo, '') and not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'cnh' and o.name = p_cnh_arquivo and (storage.foldername(o.name))[1] = eu.id::text
  ) then
    raise exception 'O arquivo da CNH não chegou. Envie de novo.';
  end if;
  insert into privado.entregador_documentos as d (
    entregador_id, contato_nome, contato_telefone, aceite_versao, cnh_arquivo, cnh_categoria, cnh_validade,
    mei_cnpj, seguro, seguro_validade
  ) values (
    eu.id, trim(p_contato_nome), p_contato_telefone, trim(p_aceite), p_cnh_arquivo, nullif(p_cnh_categoria, ''),
    p_cnh_validade, nullif(p_mei, ''), nullif(trim(p_seguro), ''), p_seguro_validade
  )
  on conflict (entregador_id) do update set
    contato_nome = excluded.contato_nome, contato_telefone = excluded.contato_telefone,
    cnh_arquivo = excluded.cnh_arquivo, cnh_categoria = excluded.cnh_categoria, cnh_validade = excluded.cnh_validade,
    mei_cnpj = excluded.mei_cnpj, seguro = excluded.seguro, seguro_validade = excluded.seguro_validade,
    aceite_em = case when d.aceite_versao = excluded.aceite_versao then d.aceite_em else now() end,
    aceite_versao = excluded.aceite_versao, atualizado_em = now()
  returning * into agora;
  falta := privado.pendencia_entregador(eu.id);
  if falta is not null then
    raise exception '%', falta;
  end if;

  outra_cnh := agora.cnh_arquivo is not null and (agora.cnh_arquivo, agora.cnh_categoria, agora.cnh_validade)
    is distinct from (antes.cnh_arquivo, antes.cnh_categoria, antes.cnh_validade);
  if outra_cnh then
    update public.perfis set situacao = 'pendente', online = false where id = eu.id and situacao = 'aprovado';
  end if;
  if eu.situacao <> 'bloqueado' and (outra_cnh or antes.entregador_id is null and eu.situacao = 'pendente') then
    insert into public.avisos (usuario_id, tipo, titulo, corpo)
    select a.id, 'novo_cadastro',
      case when eu.situacao = 'aprovado' then 'CNH nova para conferir' else 'Novo cadastro para aprovar' end,
      eu.nome || ', ' || eu.cidade || ' - ' || eu.uf
    from privado.administradores a where a.id <> eu.id;
  end if;
end $$;

-- Ninguém fica online sem ter enviado a CNH.
update public.perfis set online = false
where tipo = 'entregador' and online and privado.pendencia_entregador(id) is not null;

revoke execute on function public.salvar_documentos from public, anon, authenticated;
grant execute on function public.salvar_documentos to authenticated;
