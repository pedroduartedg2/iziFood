begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(11);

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
insert into lojas (id, slug, categoria, taxa_centavos, aberta, retirada) values (i('a1'), 'burger', 'Lanches', 700, true, true);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2500);

select entrar('');
select is(ver_loja('burger') -> 'cor', 'null'::jsonb, 'começa sem cor');
select entrar('0a');
select lives_ok($$ update lojas set cor = '#c62828' where id = i('a1') $$, 'o dono escolhe');
select throws_ok($$ update lojas set cor = 'red' where id = i('a1') $$, '23514', null, 'só cor de verdade');
select throws_ok($$ update lojas set cor = '#fff;}' where id = i('a1') $$, '23514', null, 'nada além da cor');
select entrar('0b');
select throws_ok($$ update lojas set cor = '#000000' where id = i('a1') $$, '42501', null, 'atendente não muda');
select entrar('0c');
update lojas set cor = '#000000' where id = i('a1');
select lives_ok($$ insert into lojas (id, slug, categoria, taxa_centavos, cor) values (i('b1'), 'outra', 'Pizza', 500, '#1565c0') $$, 'loja nova já nasce com cor');
select entrar('');
select is(ver_loja('burger') ->> 'cor', '#c62828', 'outra loja não mexe, e quem pede vê');
select lives_ok($$ select pedir(p_token => i('f1'), p_slug => 'burger',
  p_itens => jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1)), p_total_centavos => 2500,
  p_nome => 'Maria', p_telefone => '11988887777', p_endereco => null, p_bairro => null, p_pagamento => 'cartao', p_retirada => true, p_cupom => null, p_agendado => null) $$, 'pedido');
select is(acompanhar(i('f1')) ->> 'cor', '#c62828', 'a página do pedido usa a mesma cor');
select entrar('0a');
select lives_ok($$ update lojas set cor = null where id = i('a1') $$, 'dá para voltar ao roxo');
select entrar('');
select is(acompanhar(i('f1')) -> 'cor', 'null'::jsonb, 'nos dois lugares');
select * from finish();
rollback;
