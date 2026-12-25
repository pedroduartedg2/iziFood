begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(15);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function lugar(n int, apelido text, extra jsonb default '{}') returns jsonb language sql immutable as $$
  select jsonb_build_object('id', '10000000-0000-0000-0000-00000000000' || n, 'apelido', apelido, 'endereco', 'Rua ' || n || ', 10',
    'bairro', 'Centro', 'cidade', 'tombos-mg', 'complemento', '') || extra $$;
create function guardar(lista jsonb) returns void language sql as $$
  select guardar_entrega('Marina Lopes', '11977776666', 'Rua 1, 10', 'Centro', 'tombos-mg', '', lista) $$;
grant execute on function entrar, conta, lugar, guardar to anon, authenticated;
insert into auth.users (id, email) select conta(x), x || '@teste.dev' from unnest(array['0c', '0d']) x;

set local role authenticated;
select entrar('0c');
select guardar(jsonb_build_array(lugar(1, ' Casa ', '{"ponto": [-20.9080451, -42.0220987], "dono": "x"}'), lugar(2, 'Trabalho')));
select is(jsonb_array_length(minha_entrega() -> 'enderecos'), 2, 'guarda mais de um endereço');
select is(minha_entrega() -> 'enderecos' -> 0 ->> 'apelido', 'Casa', 'com o apelido, sem espaço sobrando');
select is(minha_entrega() -> 'enderecos' -> 0 -> 'ponto', '[-20.90805, -42.02210]', 'e o local, arredondado');
select ok(not (minha_entrega() -> 'enderecos' -> 0 ? 'dono'), 'o que não conhecemos fica de fora');
select ok(not (minha_entrega() -> 'enderecos' -> 1 ? 'ponto'), 'o local é opcional');

select guardar_entrega('Marina Lopes', '11977776666', 'Rua 9, 9', 'Centro', 'tombos-mg', '');
select is(minha_entrega() ->> 'endereco', 'Rua 9, 9', 'o app antigo troca o último usado');
select is(jsonb_array_length(minha_entrega() -> 'enderecos'), 2, 'sem apagar a lista');
select guardar('[]');
select is(minha_entrega() -> 'enderecos', '[]', 'dá para tirar todos');

select throws_ok($$ select guardar('{}') $$, '23514', null, 'só aceita lista');
select throws_ok($$ select guardar(jsonb_build_array(lugar(1, repeat('a', 31)))) $$, '23514', null, 'apelido longo demais');
select throws_ok($$ select guardar(jsonb_build_array(lugar(1, 'Casa', '{"endereco": ""}'))) $$, '23514', null, 'sem a rua não entra');
select throws_ok($$ select guardar(jsonb_build_array(lugar(1, 'Casa', '{"ponto": [-200, 0]}'))) $$, '23514', null, 'local impossível');
select throws_ok($$ select guardar((select jsonb_agg(lugar(1, 'Casa')) from generate_series(1, 51))) $$, '23514', null, 'até 50');

select guardar(jsonb_build_array(lugar(1, 'Casa')));
select entrar('0d');
select is(minha_entrega(), null, 'uma conta não vê os endereços de outra');
set local role anon;
select throws_ok($$ select guardar('[]') $$, '42501', null, 'sem entrar, não guarda');

select * from finish();
rollback;
