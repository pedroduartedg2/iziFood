begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(20);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', i(id), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Pizza Boa', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos) values (i('a1'), 'pizza-boa', 'Pizza', 500), (i('b1'), 'outra', 'Pizza', 500);
delete from privado.configuracao;

select entrar('0a');
select throws_ok($$ select reservar_leitura(i('a1')) $$, 'P0001', 'A leitura de cardápio está desligada agora.', 'sem modelo escolhido, desligada');
reset role;
insert into privado.configuracao values ('modelo_cardapio', 'modelo-de-teste');
select entrar('0b');
select throws_ok($$ select reservar_leitura(i('a1')) $$, '42501', null, 'atendente não lê');
select throws_ok($$ select adicionar_produtos(i('a1'), '[{"nome": "X"}]') $$, '42501', null, 'nem adiciona');
select entrar('0c');
select throws_ok($$ select reservar_leitura(i('a1')) $$, '42501', null, 'nem outra loja');
select entrar('0a');
select is(reservar_leitura(i('a1')) ->> 'modelo', 'modelo-de-teste', 'dono lê, com o modelo do banco');
select throws_ok($$ select terminar_leitura(gen_random_uuid(), 1, 1, 1) $$, '42501', null, 'só o servidor anota o fim');
select is((select count(*)::int from generate_series(1, 9) where reservar_leitura(i('a1')) is not null), 9, 'até 10 no dia');
select throws_like($$ select reservar_leitura(i('a1')) $$, 'Você já leu 10 vezes%', 'depois, só amanhã');
select entrar('0c');
select lives_ok($$ select reservar_leitura(i('b1')) $$, 'outra loja tem o limite dela');
reset role;
insert into privado.leituras_cardapio (loja_id) select i('a1') from generate_series(1, 89);
select entrar('0c');
select throws_like($$ select reservar_leitura(i('b1')) $$, 'Muita gente%', 'e há um limite para todo o iziFood');
reset role;
update privado.leituras_cardapio set criado_em = now() - interval '25 hours';
select entrar('0a');
select lives_ok($$ select reservar_leitura(i('a1')) $$, 'no outro dia volta');

select is(adicionar_produtos(i('a1'), '[
  {"nome": " Zebra ", "descricao": "", "categoria": "Pizzas", "preco_centavos": 4000, "tamanhos": [{"nome": "Grande", "preco_centavos": 4000}, {"nome": "Família", "preco_centavos": 6000}], "adicionais": [{"nome": "Borda", "preco_centavos": 900}]},
  {"nome": "Abelha", "descricao": "Com mel", "categoria": "Doces", "preco_centavos": 1500}]'), 2, 'adiciona vários');
select is((select string_agg(nome || '/' || coalesce(descricao, '-') || '/' || preco_centavos, ', ' order by criado_em, id) from produtos where loja_id = i('a1')),
  'Zebra/-/4000, Abelha/Com mel/1500', 'na ordem do cardápio');
select throws_ok($$ select adicionar_produtos(i('a1'), '[{"nome": "Bom", "categoria": "Doces", "preco_centavos": 100}, {"nome": "Ruim", "categoria": "Doces", "preco_centavos": 0}]') $$, '23514', null, 'um item inválido');
select is((select count(*)::int from produtos where loja_id = i('a1')), 2, 'não deixa metade salva');
select is(adicionar_produtos(i('a1'), '[{"nome": "Atum", "categoria": "Pizzas", "preco_centavos": 100, "foto": "/galeria/pizza-atum.webp"}, {"nome": "Outra", "categoria": "Pizzas", "preco_centavos": 100, "foto": null}]'), 2, 'aceita a foto da galeria');
select is((select string_agg(coalesce(foto, '-'), ' ' order by nome) from produtos where nome in ('Atum', 'Outra')), '/galeria/pizza-atum.webp -', 'e guarda no item');
select throws_ok($$ select adicionar_produtos(i('a1'), '[{"nome": "Ruim", "categoria": "Doces", "preco_centavos": 100, "foto": "00000000-0000-0000-0000-0000000000b1/x.jpg"}]') $$, '23514', null, 'mas não a foto de outra loja');
select throws_ok($$ select adicionar_produtos(i('a1'), '[]') $$, 'P0001', null, 'lista vazia');
select throws_ok($$ select adicionar_produtos(i('b1'), '[{"nome": "Bom", "categoria": "Doces", "preco_centavos": 100}]') $$, '42501', null, 'nem na loja dos outros');

select * from finish();
rollback;
