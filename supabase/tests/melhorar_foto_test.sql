begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(15);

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
select throws_ok($$ select reservar_melhoria(i('a1')) $$, 'P0001', 'A melhoria de fotos está desligada agora.', 'sem modelo escolhido, desligada');
reset role;
insert into privado.configuracao values ('modelo_foto', 'modelo-de-teste');
select entrar('0b');
select throws_ok($$ select reservar_melhoria(i('a1')) $$, '42501', null, 'atendente não melhora');
select entrar('0c');
select throws_ok($$ select reservar_melhoria(i('a1')) $$, '42501', null, 'nem outra loja');
select entrar('0a');
select is(reservar_melhoria(i('a1')) - 'id', '{"modelo": "modelo-de-teste", "restam": 39}'::jsonb, 'dono melhora, com o modelo do banco, e sabe quantas restam');
select throws_ok($$ select terminar_melhoria(gen_random_uuid(), true, 1, 1) $$, '42501', null, 'só o servidor anota o fim');
select is((select count(*)::int from generate_series(1, 19) where reservar_melhoria(i('a1')) is not null), 19, 'até 20 seguidas');
select throws_like($$ select reservar_melhoria(i('a1')) $$, 'Foram muitas fotos seguidas%', 'depois, uma pausa');
reset role;
update privado.fotos_melhoradas set criado_em = now() - interval '2 days';
insert into privado.fotos_melhoradas (loja_id, criado_em) select i('a1'), now() - interval '2 days' from generate_series(1, 19);
select entrar('0a');
select is((reservar_melhoria(i('a1')) ->> 'restam')::int, 0, 'a última das 40');
select throws_like($$ select reservar_melhoria(i('a1')) $$, 'Você já melhorou 40 fotos%', 'e o limite de 30 dias');
select entrar('0c');
select lives_ok($$ select reservar_melhoria(i('b1')) $$, 'outra loja tem o limite dela');
reset role;
select terminar_melhoria(id, false, 0, 0) from privado.fotos_melhoradas where loja_id = i('a1') limit 1;
select entrar('0a');
select lives_ok($$ select reservar_melhoria(i('a1')) $$, 'a que falhou não desconta');
reset role;
insert into privado.configuracao values ('limite_fotos', '41');
select entrar('0a');
select is((reservar_melhoria(i('a1')) ->> 'restam')::int, 0, 'o limite muda pelo banco');
reset role;
insert into privado.fotos_melhoradas (loja_id) select i('b1') from generate_series(1, 300);
update privado.fotos_melhoradas set criado_em = now() - interval '2 hours' where loja_id = i('b1');
update privado.fotos_melhoradas set pronta = false where loja_id = i('b1');
select entrar('0c');
select throws_like($$ select reservar_melhoria(i('b1')) $$, 'Muita gente%', 'e há um limite para todo o iziFood');
reset role;
update privado.fotos_melhoradas set criado_em = now() - interval '31 days';
select entrar('0a');
select is((reservar_melhoria(i('a1')) ->> 'restam')::int, 40, 'depois de 30 dias volta');
select throws_ok($$ select * from privado.fotos_melhoradas $$, '42501', null, 'ninguém lê a anotação');

select * from finish();
rollback;
