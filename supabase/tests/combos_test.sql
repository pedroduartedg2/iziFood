begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(18);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
-- Fechada, com mínimo e com fidelidade: nada disso vale no balcão.
insert into lojas (id, slug, categoria, taxa_centavos, aberta, minimo_centavos, fidelidade_pedidos, fidelidade_porcento, fidelidade_desde) values
  (i('a1'), 'burger', 'Lanches', 700, false, 5000, 2, 10, now() - interval '1 day'), (i('b1'), 'outra', 'Pizza', 500, true, 0, null, null, null);
insert into produtos (id, loja_id, nome, categoria, preco_centavos, tamanhos, adicionais, disponivel) values
  (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2500, '[]', '[{"nome": "Bacon", "preco_centavos": 400}]', true),
  (i('c2'), i('b1'), 'Pizza', 'Pizzas', 4000, '[]', '[]', true),
  (i('c3'), i('a1'), 'Suco', 'Bebidas', 800, '[{"nome": "300 ml", "preco_centavos": 800}, {"nome": "500 ml", "preco_centavos": 1200}]', '[]', true),
  (i('c4'), i('a1'), 'Em falta', 'Bebidas', 500, '[]', '[]', false);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values (i('c5'), i('a1'), 'Lata', 'Bebidas', 600);
create function op(id text, tamanho text default null, preco int default 0) returns jsonb language sql as $$
  select jsonb_build_object('produto_id', i(id), 'tamanho', tamanho, 'preco_centavos', preco) $$;
create function parte(nome text, variadic opcoes jsonb[]) returns jsonb language sql as $$
  select jsonb_build_object('nome', nome, 'opcoes', to_jsonb(opcoes)) $$;
create function levar(escolhas text[], extra jsonb default '{}', combo text default 'd1') returns text language sql security definer as $$
  select coalesce(m.subtotal || ' ' || m.resumo, 'recusado') from privado.montar_itens(i('a1'),
    jsonb_build_array(jsonb_build_object('produto_id', i(combo), 'quantidade', 1, 'tamanho', null, 'adicionais', '[]'::jsonb, 'escolhas', escolhas) || extra)) m $$;
grant execute on function op, parte, levar to anon, authenticated;

-- quem cadastra
select entrar('0b');
select throws_ok($$ insert into produtos (loja_id, nome, categoria, preco_centavos, combo) values (i('a1'), 'Combo', 'Combos', 2900, jsonb_build_array(parte('Lanche', op('c1')))) $$,
  '42501', null, 'atendente não cria combo');
select entrar('0a');
select lives_ok($$ insert into produtos (loja_id, nome, categoria, preco_centavos, adicionais, combo) values (i('a1'), 'Combo', 'Combos', 2900, '[{"nome": "Bacon", "preco_centavos": 400}]',
  jsonb_build_array(parte('Lanche', op('c1')), parte('Bebida', op('c5'), op('c3', '500 ml', 300), op('c4')))) $$, 'dono cria combo');
select entrar('');
reset role;
update produtos set id = i('d1') where nome = 'Combo';
select is(ver_loja('burger') -> 'produtos' -> (jsonb_array_length(ver_loja('burger') -> 'produtos') - 1) -> 'combo' -> 1 ->> 'nome', 'Bebida', 'o cardápio leva as partes do combo');

-- o que não vale
select is(combo_valido(x), false, 'recusa ' || x::text) from unnest(array[
  '{}', '[{"nome": "", "opcoes": []}]', '[{"nome": "A", "opcoes": []}]', '[{"nome": "A", "opcoes": [{"produto_id": "x", "preco_centavos": 0}]}]']::jsonb[]) x;
select is(combo_valido(jsonb_build_array(parte('A', op('c1', null, -1)))), false, 'opção não tira do preço');
select throws_ok($$ update produtos set tamanhos = '[{"nome": "G", "preco_centavos": 100}]' where id = i('d1') $$, '23514', null, 'combo não tem tamanho');

-- a conta
select is(levar(array['X-Burger', 'Lata']), '2900 1x Combo - X-Burger, Lata', 'preço do combo, com o que vem');
select is(levar(array['X-Burger', 'Suco 500 ml']), '3200 1x Combo - X-Burger, Suco 500 ml', 'opção mais cara soma a diferença');
select is(levar(array['X-Burger', 'Lata'], '{"adicionais": ["Bacon"]}'), '3300 1x Combo - X-Burger, Lata, Bacon', 'adicional soma no combo');
select is(levar(array['X-Burger', 'Em falta']), 'recusado', 'produto em falta não entra');
select is(levar(array['X-Burger']), 'recusado', 'falta escolher uma parte');
select is(levar(null), 'recusado', 'combo sem escolha nenhuma');
select is(levar(array['Lata', 'X-Burger']), 'recusado', 'escolha na parte errada');
select is(levar(array['Lata'], '{}', 'c1'), 'recusado', 'produto comum não tem escolha');
select is(levar(null, '{}', 'c1'), '2500 1x X-Burger', 'produto comum segue igual');

select * from finish();
rollback;
