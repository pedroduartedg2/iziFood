-- Foto melhorada com IA: a loja manda a foto do produto, a função melhorar-foto devolve outra e a loja escolhe com qual fica.
-- Em privado.configuracao: modelo_foto (sem ele, desligada) e limite_fotos (por loja em 30 dias; sem ele, 40).

-- Cada foto custa dinheiro: fica anotada, com freio por loja e no total. A imagem não fica guardada aqui.
create table privado.fotos_melhoradas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas (id) on delete cascade,
  criado_em timestamptz not null default now(),
  /** null: não terminou. false: a IA não devolveu foto, e não desconta da loja. */
  pronta boolean,
  entrada integer,
  saida integer
);
alter table privado.fotos_melhoradas enable row level security;
create index fotos_melhoradas_loja on privado.fotos_melhoradas (loja_id, criado_em);
create index fotos_melhoradas_dia on privado.fotos_melhoradas (criado_em);

create function public.reservar_melhoria(p_empresa_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  modelo text := (select valor from privado.configuracao where chave = 'modelo_foto');
  limite integer := coalesce((select valor::int from privado.configuracao where chave = 'limite_fotos'), 40);
  usadas integer;
  nova uuid;
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if modelo is null or not exists (select 1 from public.lojas where id = p_empresa_id) then
    raise exception 'A melhoria de fotos está desligada agora.';
  end if;
  -- Uma por vez, para dois toques juntos não passarem do limite.
  perform pg_advisory_xact_lock(hashtext('fotos_melhoradas'));
  select count(*) into usadas from privado.fotos_melhoradas
    where loja_id = p_empresa_id and criado_em > now() - interval '30 days' and pronta is distinct from false;
  if usadas >= limite then
    raise exception 'Você já melhorou % fotos nos últimos 30 dias. Sua foto continua valendo do jeito que está.', limite;
  end if;
  -- Aqui contam também as que falharam: insistir sem parar tem custo.
  if (select count(*) from privado.fotos_melhoradas where loja_id = p_empresa_id and criado_em > now() - interval '1 hour') >= 20 then
    raise exception 'Foram muitas fotos seguidas. Tente de novo daqui a uma hora.';
  end if;
  if (select count(*) from privado.fotos_melhoradas where criado_em > now() - interval '1 day') >= 300 then
    raise exception 'Muita gente melhorando fotos hoje. Tente de novo amanhã.';
  end if;
  insert into privado.fotos_melhoradas (loja_id) values (p_empresa_id) returning id into nova;
  return jsonb_build_object('id', nova, 'modelo', modelo, 'restam', limite - usadas - 1);
end $$;

create function public.terminar_melhoria(p_id uuid, p_pronta boolean, p_entrada integer, p_saida integer) returns void
language sql security definer set search_path = '' as $$
  update privado.fotos_melhoradas set pronta = p_pronta, entrada = p_entrada, saida = p_saida where id = p_id
$$;

revoke execute on function public.reservar_melhoria, public.terminar_melhoria from public, anon, authenticated;
grant execute on function public.reservar_melhoria to authenticated;
grant execute on function public.terminar_melhoria to service_role;
