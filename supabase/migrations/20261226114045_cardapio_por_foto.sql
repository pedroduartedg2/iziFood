-- Cardápio por foto: a loja manda a foto, a função ler-cardapio devolve os itens e a loja confere antes de salvar.

-- Ajustes que não são segredo e mudam sem publicar o app.
create table privado.configuracao (
  chave text primary key,
  valor text not null
);
alter table privado.configuracao enable row level security;

-- Cada leitura custa dinheiro: fica anotada, com freio por loja e no total.
create table privado.leituras_cardapio (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas (id) on delete cascade,
  criado_em timestamptz not null default now(),
  /** null: não terminou. */
  itens integer,
  entrada integer,
  saida integer
);
alter table privado.leituras_cardapio enable row level security;
create index leituras_cardapio_loja on privado.leituras_cardapio (loja_id, criado_em);
create index leituras_cardapio_dia on privado.leituras_cardapio (criado_em);

create function public.reservar_leitura(p_empresa_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  modelo text := (select valor from privado.configuracao where chave = 'modelo_cardapio');
  nova uuid;
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if modelo is null or not exists (select 1 from public.lojas where id = p_empresa_id) then
    raise exception 'A leitura de cardápio está desligada agora.';
  end if;
  -- Uma por vez, para dois toques juntos não passarem do limite.
  perform pg_advisory_xact_lock(hashtext('leituras_cardapio'));
  if (select count(*) from privado.leituras_cardapio where loja_id = p_empresa_id and criado_em > now() - interval '1 day') >= 10 then
    raise exception 'Você já leu 10 vezes hoje. Tente de novo amanhã ou cadastre pelo botão Produto.';
  end if;
  if (select count(*) from privado.leituras_cardapio where criado_em > now() - interval '1 day') >= 100 then
    raise exception 'Muita gente lendo cardápio hoje. Tente de novo amanhã.';
  end if;
  insert into privado.leituras_cardapio (loja_id) values (p_empresa_id) returning id into nova;
  return jsonb_build_object('id', nova, 'modelo', modelo);
end $$;

create function public.terminar_leitura(p_id uuid, p_itens integer, p_entrada integer, p_saida integer) returns void
language sql security definer set search_path = '' as $$
  update privado.leituras_cardapio set itens = p_itens, entrada = p_entrada, saida = p_saida where id = p_id
$$;

/** Vários de uma vez, na ordem em que vieram. As regras de cada campo são as da tabela. */
create function public.adicionar_produtos(p_empresa_id uuid, p_itens jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  quantos integer;
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 200 then
    raise exception 'Escolha de 1 a 200 itens.';
  end if;
  insert into public.produtos (loja_id, nome, descricao, categoria, preco_centavos, tamanhos, adicionais, criado_em)
  select p_empresa_id, trim(x.i ->> 'nome'), nullif(trim(x.i ->> 'descricao'), ''), trim(x.i ->> 'categoria'), (x.i ->> 'preco_centavos')::int,
    coalesce(x.i -> 'tamanhos', '[]'), coalesce(x.i -> 'adicionais', '[]'), now() + x.n * interval '1 millisecond'
  from jsonb_array_elements(p_itens) with ordinality x (i, n);
  get diagnostics quantos = row_count;
  return quantos;
end $$;

revoke execute on function public.reservar_leitura, public.terminar_leitura, public.adicionar_produtos from public, anon, authenticated;
grant execute on function public.reservar_leitura, public.adicionar_produtos to authenticated;
grant execute on function public.terminar_leitura to service_role;
