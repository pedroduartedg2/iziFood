begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(33);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Pizzaria', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, meio_secoes) values
  (i('a1'), 'pizzaria', 'Pizza', 700, true, '{}'), (i('b1'), 'outra', 'Pizza', 500, true, '{Pizzas}');
insert into produtos (id, loja_id, nome, categoria, preco_centavos, tamanhos, adicionais, disponivel) values
  (i('c1'), i('a1'), 'Portuguesa', 'Pizzas', 4000, '[{"nome": "Média", "preco_centavos": 4000}, {"nome": "Grande", "preco_centavos": 5995}]', '[{"nome": "Borda", "preco_centavos": 900}]', true),
  (i('c2'), i('a1'), 'Calabresa', 'Pizzas', 5000, '[{"nome": "Grande", "preco_centavos": 5000}]', '[]', true),
  (i('c3'), i('a1'), 'Em falta', 'Pizzas', 5000, '[{"nome": "Grande", "preco_centavos": 5000}]', '[]', false),
  (i('c4'), i('a1'), 'Chocolate', 'Doces', 4500, '[{"nome": "Grande", "preco_centavos": 4500}]', '[]', true),
  (i('c5'), i('b1'), 'De outra loja', 'Pizzas', 5000, '[{"nome": "Grande", "preco_centavos": 5000}]', '[]', true),
  (i('c6'), i('a1'), 'Brotinho A', 'Pizzas', 2000, '[]', '[]', true),
  (i('c7'), i('a1'), 'Brotinho B', 'Pizzas', 2001, '[]', '[]', true);
insert into produtos (id, loja_id, nome, categoria, preco_centavos, combo) values
  (i('d1'), i('a1'), 'Combo', 'Pizzas', 3000, jsonb_build_array(jsonb_build_object('nome', 'Pizza', 'opcoes', jsonb_build_array(jsonb_build_object('produto_id', i('c6'), 'tamanho', null, 'preco_centavos', 0)))));
create function pizza(um text, outra text, tamanho text default 'Grande', extra jsonb default '{}') returns text language sql security definer as $$
  select coalesce(m.subtotal || ' ' || m.resumo, 'recusado') from privado.montar_itens(i('a1'), jsonb_build_array(
    jsonb_build_object('produto_id', i(um), 'quantidade', 1, 'tamanho', tamanho, 'adicionais', '[]'::jsonb, 'metade', i(outra)) || extra)) m $$;

-- quem liga
select is(pizza('c1', 'c2'), 'recusado', 'desligado, ninguém junta sabores');
select entrar('0b');
select throws_ok($$ update lojas set meio_secoes = '{Pizzas}' where id = i('a1') $$, '42501', null, 'atendente não liga');
select entrar('0a');
select lives_ok($$ update lojas set meio_secoes = '{Pizzas}' where id = i('a1') $$, 'dono liga');
select throws_ok($$ update lojas set meio_preco = 'menor' where id = i('a1') $$, '23514', null, 'só há dois jeitos de cobrar');
select entrar('');
reset role;
select is(ver_loja('pizzaria') ->> 'meio_preco', 'media', 'de saída, vale a média');
select is(ver_loja('pizzaria') -> 'meio_secoes', '["Pizzas"]'::jsonb, 'o cardápio diz onde dá');

-- a conta
select is(pizza('c1', 'c2'), '5498 1x Meio a meio: Calabresa + Portuguesa - Grande', 'metade de cada, com o meio centavo para cima');
select is(pizza('c2', 'c1'), '5498 1x Meio a meio: Calabresa + Portuguesa - Grande', 'a ordem não muda nome nem preço');
select is(pizza('c1', 'c2', 'Grande', '{"adicionais": ["Borda"], "quantidade": 2}'), '12796 2x Meio a meio: Calabresa + Portuguesa - Grande, Borda', 'adicional soma inteiro');
select is(pizza('c6', 'c7', null), '2001 1x Meio a meio: Brotinho A + Brotinho B', 'vale também sem tamanho');
select is(pizza('c1', null), '5995 1x Portuguesa - Grande', 'inteira segue igual');
update lojas set meio_preco = 'maior' where id = i('a1');
select is(pizza('c2', 'c1'), '5995 1x Meio a meio: Calabresa + Portuguesa - Grande', 'ou o preço do mais caro');

