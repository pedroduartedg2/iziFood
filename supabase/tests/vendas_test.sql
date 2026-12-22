begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(19);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, conta to anon, authenticated;
insert into auth.users (id, email) select conta(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', '0d']) x;
create temp table u (n int, id uuid);
grant all on u to authenticated;

set local role authenticated;
select entrar('0a');
insert into u select 1, id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
insert into u select 2, id from criar_empresa('Pizza Acre', '11999990000', 'Rua Acre, 100', 'Rio Branco', 'AC');
insert into lojas (id, slug, categoria, taxa_centavos) select id, 'pizza-' || n, 'Pizza', 500 from u;
insert into produtos (loja_id, nome, categoria, preco_centavos)
  select id, x, 'Pizzas', 4000 from u, unnest(array['Calabresa', 'Mussarela']) x where n = 1;
reset role;
update perfis set situacao = 'aprovado';
insert into equipe values ((select id from u where n = 1), conta('0b'), 'gerente', 'Bia'),
  ((select id from u where n = 1), conta('0c'), 'atendente', 'Caio');

-- Agora é quarta, 16 de dezembro de 2026, 18h em São Paulo.
create function vender(loja int, hora text, valor int, produto text default null, qtd int default 1, st status_pedido default 'entregue')
returns void language plpgsql as $$
declare p uuid;
begin
  insert into pedidos (status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos,
    pagamento, criado_em, atualizado_em)
  select st, id, 'x', 'x', 'x', 'x', 'Centro', 500, 'cartao', hora::timestamptz - interval '1 hour', hora::timestamptz from u where n = loja
  returning id into p;
  insert into pedidos_cliente (pedido_id, nome, telefone, endereco, itens, valor_centavos)
  values (p, 'Marina', '11977776666', 'Av. Brasil, 1200', 'itens', valor);
  if produto is not null then
    insert into pedido_itens (pedido_id, produto_id, nome, preco_centavos, quantidade)
    values (p, (select id from produtos where nome = produto), produto, 4000, qtd);
  end if;
end $$;
create function v(periodo text, loja int default 1, momento text default '2026-12-16 18:00-03') returns jsonb language sql as $$
  select privado.vendas((select id from u where n = loja), periodo, momento::timestamptz) $$;

select is(v('hoje') - 'dias', '{"total": 0, "pedidos": 0, "anterior": 0, "produtos": [], "a_mao": 0}'::jsonb, 'loja sem venda');

select vender(1, '2026-12-16 00:10-03', 4500, 'Calabresa');        -- hoje, logo depois da meia-noite
select vender(1, '2026-12-16 12:00-03', 8500, 'Mussarela', 2);     -- hoje
select vender(1, '2026-12-16 13:00-03', 9900, 'Mussarela', 9, 'cancelado');
select vender(1, '2026-12-15 23:50-03', 3000);                     -- ontem, anotado à mão
select vender(1, '2026-12-10 12:00-03', 12500, 'Calabresa', 3);    -- primeiro dos 7 dias
select vender(1, '2026-12-09 17:00-03', 1000);                     -- mesma hora da semana passada
select vender(1, '2026-12-09 19:00-03', 2000);                     -- depois da hora
select vender(1, '2026-12-01 00:00-03', 700);                      -- primeiro do mês
select vender(1, '2026-11-16 17:00-03', 5000);                     -- mês passado
select vender(1, '2026-11-20 17:00-03', 6000);                     -- mês passado, depois do dia 16
select vender(2, '2026-12-16 01:00-03', 1234);                     -- no Acre ainda é dia 15

select is(v('hoje') -> 'total', '13000', 'hoje soma o que foi entregue hoje');
select is(v('hoje') -> 'pedidos', '2', 'sem contar cancelado');
select is(v('hoje') -> 'anterior', '1000', 'e compara com a semana passada até a mesma hora');
select is(jsonb_array_length(v('hoje') -> 'dias'), 1, 'um dia só');
select is(v('semana') -> 'total', '28500', 'sete dias, contando hoje');
select is(jsonb_array_length(v('semana') -> 'dias'), 7, 'com os dias sem venda');
select is(v('semana') -> 'dias' -> 0, '{"dia": "2026-12-10", "total": 12500, "pedidos": 1}'::jsonb, 'do mais antigo');
select is(v('semana') -> 'dias' -> 5 -> 'total', '3000', 'a venda das 23h50 fica no dia certo');
select is(v('semana') -> 'anterior', '1000', 'os sete dias anteriores, até a mesma hora');
select is(v('mes') -> 'total', '32200', 'o mês começa no dia 1');
select is(jsonb_array_length(v('mes') -> 'dias'), 16, 'e vai até hoje');
select is(v('mes') -> 'anterior', '5000', 'o mês passado para no mesmo dia');
select is(v('semana') -> 'produtos', '[{"nome": "Calabresa", "total": 16000, "quantidade": 4}, {"nome": "Mussarela", "total": 8000, "quantidade": 2}]'::jsonb,
  'mais vendidos por quantidade');
select is(v('semana') -> 'a_mao', '1', 'diz quantos ficaram fora da lista');
select is(v('hoje', 2) -> 'total', '0', 'o dia é o do fuso da loja');

set local role authenticated;
select entrar('0b');
select lives_ok($$ select resumo_vendas((select id from u where n = 1), 'semana') $$, 'gerente vê');
select entrar('0c');
select throws_ok($$ select resumo_vendas((select id from u where n = 1), 'semana') $$, '42501', null, 'atendente não vê');
select entrar('0d');
select throws_ok($$ select resumo_vendas((select id from u where n = 1), 'semana') $$, '42501', null, 'nem quem é de fora');

select * from finish();
rollback;
