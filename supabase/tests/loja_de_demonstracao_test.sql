begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(12);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, conta to anon, authenticated;
-- 0a dono das lojas, 0f opera o iziFood.
insert into auth.users (id, email) select conta(x), x || '@teste.dev' from unnest(array['0a', '0f']) x;
insert into privado.administradores values (conta('0f'));
create temp table u (n int, id uuid);
grant all on u to anon, authenticated;

set local role authenticated;
select entrar('0a');
insert into u select 1, id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
insert into u select 2, id from criar_empresa('Loja Modelo', '11999990000', 'Rua Augusta, 200', 'Santos', 'SP');
insert into lojas (id, slug, categoria, taxa_centavos) select id, 'loja-' || n, 'Lanches', 500 from u;
insert into produtos (loja_id, nome, categoria, preco_centavos) select id, 'X-Burger ' || n, 'Lanches', 4000 from u;
reset role;
update perfis set situacao = 'aprovado';
create temp table santos as select chave_cidade('Santos', 'SP') as chave;
grant select on santos to anon;
set local role authenticated;

select is((select count(*)::int from listar_lojas()), 2, 'loja nova não nasce como demonstração');
select throws_ok($$ select admin_demonstracao((select id from u where n = 2), true) $$, '42501', null, 'a loja não chama a função');
select throws_ok($$ update lojas set demonstracao = true where slug = 'loja-2' $$, '42501', null, 'nem muda a coluna');
select entrar('0f');
select lives_ok($$ select admin_demonstracao((select id from u where n = 2), true) $$, 'quem opera liga');
select is((select demonstracao from admin_perfis() where loja_slug = 'loja-2'), true, 'o admin mostra a marca');

reset role;
set local role anon;
select results_eq($$ select slug from listar_lojas() $$, array['loja-1'], 'sai da lista, e a cidade dela também');
select results_eq($$ select loja_slug from buscar_produtos('burger') $$, array['loja-1'], 'sai da busca');
select is((select count(*)::int from buscar_produtos('burger', (select chave from santos))), 0, 'mesmo procurando na cidade dela');
select is(ver_loja('loja-2') ->> 'nome', 'Loja Modelo', 'o link continua abrindo');

reset role;
set local role authenticated;
select entrar('0f');
select lives_ok($$ select admin_demonstracao((select id from u where n = 2), false) $$, 'quem opera desliga');
select is((select count(*)::int from listar_lojas()), 2, 'e ela volta para a lista');
select is((select demonstracao from admin_perfis() where loja_slug = 'loja-2'), false, 'sem a marca');

select * from finish();
rollback;
