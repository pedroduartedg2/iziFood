begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(31);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, conta to anon, authenticated;
-- 0a opera o iziFood, 0b e 0c representantes, 1a e 1b donos.
insert into auth.users (id, email, email_confirmed_at)
select conta(x), x || '@teste.dev', now() from unnest(array['0a', '0b', '0c', '1a', '1b']) x;
insert into privado.administradores (id) values (conta('0a'));
create temp table u (n int, id uuid);
create temp table c (quem text, codigo text);
grant all on u, c to authenticated;

set local role authenticated;
select entrar('0a');
select admin_liberar_representante('0b@teste.dev', 'Bía Dias', '[{"cidade": "Tombos", "uf": "MG"}]');
select admin_liberar_representante('0c@teste.dev', 'Caio', '[{"cidade": "Natividade", "uf": "RJ"}]');
insert into c select x ->> 'nome', x ->> 'codigo' from jsonb_array_elements(admin_representantes()) x;
select matches((select codigo from c where quem = 'Bía Dias'), '^BIA[0-9]{3}$', 'o código sai do primeiro nome, sem acento');
select admin_liberar_representante('0b@teste.dev', 'Beatriz Dias');
select is(admin_representantes() #>> '{0,codigo}', (select codigo from c where quem = 'Bía Dias'), 'mudar o nome não muda o código');
select is(area_do_representante() ->> 'codigo', null, 'quem só opera não tem código');
select is(area_do_representante() -> 'lojas', '[]', 'nem lojas trazidas');

select entrar('1a');
select is(quem_indica((select lower(left(codigo, 3)) || ' ' || right(codigo, 3) from c where quem = 'Bía Dias')), 'Beatriz', 'acha com espaço e minúscula, e mostra só o primeiro nome');
select is(quem_indica('NADA000'), null, 'código que não existe');
select throws_ok($$ select criar_empresa('Pizza Boa', '11999990000', 'Rua A, 1', 'Tombos', 'MG', 'NADA000') $$, 'P0001',
  'Não achamos esse código de representante. Confira ou deixe em branco.', 'código errado não passa calado');
insert into u select 1, id from criar_empresa('Pizza Boa', '11999990000', 'Rua A, 1', 'Tombos', 'MG', (select codigo from c where quem = 'Bía Dias'));
insert into u select 2, id from criar_empresa('Sem Ninguém', '11999990000', 'Rua A, 2', 'Tombos', 'MG', ' ');
select throws_ok($$ select * from privado.indicacoes $$, '42501', null, 'a tabela não abre direto');
select throws_ok($$ select admin_marcar_representante((select id from u where n = 2), '0c@teste.dev') $$, '42501', null, 'a loja não escolhe depois');
select entrar('1b');
select lives_ok($$ insert into u select 3, id from criar_empresa('Do Site Antigo', '11999990000', 'Rua A, 3', 'Tombos', 'MG') $$, 'sem código, como antes');

select entrar('0b');
select is(jsonb_array_length(area_do_representante() -> 'lojas'), 1, 'o representante vê a loja dele');
select is((area_do_representante() #> '{lojas,0}') - 'criado_em', '{"nome": "Pizza Boa", "cidade": "Tombos", "uf": "MG", "fase": "analise"}', 'só o nome, a cidade e a fase');
select throws_ok($$ select admin_marcar_representante((select id from u where n = 2), '0b@teste.dev') $$, '42501', null, 'e não se dá uma loja');
select entrar('0c');
select is(area_do_representante() -> 'lojas', '[]', 'nem vê a dos outros');

select entrar('0a');
select is((select representante from admin_perfis() where nome = 'Pizza Boa'), '{"email": "0b@teste.dev", "nome": "Beatriz Dias", "no_cadastro": true}', 'a administração vê quem trouxe');
select is((select representante from admin_perfis() where nome = 'Sem Ninguém'), null, 'e quem veio sozinha');
select lives_ok($$ select admin_marcar_representante((select id from u where n = 2), '0c@teste.dev') $$, 'marca à mão');
select is((select representante from admin_perfis() where nome = 'Sem Ninguém'), '{"email": "0c@teste.dev", "nome": "Caio", "no_cadastro": false}', 'e fica dito que foi à mão');
select admin_marcar_representante((select id from u where n = 1), '0b@teste.dev');
select is((select representante ->> 'no_cadastro' from admin_perfis() where nome = 'Pizza Boa'), 'true', 'marcar a mesma pessoa não muda nada');
select throws_ok($$ select admin_marcar_representante((select id from u where n = 1), 'x@teste.dev') $$, 'P0001', null, 'só quem está na lista');
select throws_ok($$ select admin_marcar_representante(conta('0b'), '0b@teste.dev') $$, 'P0001', null, 'e só em loja');
select admin_decidir((select id from u where n = 1), 'aprovado');
select entrar('0b');
select is(area_do_representante() #>> '{lojas,0,fase}', 'cardapio', 'aprovada, falta o cardápio');
reset role;
insert into lojas (id, slug, categoria, taxa_centavos) values ((select id from u where n = 1), 'pizza-boa', 'Pizzaria', 500);
insert into produtos (loja_id, nome, categoria, preco_centavos) values ((select id from u where n = 1), 'Calabresa', 'Pizzas', 4000);
set local role authenticated;
select is(area_do_representante() #>> '{lojas,0,fase}', 'pronta', 'com cardápio, pronta para vender');
select entrar('0a');
select admin_decidir((select id from u where n = 1), 'bloqueado');
select entrar('0b');
select is(area_do_representante() #>> '{lojas,0,fase}', 'bloqueada', 'bloqueada');

select entrar('0a');
select admin_marcar_representante((select id from u where n = 2), null);
select is((select representante from admin_perfis() where nome = 'Sem Ninguém'), null, 'desmarca');
select admin_tirar_representante('0b@teste.dev');
select is((select representante ->> 'nome' from admin_perfis() where nome = 'Pizza Boa'), 'Beatriz Dias', 'quem sai da lista continua na loja, com o nome do dia');
select is(quem_indica((select codigo from c where quem = 'Bía Dias')), null, 'mas o código para de valer');
select admin_liberar_representante('0b@teste.dev', 'Bia');
select entrar('0b');
select is(jsonb_array_length(area_do_representante() -> 'lojas'), 1, 'voltou para a lista, as lojas voltam junto');
reset role;
delete from auth.users where id = conta('0b');
select is((select row(email, nome)::text from privado.indicacoes), '(,"Beatriz Dias")', 'excluiu a conta: fica só o nome');
delete from perfis where id = (select id from u where n = 1);
select is((select count(*)::int from privado.indicacoes), 0, 'apagou a loja, vai o vínculo');
select ok(not has_function_privilege('anon', 'public.quem_indica(text)', 'execute'), 'sem entrar, ninguém testa códigos');

select * from finish();
rollback;
