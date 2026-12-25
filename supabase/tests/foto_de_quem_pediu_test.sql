begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(8);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true),
    set_config('role', 'authenticated', true);
$$;
grant execute on function i, entrar to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', '0d']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'atendente', 'Bia'), (i('b1'), i('0b'), 'dono', 'Rui');
insert into contas (id, nome, foto) values (i('0c'), 'Maria', i('0c') || '/x.jpg'), (i('0d'), 'João', null);
insert into pedidos (id, origem, status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento)
  select i(x), 'catalogo', 'recebido', i('a1'), 'Burger do Zé', '11999990000', 'Rua', 'x', 'Centro', 500, 'cartao' from unnest(array['d1', 'd2', 'd3']) x;
insert into pedido_links (pedido_id, token, cliente_id) values (i('d1'), i('e1'), i('0c')), (i('d2'), i('e2'), i('0d')), (i('d3'), i('e3'), null);
create function fotos() returns text language sql as $$
  select coalesce(string_agg(foto, ','), '') from fotos_de_quem_pediu(array[i('d1'), i('d2'), i('d3')]) $$;
grant execute on function fotos to anon, authenticated;

select entrar('0a');
select is(fotos(), i('0c') || '/x.jpg', 'a loja vê a foto de quem tem, e nada de quem não tem');
select is((select count(*)::int from contas where id = i('0c')), 0, 'mas não lê a conta');
select is((select count(*)::int from fotos_de_quem_pediu(null)), 0, 'sem pedido, sem foto');
select entrar('0b');
select is(fotos(), '', 'outra loja não vê');
select entrar('0d');
select is(fotos(), '', 'nem outro cliente');
reset role;
update pedidos set status = 'cancelado' where id = i('d1');
select entrar('0a');
select is(fotos(), '', 'pedido encerrado não mostra mais');
reset role;
set local role anon;
select throws_ok('select fotos()', '42501', null, 'sem conta não lê');
reset role;
update pedidos set status = 'recebido' where id = i('d1');
update contas set foto = null where id = i('0c');
select entrar('0a');
select is(fotos(), '', 'quem tira a foto some na hora');

select * from finish();
rollback;
