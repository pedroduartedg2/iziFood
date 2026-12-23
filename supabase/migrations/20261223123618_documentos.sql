-- Entregador: habilitação, contato de emergência e aceite de que trabalha por conta própria.
-- MEI e seguro são opcionais. Só a própria pessoa e quem opera o iziFood veem estes dados.

create table privado.entregador_documentos (
  entregador_id uuid primary key references public.perfis (id) on delete cascade,
  cnh_numero text check (cnh_numero ~ '^[0-9]{11}$'),
  cnh_categoria text check (cnh_categoria in ('A', 'B', 'AB', 'C', 'AC', 'D', 'AD', 'E', 'AE')),
  cnh_validade date,
  mei_cnpj text check (mei_cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  seguro text check (length(seguro) between 2 and 80),
  seguro_validade date,
  contato_nome text not null check (length(contato_nome) between 2 and 80),
  contato_telefone text not null check (contato_telefone ~ '^[0-9]{10,11}$'),
  aceite_versao text not null check (length(aceite_versao) between 1 and 20),
  aceite_em timestamptz not null default now(), -- quando aceitou esta versão
  atualizado_em timestamptz not null default now(),
  check ((cnh_numero is null) = (cnh_categoria is null) and (cnh_numero is null) = (cnh_validade is null))
);

-- O que ainda impede a pessoa de fazer entregas. null: nada.
create function privado.pendencia_entregador(quem uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when d.entregador_id is null then 'Complete seu cadastro para fazer entregas.'
    when p.veiculo not in ('moto', 'carro') then null
    when d.cnh_numero is null then 'Informe sua CNH para entregar de ' || p.veiculo::text || '.'
    when p.veiculo = 'moto' and d.cnh_categoria not like '%A%' then 'Para entregar de moto, a CNH precisa ter a categoria A.'
    when p.veiculo = 'carro' and d.cnh_categoria = 'A' then 'Para entregar de carro, a CNH precisa ter a categoria B ou maior.'
    when d.cnh_validade < privado.hoje() then 'Sua CNH venceu. Atualize a validade para voltar a entregar.'
  end
  from public.perfis p left join privado.entregador_documentos d on d.entregador_id = p.id
  where p.id = quem and p.tipo = 'entregador'
$$;

-- Ninguém fica online com pendência. Quem troca de veículo e perde a condição sai do ar.
create function privado.conferir_online() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  falta text;
begin
  falta := privado.pendencia_entregador(new.id);
  if falta is not null then
    raise exception '%', falta;
  end if;
  return new;
end $$;
create trigger entregador_em_dia before update of online on public.perfis
  for each row when (new.tipo = 'entregador' and new.online and not old.online)
  execute function privado.conferir_online();

create function privado.conferir_veiculo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if privado.pendencia_entregador(new.id) is not null then
    update public.perfis set online = false where id = new.id;
  end if;
  return null;
end $$;
create trigger entregador_trocou_veiculo after update of veiculo on public.perfis
  for each row when (new.tipo = 'entregador' and new.online and new.veiculo is distinct from old.veiculo)
  execute function privado.conferir_veiculo();

create or replace function privado.exigir_aprovacao() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  quem uuid := case when tg_op = 'INSERT' then new.empresa_id else new.entregador_id end;
  falta text;
begin
  if (select situacao from public.perfis where id = quem) is distinct from 'aprovado' then
    raise exception 'O cadastro ainda não foi aprovado.';
  end if;
  if tg_op = 'UPDATE' then
    falta := privado.pendencia_entregador(quem);
    if falta is not null then
      raise exception '%', falta;
    end if;
  end if;
  return new;
end $$;

-- Entregador só vai para a fila de aprovação depois de mandar os documentos.
drop trigger perfil_novo on public.perfis;
create trigger perfil_novo after insert on public.perfis
  for each row when (new.tipo = 'empresa') execute function privado.avisar_cadastro();

create function public.meus_documentos() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pendencia', privado.pendencia_entregador(auth.uid()),
    'documentos', (select to_jsonb(d) - 'entregador_id' from privado.entregador_documentos d where d.entregador_id = auth.uid())
  )
$$;

create function public.salvar_documentos(
  p_contato_nome text, p_contato_telefone text, p_aceite text,
  p_cnh_numero text default null, p_cnh_categoria text default null, p_cnh_validade date default null,
  p_mei text default null, p_seguro text default null, p_seguro_validade date default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
  novo boolean;
  falta text;
begin
  if nullif(trim(p_aceite), '') is null then
    raise exception 'Leia e aceite as condições para continuar.';
  end if;
  insert into privado.entregador_documentos as d (
    entregador_id, contato_nome, contato_telefone, aceite_versao, cnh_numero, cnh_categoria, cnh_validade,
    mei_cnpj, seguro, seguro_validade
  ) values (
    eu.id, trim(p_contato_nome), p_contato_telefone, trim(p_aceite), nullif(p_cnh_numero, ''), nullif(p_cnh_categoria, ''),
    p_cnh_validade, nullif(p_mei, ''), nullif(trim(p_seguro), ''), p_seguro_validade
  )
  on conflict (entregador_id) do update set
    contato_nome = excluded.contato_nome, contato_telefone = excluded.contato_telefone,
    cnh_numero = excluded.cnh_numero, cnh_categoria = excluded.cnh_categoria, cnh_validade = excluded.cnh_validade,
    mei_cnpj = excluded.mei_cnpj, seguro = excluded.seguro, seguro_validade = excluded.seguro_validade,
    aceite_em = case when d.aceite_versao = excluded.aceite_versao then d.aceite_em else now() end,
    aceite_versao = excluded.aceite_versao, atualizado_em = now()
  returning xmax = 0 into novo;
  falta := privado.pendencia_entregador(eu.id);
  if falta is not null then
    raise exception '%', falta;
  end if;
  if novo and eu.situacao = 'pendente' then
    insert into public.avisos (usuario_id, tipo, titulo, corpo)
    select a.id, 'novo_cadastro', 'Novo cadastro para aprovar', eu.nome || ', ' || eu.cidade || ' - ' || eu.uf
    from privado.administradores a where a.id <> eu.id;
  end if;
end $$;

-- --------------------------------------------------------------------- admin

create or replace function public.admin_decidir(p_id uuid, p_situacao text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  alvo public.perfis;
  titulo text := case p_situacao when 'aprovado' then 'Cadastro aprovado' else 'Cadastro atualizado' end;
  corpo text := case p_situacao
    when 'aprovado' then 'Tudo certo, você já pode começar.'
    when 'bloqueado' then 'Seu cadastro foi suspenso.'
    else 'Seu cadastro voltou para análise.'
  end;
begin
  perform privado.exigir_admin();
  if p_situacao = 'aprovado' and privado.pendencia_entregador(p_id) is not null then
    raise exception 'Este entregador ainda não completou o cadastro.';
  end if;
  update public.perfis set situacao = p_situacao, online = online and p_situacao = 'aprovado'
  where id = p_id and situacao <> p_situacao
  returning * into alvo;
  if alvo.id is null then
    raise exception 'Este cadastro já foi atualizado.';
  end if;
  if alvo.tipo = 'entregador' then
    insert into public.avisos (usuario_id, tipo, titulo, corpo) values (p_id, 'cadastro', titulo, corpo);
    return;
  end if;
  if p_situacao = 'aprovado' then
    -- O período grátis conta da primeira aprovação.
    insert into privado.contratos (empresa_id, cobrar_desde)
    select p_id, privado.hoje() + dias_gratis from privado.cobranca on conflict do nothing;
  end if;
  perform privado.avisar_equipe(p_id, 'cadastro', titulo, corpo);
end $$;

drop function public.admin_perfis();
create function public.admin_perfis() returns table (
  id uuid, tipo public.tipo_perfil, situacao text, nome text, telefone text, cidade text, uf text,
  endereco text, veiculo text, placa text, criado_em timestamptz, loja_slug text, vinculos text[],
  mensalidade_centavos integer, comissao_bps integer, preco_proprio boolean, pendencia text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return query
    select p.id, p.tipo, p.situacao, p.nome, p.telefone, p.cidade, p.uf, p.endereco, p.veiculo, p.placa,
      p.criado_em, l.slug,
      -- Outras unidades do mesmo dono, ou lojas em que o entregador é fixo.
      case p.tipo when 'empresa' then array(
        select distinct o.nome from public.equipe e
        join public.equipe e2 on e2.usuario_id = e.usuario_id and e2.papel = 'dono' and e2.empresa_id <> p.id
        join public.perfis o on o.id = e2.empresa_id
        where e.empresa_id = p.id and e.papel = 'dono'
      ) else array(
        select o.nome from public.entregadores_fixos f join public.perfis o on o.id = f.empresa_id
        where f.entregador_id = p.id order by o.nome
      ) end,
      v.mensalidade, v.comissao,
      coalesce((select x.mensalidade_centavos is not null or x.comissao_bps is not null
        from privado.precos x where x.empresa_id = p.id order by x.id desc limit 1), false),
      privado.pendencia_entregador(p.id)
    from public.perfis p
    left join public.lojas l on l.id = p.id
    cross join lateral privado.preco(p.id, now()) v
    where p.situacao <> 'encerrado'
    order by p.criado_em desc
    limit 500;
end $$;

-- Separado de admin_perfis, para os documentos só saírem do banco quando alguém abre o cadastro.
create function public.admin_documentos(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return jsonb_build_object(
    'pendencia', privado.pendencia_entregador(p_id),
    'documentos', (select to_jsonb(d) - 'entregador_id' from privado.entregador_documentos d where d.entregador_id = p_id)
  );
end $$;

-- Quem já entregava completa o cadastro na próxima vez que abrir o app.
update public.perfis set online = false where tipo = 'entregador' and online;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.meus_documentos, public.salvar_documentos, public.admin_documentos, public.admin_perfis
from public, anon, authenticated;
grant execute on function public.meus_documentos, public.salvar_documentos, public.admin_documentos, public.admin_perfis to authenticated;
