-- Achados do teste de carga: com muitos pedidos guardados, a lista de lojas somava todas as notas a cada visita.

-- ---------------------------------------------------------------- notas já somadas
/** Quantas notas 1, 2, 3, 4 e 5 cada loja e cada entregador tem. */
create table privado.placares (
  perfil_id uuid primary key references public.perfis (id) on delete cascade,
  notas integer[] not null default '{0,0,0,0,0}'
);
alter table privado.placares enable row level security;

create function privado.somar_nota(quem uuid, nota integer, quanto integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if quem is null or nota is null then
    return;
  end if;
  if quanto > 0 then
    insert into privado.placares (perfil_id) values (quem) on conflict do nothing;
  end if;
  update privado.placares set notas[nota] = notas[nota] + quanto where perfil_id = quem;
end $$;

create function privado.contar_notas() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  select * into pedido from public.pedidos where id = coalesce(new.pedido_id, old.pedido_id);
  if tg_op <> 'INSERT' then
    perform privado.somar_nota(pedido.empresa_id, old.nota, -1);
    perform privado.somar_nota(pedido.entregador_id, old.nota_entrega, -1);
  end if;
  if tg_op <> 'DELETE' then
    perform privado.somar_nota(pedido.empresa_id, new.nota, 1);
    perform privado.somar_nota(pedido.entregador_id, new.nota_entrega, 1);
  end if;
  return null;
end $$;
create trigger cliente_deu_nota after update of nota, nota_entrega on public.pedidos_cliente
for each row when ((old.nota, old.nota_entrega) is distinct from (new.nota, new.nota_entrega)) execute function privado.contar_notas();
create trigger cliente_chegou_com_nota after insert on public.pedidos_cliente
for each row when (new.nota is not null or new.nota_entrega is not null) execute function privado.contar_notas();
create trigger cliente_saiu_com_nota after delete on public.pedidos_cliente
for each row when (old.nota is not null or old.nota_entrega is not null) execute function privado.contar_notas();

insert into privado.placares (perfil_id, notas)
select quem, array[count(*) filter (where nota = 1), count(*) filter (where nota = 2), count(*) filter (where nota = 3),
  count(*) filter (where nota = 4), count(*) filter (where nota = 5)]
from (
  select p.empresa_id as quem, c.nota from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id where c.nota is not null
  union all
  select p.entregador_id, c.nota_entrega from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
  where c.nota_entrega is not null and p.entregador_id is not null
) x group by quem;

create function privado.nota_media(quem uuid) returns table (media numeric, total integer)
language sql stable security definer set search_path = '' as $$
  select round((n[1] + 2 * n[2] + 3 * n[3] + 4 * n[4] + 5 * n[5])::numeric / nullif(n[1] + n[2] + n[3] + n[4] + n[5], 0), 1),
    coalesce(n[1] + n[2] + n[3] + n[4] + n[5], 0)
  from (select (select notas from privado.placares where perfil_id = quem) as n) x
$$;
create or replace function privado.nota_da_loja(p_loja uuid) returns table (media numeric, total integer)
language sql stable security definer set search_path = '' as $$ select * from privado.nota_media(p_loja) $$;
create or replace function privado.nota_do_entregador(p_quem uuid) returns table (media numeric, total integer)
language sql stable security definer set search_path = '' as $$ select * from privado.nota_media(p_quem) $$;
create or replace function privado.notas_da_loja(p_loja uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_array(notas[5], notas[4], notas[3], notas[2], notas[1]) from privado.placares
  where perfil_id = p_loja and notas[1] + notas[2] + notas[3] + notas[4] + notas[5] >= 5
$$;
revoke execute on function privado.somar_nota, privado.contar_notas, privado.nota_media from public, anon, authenticated;

create or replace function public.listar_lojas() returns table (
  slug text, nome text, descricao text, categoria text, cidade text, uf text, cidade_chave text,
  taxa_centavos integer, taxa_varia boolean, aberta boolean, abre text, foto text, avaliacao jsonb, cidades jsonb
)
language sql stable security definer set search_path = '' as $$
  select l.slug, p.nome, l.descricao, l.categoria, p.cidade, p.uf, p.cidade_chave,
    coalesce((select min((b ->> 'preco_centavos')::int) from jsonb_array_elements(l.bairros) b), l.taxa_centavos),
    (select count(distinct b ->> 'preco_centavos') > 1 from jsonb_array_elements(l.bairros) b),
    a.aberta, privado.proxima_abertura(l, p),
    coalesce(l.logo, (select x.foto from public.produtos x
      where x.loja_id = l.id and x.disponivel and x.foto is not null order by x.criado_em limit 1)),
    -- Lê o placar aqui mesmo, sem chamar nota_da_loja uma vez por loja.
    privado.nota_publica(round((n.notas[1] + 2 * n.notas[2] + 3 * n.notas[3] + 4 * n.notas[4] + 5 * n.notas[5])::numeric / nullif(t.total, 0), 1), t.total),
    l.cidades
  from public.lojas l
  join public.perfis p on p.id = l.id
  left join privado.placares n on n.perfil_id = l.id
  cross join lateral (select n.notas[1] + n.notas[2] + n.notas[3] + n.notas[4] + n.notas[5] as total) t
  cross join lateral (select privado.aberta_agora(l, p) as aberta) a
  where p.situacao = 'aprovado' and not l.demonstracao
    and exists (select 1 from public.produtos x where x.loja_id = l.id and x.disponivel)
  order by a.aberta desc, p.nome
$$;
-- O cardápio sai na ordem em que foi criado.
create index produtos_da_loja on public.produtos (loja_id, criado_em);
drop index public.produtos_loja;

-- ---------------------------------------------------------------- pedidos esperando resposta
create index pedidos_esperando on public.pedidos (empresa_id) where status = 'recebido' and confirmado_em is null;

-- ---------------------------------------------------------------- busca
-- O mesmo que privado.simples faz, escrito aqui porque quem grava o produto não pode chamar a área privada.
alter table public.produtos add column busca text generated always as (
  trim(regexp_replace(translate(lower(nome || ' ' || categoria || ' ' || coalesce(descricao, '')),
    'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z0-9]+', ' ', 'g'))
) stored;

-- A busca sai do nome, da seção e da descrição, e aqui ela ainda não foi calculada. Sem isto, o atendente não marca produto em falta.
create or replace function privado.limitar_atendente()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  livre text[] := case tg_table_name when 'lojas' then array['aberta', 'demonstracao'] else array['disponivel', 'busca'] end;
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

create or replace function public.buscar_produtos(p_busca text, p_cidade text default null)
returns table (id uuid, nome text, descricao text, preco_centavos integer, varia boolean, foto text, loja text, loja_slug text,
  loja_cidade text, aberta boolean, abre text)
language sql stable security definer set search_path = '' as $$
  with palavras as (
    -- "pizzas" também acha "pizza"
    select case when length(x) > 3 then rtrim(x, 's') else x end as palavra
    from unnest(string_to_array(privado.simples(left(p_busca, 60)), ' ')) x where x <> ''
  ), achados as (
    select x.id, x.loja_id, x.nome, x.descricao, x.preco_centavos, jsonb_array_length(x.tamanhos) > 1 as varia, x.foto,
      exists (select 1 from palavras where position(palavra in privado.simples(x.nome)) = 0) as so_na_descricao
    from public.produtos x
    where x.disponivel and length(privado.simples(p_busca)) >= 2
      and not exists (select 1 from palavras where position(palavra in x.busca) = 0)
      and x.loja_id in (
        select l.id from public.lojas l join public.perfis p on p.id = l.id
        where p.situacao = 'aprovado' and not l.demonstracao and (nullif(p_cidade, '') is null or p.cidade_chave = p_cidade or exists (
          select 1 from jsonb_array_elements(l.cidades) c where public.chave_cidade(c ->> 'cidade', c ->> 'uf') = p_cidade
        ))
      )
  ), lojas as materialized (
    -- Só confere o horário de quem tem o que a pessoa procura, uma vez por loja.
    select l.id, l.slug, p.nome, p.cidade, privado.aberta_agora(l, p) as aberta, privado.proxima_abertura(l, p) as abre
    from public.lojas l join public.perfis p on p.id = l.id
    where l.id in (select loja_id from achados)
  )
  select x.id, x.nome, x.descricao, x.preco_centavos, x.varia, x.foto, l.nome, l.slug, l.cidade, l.aberta, l.abre
  from achados x join lojas l on l.id = x.loja_id
  order by l.aberta desc,
    -- Quem tem a palavra no nome vem antes de quem só tem na descrição.
    x.so_na_descricao, x.nome, l.nome
  limit 40
$$;

-- ---------------------------------------------------------------- mudou alguma coisa?
/**
 * Uma marca do que o painel mostra. O app confere a marca de tempos em tempos e só baixa os pedidos quando ela muda.
 * Roda com as permissões de quem chama. O xmin e o ctid trocam a cada gravação da linha.
 */
create function public.marca_do_painel(p_id uuid) returns text
language sql stable set search_path = '' as $$
  select md5(concat_ws('|',
    (select string_agg(concat_ws(' ', p.id, p.xmin, p.ctid, c.xmin, c.ctid), ',' order by p.criado_em desc, p.id) from (
      select id, xmin, ctid, criado_em from public.pedidos where empresa_id = p_id or entregador_id = p_id or status = 'buscando'
      order by criado_em desc limit 100
    ) p left join public.pedidos_cliente c on c.pedido_id = p.id),
    (select string_agg(concat_ws(' ', a.id, a.xmin, a.ctid), ',' order by a.id) from (
      select id, xmin, ctid from public.avisos where usuario_id = (select auth.uid()) order by id desc limit 50) a),
    (select string_agg(id::text, ',' order by id) from public.pedidos where status = 'recebido' and confirmado_em is null),
    (select string_agg(concat_ws(' ', id, xmin, ctid), ',' order by id) from public.pedidos
      where (empresa_id = p_id or entregador_id = p_id) and devolver_centavos is not null and acertado_em is null)
  ))
$$;
revoke execute on function public.marca_do_painel from public, anon;
grant execute on function public.marca_do_painel to authenticated;

-- ---------------------------------------------------------------- freio por rede
-- Cada pedido apaga só um pouco do que venceu, e pula o que outro já está apagando, para um não esperar o outro.
create index pedido_redes_vencidas on privado.pedido_redes (criado_em);
create or replace function privado.frear_pedidos() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  esta_rede inet := privado.rede_de_quem_chama();
begin
  if esta_rede is null then
    return null;
  end if;
  -- Um por vez em cada rede, para muitos ao mesmo tempo não passarem juntos.
  perform pg_advisory_xact_lock(hashtextextended('rede ' || esta_rede::text, 0));
  -- O endereço só serve para isto e não fica guardado.
  delete from privado.pedido_redes where pedido_id in (
    select pedido_id from privado.pedido_redes where criado_em < now() - interval '1 hour' order by criado_em limit 20 for update skip locked);
  if (
    select count(*) from privado.pedido_redes r join public.pedidos p on p.id = r.pedido_id
    where r.rede = esta_rede and r.criado_em > now() - interval '10 minutes' and p.status = 'recebido' and p.confirmado_em is null
  ) >= 10 then
    raise exception 'Muitos pedidos saíram da sua rede agora. Espere a loja confirmar e tente de novo em alguns minutos.';
  end if;
  insert into privado.pedido_redes (pedido_id, rede) values (new.id, esta_rede);
  return null;
end $$;
