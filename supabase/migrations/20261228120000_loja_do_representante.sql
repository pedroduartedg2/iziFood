-- Quem trouxe cada loja. O representante tem um código, que vai nos links dele e que o dono também pode digitar no cadastro.

/** BIA482: dá para ditar. */
create function privado.codigo_do_representante() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  nome text := coalesce(nullif(upper(left(regexp_replace(privado.simples(split_part(trim(new.nome), ' ', 1)), '[^a-z]', '', 'g'), 8)), ''), 'IZI');
begin
  while new.codigo is null or exists (select 1 from privado.representantes where codigo = new.codigo and email <> new.email) loop
    new.codigo := nome || lpad(floor(random() * 1000)::int::text, 3, '0');
  end loop;
  return new;
end $$;

alter table privado.representantes add column codigo text unique check (codigo ~ '^[A-Z]{1,8}[0-9]{3}$');
create trigger codigo_do_representante before insert or update on privado.representantes
  for each row execute function privado.codigo_do_representante();
update privado.representantes set nome = nome;
alter table privado.representantes alter column codigo set not null;

-- Fica mesmo se o representante sair: quem opera ainda precisa saber de quem foi a venda.
create table privado.indicacoes (
  loja_id uuid primary key references public.perfis (id) on delete cascade,
  email text, -- null: a pessoa excluiu a conta
  nome text not null,
  no_cadastro boolean not null, -- false: marcado depois, na administração
  criado_em timestamptz not null default now()
);
create index on privado.indicacoes (email);
alter table privado.indicacoes enable row level security;
revoke all on privado.indicacoes from public, anon, authenticated;

create function privado.achar_representante(p_codigo text) returns privado.representantes
language sql stable security definer set search_path = '' as $$
  select r from privado.representantes r where r.codigo = upper(regexp_replace(p_codigo, '[^A-Za-z0-9]', '', 'g'))
$$;

/** O primeiro nome, para o dono conferir. null: o código não existe. */
create function public.quem_indica(p_codigo text) returns text
language sql stable security definer set search_path = '' as $$
  select split_part(trim((privado.achar_representante(p_codigo)).nome), ' ', 1)
$$;

drop function public.criar_empresa(text, text, text, text, text);
create function public.criar_empresa(
  p_nome text, p_telefone text, p_endereco text, p_cidade text, p_uf text, p_indicacao text default null
) returns public.perfis
language plpgsql security definer set search_path = '' as $$
declare
  nova public.perfis;
  quem privado.representantes;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  if (select count(*) from public.minhas_empresas('dono')) >= 50 then
    raise exception 'Você chegou ao limite de unidades. Fale com o iziFood.';
  end if;
  if trim(p_indicacao) <> '' then
    quem := privado.achar_representante(p_indicacao);
    if quem.email is null then
      raise exception 'Não achamos esse código de representante. Confira ou deixe em branco.';
    end if;
  end if;
  insert into public.perfis (id, tipo, nome, telefone, endereco, cidade, uf)
  values (gen_random_uuid(), 'empresa', trim(p_nome), p_telefone, trim(p_endereco), trim(p_cidade), p_uf)
  returning * into nova;
  insert into public.equipe (empresa_id, usuario_id, papel, nome)
  values (nova.id, auth.uid(), 'dono', coalesce(privado.nome_da_conta(auth.uid()), 'Dono'));
  if quem.email is not null then
    insert into privado.indicacoes (loja_id, email, nome, no_cadastro) values (nova.id, quem.email, quem.nome, true);
  end if;
  return nova;
end $$;

