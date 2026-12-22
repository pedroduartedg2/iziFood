begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(7);

select is(length(segredos_push() ->> 'segredo'), 72, 'o segredo nasce com o banco');
select is(chave_push(), null, 'sem a primeira chamada ainda não há chave');

set local role service_role;
select is(segredos_push('{"publica": "p1", "privada": "s1"}') -> 'chaves' ->> 'publica', 'p1', 'guarda o primeiro par');
select is(segredos_push('{"publica": "p2", "privada": "s2"}') -> 'chaves' ->> 'publica', 'p1', 'o segundo par não troca o primeiro');

set local role authenticated;
select is(chave_push(), 'p1', 'quem tem login lê a parte pública');
select throws_ok('select segredos_push()', '42501', null, 'e não lê os segredos');
set local role anon;
select throws_ok('select segredos_push()', '42501', null, 'nem quem não tem login');

select * from finish();
rollback;