-- o que não vale
select is(pizza('c1', 'c2', 'Média'), 'recusado', 'o outro sabor não tem esse tamanho');
select is(pizza('c1', 'c6'), 'recusado', 'nem com quem não tem tamanho');
select is(pizza('c1', 'c1'), 'recusado', 'o mesmo sabor duas vezes');
select is(pizza('c1', 'c3'), 'recusado', 'sabor em falta');
select is(pizza('c1', 'c4'), 'recusado', 'seção que não faz meio a meio');
select is(pizza('c1', 'c5'), 'recusado', 'sabor de outra loja');
select is(pizza('c6', 'd1', null), 'recusado', 'combo não é sabor');
select is(pizza('d1', 'c6', null, '{"escolhas": ["Brotinho A"]}'), 'recusado', 'nem divide a pizza');
update lojas set meio_secoes = '{Pizzas,Doces}' where id = i('a1');
select is(pizza('c1', 'c4'), '5995 1x Meio a meio: Chocolate + Portuguesa - Grande', 'com as duas seções, salgada e doce');

-- Nas vendas, não troca o nome do sabor inteiro.
select is((select m.linhas -> 0 -> 'produto_id' from privado.montar_itens(i('a1'), jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1, 'tamanho', 'Grande', 'metade', i('c2')))) m),
  'null'::jsonb, 'meio a meio é uma linha própria nas vendas');
select is(has_function_privilege('anon', 'privado.preco_no_tamanho(public.produtos, text)', 'execute'), false, 'conta interna fica fechada');

-- dentro do combo
reset role;
update lojas set meio_secoes = '{Pizzas}', meio_preco = 'media' where id = i('a1');
insert into produtos (id, loja_id, nome, categoria, preco_centavos, combo) values (i('d2'), i('a1'), 'Combo da família', 'Combos', 6000, jsonb_build_array(
  jsonb_build_object('nome', 'Pizza', 'opcoes', jsonb_build_array(
    jsonb_build_object('produto_id', i('c1'), 'tamanho', 'Grande', 'preco_centavos', 501), jsonb_build_object('produto_id', i('c2'), 'tamanho', 'Grande', 'preco_centavos', 0),
    jsonb_build_object('produto_id', i('c1'), 'tamanho', 'Média', 'preco_centavos', 0), jsonb_build_object('produto_id', i('c3'), 'tamanho', 'Grande', 'preco_centavos', 0),
    jsonb_build_object('produto_id', i('c4'), 'tamanho', 'Grande', 'preco_centavos', 0))),
  jsonb_build_object('nome', 'Extra', 'opcoes', jsonb_build_array(jsonb_build_object('produto_id', i('c6'), 'tamanho', null, 'preco_centavos', 0)))));
create function leva(pizza text) returns text language sql security definer as $$
  select coalesce(m.subtotal || ' ' || m.resumo, 'recusado') from privado.montar_itens(i('a1'), jsonb_build_array(
    jsonb_build_object('produto_id', i('d2'), 'quantidade', 1, 'tamanho', null, 'adicionais', '[]'::jsonb, 'escolhas', array[pizza, 'Brotinho A']))) m $$;
select is(leva('Portuguesa Grande'), '6501 1x Combo da família - Portuguesa Grande, Brotinho A', 'um sabor só segue igual');
select is(leva('Meio a meio: Calabresa + Portuguesa Grande'), '6251 1x Combo da família - Meio a meio: Calabresa + Portuguesa Grande, Brotinho A', 'dois sabores: metade do que cada um soma');
select is(leva('Meio a meio: Portuguesa + Calabresa Grande'), '6251 1x Combo da família - Meio a meio: Portuguesa + Calabresa Grande, Brotinho A', 'em qualquer ordem');
select is(leva('Meio a meio: Calabresa + Calabresa Grande'), 'recusado', 'o mesmo sabor duas vezes');
select is(leva('Meio a meio: Calabresa + Portuguesa Média'), 'recusado', 'tamanhos diferentes');
select is(leva('Meio a meio: Calabresa + Em falta Grande'), 'recusado', 'sabor em falta');
select is(leva('Meio a meio: Calabresa + Chocolate Grande'), 'recusado', 'seção que não divide');
select is(leva('Meio a meio: Brotinho A + Brotinho B'), 'recusado', 'sabor que não está no combo');
update lojas set meio_preco = 'maior' where id = i('a1');
select is(leva('Meio a meio: Calabresa + Portuguesa Grande'), '6501 1x Combo da família - Meio a meio: Calabresa + Portuguesa Grande, Brotinho A', 'ou o que mais soma');
update lojas set meio_secoes = '{}' where id = i('a1');
select is(leva('Meio a meio: Calabresa + Portuguesa Grande'), 'recusado', 'desligado, não junta');

select * from finish();
rollback;
