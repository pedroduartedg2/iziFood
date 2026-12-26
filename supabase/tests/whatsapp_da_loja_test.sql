begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(14);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true),
    set_config('role', 'authenticated', true);
$$;
grant execute on function i, entrar to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'gerente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta) values (i('a1'), 'burger', 'Lanches', 700, true), (i('b1'), 'outra', 'Pizza', 500, true);

select entrar('0a');
select is(whatsapp_da_loja(i('a1')), '{"pedido": null, "conectado": null}'::jsonb, 'começa sem pedido');
select lives_ok($$ select salvar_whatsapp(i('a1'), '11988887777', '{aceito,saiu}', null) $$, 'quem é dono pede');
select is(whatsapp_da_loja(i('a1')) -> 'pedido', '{"numero": "11988887777", "avisos": ["aceito", "saiu"], "passa_das_gratis": false}'::jsonb,
  'guarda as escolhas, e sem dizer nada pausa no fim das grátis');
select lives_ok($$ select salvar_whatsapp(i('a1'), '1133334444', '{entregue}', true) $$, 'muda depois, e aceita fixo');
select is(whatsapp_da_loja(i('a1')) #>> '{pedido,numero}', '1133334444', 'com o número novo');
select throws_ok($$ select salvar_whatsapp(i('a1'), '99', '{aceito}', false) $$, 'Confira o número, com DDD.');
select throws_ok($$ select salvar_whatsapp(i('a1'), '11988887777', '{}', false) $$, 'Deixe pelo menos um aviso ligado.');
select throws_ok($$ select salvar_whatsapp(i('a1'), '11988887777', '{promocao}', false) $$, '23514', null, 'só avisos do pedido');
select throws_ok($$ select whatsapp_da_loja(i('b1')) $$, '42501', null, 'não vê a loja dos outros');
select entrar('0b');
select throws_ok($$ select salvar_whatsapp(i('a1'), '11988887777', '{aceito}', false) $$, '42501', null, 'tem preço, então gerente não liga');
select entrar('0c');
select throws_ok($$ select salvar_whatsapp(i('a1'), null, null, null) $$, '42501', null, 'outra loja não desliga');
select entrar('0a');
select lives_ok($$ select salvar_whatsapp(i('a1'), null, null, null) $$, 'desiste');
select is(whatsapp_da_loja(i('a1')), '{"pedido": null, "conectado": null}'::jsonb, 'e volta ao começo');
reset role;
set local role anon;
select throws_ok($$ select whatsapp_da_loja(i('a1')) $$, '42501', null, 'sem conta não vê');
reset role;
select * from finish();
rollback;