/** p_email null: a loja veio sozinha. */
create function public.admin_marcar_representante(p_loja uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  quem privado.representantes;
begin
  perform privado.exigir_admin();
  if p_email is null then
    delete from privado.indicacoes where loja_id = p_loja;
    return;
  end if;
  select * into quem from privado.representantes where email = p_email;
  if quem.email is null or not exists (select 1 from public.perfis where id = p_loja and tipo = 'empresa') then
    raise exception 'Escolha um representante da lista.';
  end if;
  insert into privado.indicacoes as i (loja_id, email, nome, no_cadastro) values (p_loja, quem.email, quem.nome, false)
  on conflict (loja_id) do update set email = excluded.email, nome = excluded.nome, no_cadastro = false, criado_em = now()
  where i.email is distinct from excluded.email;
end $$;

-- O representante vê em que pé estão as lojas dele. Telefone, dono e vendas ficam de fora.
create function privado.lojas_do_representante(p_email text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('nome', p.nome, 'cidade', p.cidade, 'uf', p.uf, 'criado_em', p.criado_em,
    'fase', case
      when p.situacao = 'pendente' then 'analise'
      when p.situacao = 'bloqueado' then 'bloqueada'
      when not exists (select 1 from public.produtos i where i.loja_id = p.id) then 'cardapio'
      when not exists (select 1 from public.pedidos o where o.empresa_id = p.id and o.origem = 'catalogo' and o.status = 'entregue') then 'pronta'
      else 'vendendo' end) order by p.criado_em desc), '[]')
  from privado.indicacoes i join public.perfis p on p.id = i.loja_id
  where i.email = p_email and p.situacao <> 'encerrado'
$$;

create or replace function public.area_do_representante() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('nome', privado.nome_do_representante(), 'codigo', eu.codigo, 'lojas', privado.lojas_do_representante(eu.email), 'cidades', (
    select coalesce(jsonb_agg(distinct c), '[]')
    from privado.representantes r cross join jsonb_array_elements(r.cidades) c
    where eu.email is null or r.email = eu.email
  ), 'materiais', (
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'titulo', m.titulo, 'arquivo', m.arquivo) order by m.criado_em), '[]')
    from privado.materiais m))
  from (select 1) x left join privado.representantes eu
    on privado.nome_do_representante() is not null and eu.email = (select lower(u.email) from auth.users u where u.id = auth.uid())
  where public.ve_material()
$$;

create or replace function public.admin_representantes() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('email', r.email, 'nome', r.nome, 'cidades', r.cidades, 'codigo', r.codigo,
    'tem_conta', exists (select 1 from auth.users u where lower(u.email) = r.email and u.email_confirmed_at is not null)) order by r.nome), '[]')
    from privado.representantes r);
end $$;

create or replace function privado.esquecer_representante() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from privado.representantes where email = lower(old.email);
  update privado.indicacoes set email = null where email = lower(old.email);
  return old;
end $$;

drop function public.admin_perfis();
create function public.admin_perfis() returns table (
  id uuid, tipo public.tipo_perfil, situacao text, nome text, telefone text, cidade text, uf text,
  endereco text, veiculo text, placa text, criado_em timestamptz, loja_slug text, vinculos text[],
  mensalidade_centavos integer, comissao_bps integer, preco_proprio boolean, pendencia text,
  nota numeric, avaliacoes integer, demonstracao boolean, representante jsonb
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
      privado.pendencia_entregador(p.id), n.media, n.total, coalesce(l.demonstracao, false),
      (select jsonb_build_object('email', i.email, 'nome', coalesce(r.nome, i.nome), 'no_cadastro', i.no_cadastro)
        from privado.indicacoes i left join privado.representantes r on r.email = i.email where i.loja_id = p.id)
    from public.perfis p
    left join public.lojas l on l.id = p.id
    cross join lateral privado.preco(p.id, now()) v
    cross join lateral (
      select * from privado.nota_da_loja(p.id) where p.tipo = 'empresa'
      union all select * from privado.nota_do_entregador(p.id) where p.tipo = 'entregador'
    ) n
    where p.situacao <> 'encerrado'
    order by p.criado_em desc
    limit 500;
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.quem_indica, public.criar_empresa, public.admin_marcar_representante, public.admin_perfis from public, anon, authenticated;
grant execute on function public.quem_indica, public.criar_empresa, public.admin_marcar_representante, public.admin_perfis to authenticated;
