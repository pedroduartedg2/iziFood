begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(33);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, conta to anon, authenticated;
-- 0a opera o iziFood, 0b representante, 0c outra pessoa, 0d com e-mail liberado, mas não confirmado.
insert into auth.users (id, email, email_confirmed_at)
select conta(x), x || '@teste.dev', case when x <> '0d' then now() end from unnest(array['0a', '0b', '0c', '0d']) x;
insert into privado.administradores (id) values (conta('0a'));

set local role authenticated;
select entrar('0b');
select is(area_do_representante(), null, 'sem liberação, não vê a área');
select throws_ok($$ select admin_liberar_representante('0b@teste.dev', 'Bia') $$, '42501', null, 'ninguém se libera sozinho');
select throws_ok($$ select admin_representantes() $$, '42501', null, 'a lista é de quem opera');
select throws_ok($$ select admin_guardar_material('Guia', 'x.pdf') $$, '42501', null, 'representante não muda o material');
select throws_ok($$ select admin_apagar_material(gen_random_uuid()) $$, '42501', null, 'representante não apaga o material');
select throws_ok($$ select admin_tirar_representante('0b@teste.dev') $$, '42501', null, 'representante não tira ninguém');
select throws_ok($$ select * from privado.materiais $$, '42501', null, 'a tabela não abre direto');

select entrar('0a');
select lives_ok($$ select admin_liberar_representante(' 0B@Teste.dev ', ' Bia Dias ') $$, 'libera pelo e-mail');
select lives_ok($$ select admin_liberar_representante('0d@teste.dev', 'Davi') $$, 'libera antes de a conta existir');
select throws_ok($$ select admin_liberar_representante('sem-arroba', 'Bia') $$, '23514', null, 'e-mail inválido não entra');
select is((admin_representantes() -> 0) - 'codigo', '{"nome": "Bia Dias", "email": "0b@teste.dev", "cidades": [], "tem_conta": true}', 'mostra quem já tem conta');
select is(admin_representantes() -> 1 ->> 'tem_conta', 'false', 'e quem ainda não tem');
select lives_ok($$ select admin_liberar_representante('0b@teste.dev', 'Bia Dias', '[{"cidade": " Tombos ", "uf": "MG", "x": 1}, {"cidade": "Tombos", "uf": "MG"}]') $$, 'coloca as cidades');
select is(admin_representantes() #> '{0,cidades}', '[{"uf": "MG", "cidade": "Tombos"}]', 'sem repetir e só com o que importa');
select admin_liberar_representante('0b@teste.dev', 'Bia Dias');
select is(jsonb_array_length(admin_representantes() #> '{0,cidades}'), 1, 'mudar só o nome não apaga as cidades');
select throws_ok($$ select admin_liberar_representante('0b@teste.dev', 'Bia', '[]') $$, '22023', null, 'lista vazia não entra');
select throws_ok($$ select admin_liberar_representante('0b@teste.dev', 'Bia', '[{"cidade": "Tombos", "uf": "mg"}]') $$, '22023', null, 'estado errado não entra');
select throws_ok($$ select admin_liberar_representante('0b@teste.dev', 'Bia', '["Tombos"]') $$, '22023', null, 'cidade sem estado não entra');
select admin_liberar_representante('0d@teste.dev', 'Davi', '[{"cidade": "Natividade", "uf": "RJ"}]');
select is(jsonb_array_length(area_do_representante() -> 'cidades'), 2, 'quem opera vê as cidades de todos');
select is(admin_guardar_material('Guia', 'a.pdf'), null, 'material novo');
select is(admin_guardar_material('Lojas', 'b.pdf'), null, 'segundo material');
select is(admin_guardar_material(' Guia ', 'c.pdf'), 'a.pdf', 'mesmo título troca e devolve o antigo');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('material', 'c.pdf') $$, 'quem opera envia o arquivo');

select entrar('0b');
select is(area_do_representante() ->> 'nome', 'Bia Dias', 'liberado, entra na área');
select is(area_do_representante() -> 'cidades', '[{"uf": "MG", "cidade": "Tombos"}]', 'vê só as cidades dele');
select throws_ok($$ select admin_liberar_representante('0b@teste.dev', 'Bia', '[{"cidade": "Santos", "uf": "SP"}]') $$, '42501', null, 'e não muda as próprias cidades');
select is(area_do_representante() #>> '{materiais,0,arquivo}', 'c.pdf', 'na ordem em que entraram');
select is((select count(*)::int from storage.objects where bucket_id = 'material'), 1, 'e abre o arquivo');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('material', 'x.pdf') $$, '42501', null, 'mas não envia');

select entrar('0c');
select is((select count(*)::int from storage.objects where bucket_id = 'material'), 0, 'outra conta não abre o arquivo');
select entrar('0d');
select is(area_do_representante(), null, 'e-mail não confirmado não entra');

select entrar('0a');
select admin_tirar_representante('0d@teste.dev');
select is(jsonb_array_length(admin_representantes()), 1, 'tira da lista');
reset role;
delete from auth.users where id = conta('0b');
select is((select count(*)::int from privado.representantes), 0, 'quem exclui a conta sai da lista');

select * from finish();
rollback;
