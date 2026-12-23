begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(37);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || id, true);
$$;
grant execute on function entrar to authenticated;
create function cnh() returns text language sql as $$
  insert into storage.objects (bucket_id, name) values ('cnh', auth.uid() || '/' || gen_random_uuid() || '.pdf') returning name $$;
grant execute on function cnh to authenticated;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || x)::uuid, x || '@teste.dev'
  from unnest(array['0a', '0b', '0c', '0d', '01', '02', '03']) x;
-- 0a dono, 0b gerente, 0c atendente, 0d de fora. 01 fixo de outra cidade, 02 da cidade, 03 fixo offline.
create temp table u (n int, id uuid);
create temp table c (papel text, token uuid);
create temp table t (id uuid);
grant all on u, c, t to authenticated;

set local role authenticated;
select entrar('0a');
insert into u select 1, id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
insert into u select 2, id from criar_empresa('Pizza Boa Moema', '11999990000', 'Av. Ibirapuera, 200', 'São Paulo', 'SP');
select is((select count(*)::int from perfis), 2, 'o dono vê as duas unidades com um login');
select is((select count(*)::int from equipe where papel = 'dono'), 2, 'e é dono das duas');
select entrar('01');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Ana', '11999990001', 'Osasco', 'SP', 'moto');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
update perfis set online = true where id = auth.uid();
select entrar('02');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Beto', '11999990002', 'São Paulo', 'SP', 'moto');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
update perfis set online = true where id = auth.uid();
select throws_ok($$ insert into perfis (id, tipo, nome, telefone, cidade, uf, endereco)
  values (gen_random_uuid(), 'empresa', 'Falsa', '11999990000', 'São Paulo', 'SP', 'Rua X, 10') $$,
  '42501', null, 'empresa só nasce por criar_empresa');
select throws_ok($$ insert into equipe values ((select id from u where n = 1), auth.uid(), 'dono', 'Intruso') $$,
  '42501', null, 'ninguém se coloca na equipe');
select throws_ok($$ insert into entregadores_fixos values ((select id from u where n = 1), auth.uid()) $$,
  '42501', null, 'nem se torna fixo');
reset role;
update perfis set situacao = 'aprovado';
set local role authenticated;

-- Convites
select entrar('0d');
select throws_ok($$ select criar_convite((select id from u where n = 1), 'gerente') $$, '42501', null, 'de fora não convida');
select entrar('0a');
insert into c select p, criar_convite((select id from u where n = 1), p) from unnest(array['gerente', 'atendente', 'entregador']) p;
select throws_ok($$ select aceitar_convite((select token from c where papel = 'gerente'), 'Eu') $$, 'P0001', null,
  'quem já é da equipe não gasta o convite');
set local role anon;
select is((select ver_convite('00000000-0000-0000-0000-000000000099')), null, 'convite inventado não existe');
set local role authenticated;
select is((select ver_convite(token) ->> 'loja' from c where papel = 'gerente'), 'Pizza Boa', 'o convite mostra a loja');
select entrar('0b');
select lives_ok($$ select aceitar_convite((select token from c where papel = 'gerente'), 'Gil') $$, 'gerente entra');
select entrar('0d');
select throws_ok($$ select aceitar_convite((select token from c where papel = 'gerente'), 'Intruso') $$, 'P0001', null,
  'convite vale uma vez');
select entrar('0c');
select lives_ok($$ select aceitar_convite((select token from c where papel = 'atendente'), 'Teo') $$, 'atendente entra');
select throws_ok($$ select aceitar_convite((select token from c where papel = 'entregador')) $$, '42501', null,
  'convite de entregador pede cadastro de entregador');
select entrar('01');
select lives_ok($$ select aceitar_convite((select token from c where papel = 'entregador')) $$, 'entregador vira fixo');

-- Papéis
select entrar('0a');
insert into lojas (id, slug, categoria, taxa_centavos) select id, 'pizza-boa-' || n, 'Pizza', 500 from u;
insert into produtos (loja_id, nome, categoria, preco_centavos) select id, 'Calabresa', 'Pizzas', 3000 from u;
select entrar('0c');
select is((select count(*)::int from lojas), 1, 'atendente só vê a unidade dele');
select lives_ok($$ update lojas set aberta = true $$, 'atendente abre a loja');
select lives_ok($$ update produtos set disponivel = false $$, 'e marca produto em falta');
select throws_ok($$ update produtos set preco_centavos = 1 $$, '42501', null, 'mas não muda preço');
select throws_ok($$ update lojas set taxa_centavos = 0 $$, '42501', null, 'nem taxa');
select entrar('0b');
select lives_ok($$ update produtos set preco_centavos = 3200, disponivel = true $$, 'gerente muda preço');
select throws_ok($$ update lojas set chave_pix = 'gil@golpe.dev' $$, '42501', null, 'chave Pix é só do dono');
select throws_ok($$ select criar_convite((select id from u where n = 1), 'atendente') $$, '42501', null, 'gerente não monta equipe');
select throws_ok($$ select mudar_papel((select id from u where n = 1), auth.uid(), 'dono') $$, '42501', null, 'nem se promove');

-- Entregadores fixos
select entrar('0c');
insert into t select criar_pedido((select id from u where n = 1), 'Maria', '11988887777', 'Rua X, 10', 'Centro', 'Pizza',
  5000, 800, 'pago', p_so_fixos => true);
select is((select entregadores_online((select id from u where n = 1))), '{"fixos": 1, "todos": 2}'::jsonb, 'loja sabe quem está online');
select throws_ok($$ select criar_pedido((select id from u where n = 2), 'M', '1', 'x', 'y', 'z', 1, 1, 'pago') $$, '42501', null,
  'atendente não cria pedido em outra unidade');
select entrar('02');
select is((select count(*)::int from pedidos), 0, 'quem não é fixo não vê');
select throws_ok($$ select aceitar_pedido((select id from t)) $$, 'P0001', null, 'nem aceita');
select is((select count(*)::int from avisos), 0, 'nem é avisado');
select entrar('01');
select is((select count(*)::int from pedidos), 1, 'fixo vê, mesmo de outra cidade');
select entrar('0b');
select lives_ok($$ select chamar_entregador((select id from t)) $$, 'a loja abre para todos');
select entrar('02');
select lives_ok($$ select aceitar_pedido((select id from t)) $$, 'aí qualquer um da cidade aceita');
select entrar('0d');
select throws_ok($$ select listar_fixos((select id from u where n = 1)) $$, '42501', null, 'de fora não vê os entregadores');

-- Avisos chegam para a equipe toda
reset role;
select is((select count(*)::int from avisos where tipo = 'aceito'), 3, 'dono, gerente e atendente são avisados');
select ok((select bool_and(corpo like 'Pizza Boa. %') from avisos where tipo = 'aceito' and usuario_id::text like '%0a'),
  'quem tem mais de uma unidade vê o nome dela');
set local role authenticated;

-- Saída
select entrar('0a');
select throws_ok($$ select remover_da_equipe((select id from u where n = 1), auth.uid()) $$, 'P0001', null, 'a loja não fica sem dono');
select remover_da_equipe((select id from u where n = 1), '00000000-0000-0000-0000-00000000000c');
select entrar('0c');
select is((select count(*)::int from pedidos) + (select count(*)::int from avisos), 0, 'quem sai perde pedidos e avisos na hora');
select entrar('01');
select remover_fixo((select id from u where n = 1), auth.uid());
select is((select count(*)::int from entregadores_fixos), 0, 'o entregador também pode sair');

select * from finish();
rollback;
