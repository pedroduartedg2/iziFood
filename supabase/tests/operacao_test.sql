begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(40);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'loja@teste.dev'),
  ('00000000-0000-0000-0000-000000000001', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@teste.dev');
insert into privado.administradores values ('00000000-0000-0000-0000-0000000000ad');

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || id, true);
$$;
grant execute on function entrar to authenticated;
create function cnh() returns text language sql as $$
  insert into storage.objects (bucket_id, name) values ('cnh', auth.uid() || '/' || gen_random_uuid() || '.pdf') returning name $$;
grant execute on function cnh to authenticated;
-- Empresa com o mesmo id da conta, para os testes ficarem curtos.
create function empresa(nome text, telefone text, cidade text, uf text, endereco text) returns void
language sql security definer as $$
  insert into perfis (id, tipo, nome, telefone, cidade, uf, endereco)
  values (auth.uid(), 'empresa', nome, telefone, cidade, uf, endereco);
  insert into equipe (empresa_id, usuario_id, papel, nome) values (auth.uid(), auth.uid(), 'dono', 'Dono');
$$;
grant execute on function empresa to authenticated;

create function pede(token int, total int, item jsonb, bairro text default 'Centro', pagar forma_pagamento default 'cartao')
returns void language sql as $$
  select pedir(('00000000-0000-0000-0000-0000000000' || token)::uuid, 'pizza-boa',
    jsonb_build_array(item || '{"produto_id": "00000000-0000-0000-0000-0000000000c1", "quantidade": 1}'),
    total, 'Maria', '119888877' || token, 'Rua das Flores, 10', bairro, pagar)
$$;
grant execute on function pede to anon, authenticated;

set local role authenticated;
select entrar('0a');
select empresa('Pizza Boa', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100');
insert into lojas (id, slug, categoria, taxa_centavos) values (auth.uid(), 'pizza-boa', 'Pizza', 700);
insert into produtos (id, loja_id, nome, categoria, preco_centavos, tamanhos, adicionais) values
  ('00000000-0000-0000-0000-0000000000c1', auth.uid(), 'Calabresa', 'Pizzas', 3000,
   '[{"nome": "Média", "preco_centavos": 3000}, {"nome": "Grande", "preco_centavos": 4500}]',
   '[{"nome": "Borda", "preco_centavos": 800}, {"nome": "Bacon", "preco_centavos": 500}]');
update lojas set aberta = true;
select entrar('01');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Ana', '11999990001', 'São Paulo', 'SP', 'moto');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
update perfis set online = true;

-- Aprovação
select throws_ok($$ update perfis set situacao = 'aprovado' $$, '42501', null, 'ninguém se aprova sozinho');
select throws_ok($$ select * from admin_perfis() $$, '42501', null, 'só admin vê os cadastros');
select throws_ok($$ select admin_decidir(auth.uid(), 'aprovado') $$, '42501', null, 'só admin decide');
select is(sou_admin(), false, 'entregador não é admin');
select entrar('0a');
select throws_ok($$ select criar_pedido('00000000-0000-0000-0000-00000000000a', 'Maria', '11988887777', 'Rua X, 10', 'Centro', 'Pizza', 100, 100, 'pago') $$,
  'P0001', 'O cadastro ainda não foi aprovado.', 'loja em análise não cria pedido');
select throws_ok($$ select pede(21, 3700, '{"tamanho": "Média"}') $$, 'P0001', 'A loja está fechada agora.',
  'nem recebe pelo catálogo');
select entrar('ad');
select is(sou_admin(), true, 'admin é admin');
select is((select count(*)::int from admin_perfis() where situacao = 'pendente'), 2, 'admin vê os pendentes');
select admin_decidir('00000000-0000-0000-0000-00000000000a', 'aprovado');
select throws_ok($$ select admin_decidir('00000000-0000-0000-0000-00000000000a', 'aprovado') $$, 'P0001', null, 'não aprova duas vezes');
select entrar('0a');
select is((select titulo from avisos), 'Cadastro aprovado', 'quem foi aprovado é avisado');
create temp table t as
  select criar_pedido('00000000-0000-0000-0000-00000000000a', 'Maria', '11988887777', 'Rua X, 10', 'Centro', 'Pizza', 100, 100, 'pago') as id;
select entrar('01');
select is((select count(*)::int from pedidos), 0, 'entregador em análise não vê pedidos');
select is((select count(*)::int from avisos), 0, 'nem é chamado');
select throws_ok($$ select aceitar_pedido((select id from t)) $$, 'P0001', 'O cadastro ainda não foi aprovado.', 'nem aceita');
select entrar('ad');
select admin_decidir('00000000-0000-0000-0000-000000000001', 'aprovado');
select entrar('01');
select is((select count(*)::int from pedidos), 1, 'aprovado, passa a ver');

-- Tamanhos e adicionais
select throws_ok($$ select pede(21, 3700, '{}') $$, 'P0001', null, 'tamanho é obrigatório');
select throws_ok($$ select pede(21, 3700, '{"tamanho": "Gigante"}') $$, 'P0001', null, 'tamanho precisa existir');
select throws_ok($$ select pede(21, 3700, '{"tamanho": "Média", "adicionais": ["Ouro"]}') $$, 'P0001', null, 'adicional precisa existir');
select throws_ok($$ select pede(21, 4500, '{"tamanho": "Média", "adicionais": ["Borda", "Borda"]}') $$, 'P0001', null, 'adicional não repete');
select lives_ok($$ select pede(21, 6500, '{"tamanho": "Grande", "adicionais": ["Borda", "Bacon"]}') $$, 'soma tamanho, adicionais e taxa');
select is(acompanhar('00000000-0000-0000-0000-000000000021') #>> '{itens,0,opcoes}', 'Grande, Borda, Bacon', 'cliente vê o que escolheu');
select entrar('0a');
select ok(exists (select 1 from pedidos_cliente where itens = '1x Calabresa - Grande, Borda, Bacon'), 'loja também');
select throws_ok($$ update produtos set tamanhos = '[{"nome": "P", "preco_centavos": -1}]' $$, '23514', null, 'preço negativo não entra');
select throws_ok($$ update produtos set adicionais = '[{"nome": "A", "preco_centavos": 1}, {"nome": "a", "preco_centavos": 2}]' $$,
  '23514', null, 'nome repetido não entra');

-- Taxa por bairro
update lojas set bairros = '[{"nome": "Centro", "preco_centavos": 500}, {"nome": "Lapa", "preco_centavos": 1200}]';
select throws_ok($$ select pede(22, 3700, '{"tamanho": "Média"}', 'Moema') $$, 'P0001', 'Esta loja não entrega nesse bairro.', 'bairro fora da área');
select lives_ok($$ select pede(22, 4200, '{"tamanho": "Média"}', 'Lapa') $$, 'cobra a taxa do bairro');
select is((select taxa_centavos from pedidos where destino_bairro = 'Lapa'), 1200, 'e o entregador recebe essa taxa');
select is((select taxa_centavos || ' ' || taxa_varia from listar_lojas()), '500 true', 'lista mostra a menor taxa');

-- Pix
select throws_ok($$ select pede(23, 3500, '{"tamanho": "Média"}', 'Centro', 'pix') $$, 'P0001', null, 'sem chave, sem Pix');
update lojas set chave_pix = 'pizza@boa.dev';
select pede(23, 3500, '{"tamanho": "Média"}', 'Centro', 'pix');
select is(acompanhar('00000000-0000-0000-0000-000000000023') -> 'pix', 'null'::jsonb, 'chave só aparece depois do aceite');
create temp table px as select id from pedidos where pagamento = 'pix';
select confirmar_pedido((select id from px));
select is(acompanhar('00000000-0000-0000-0000-000000000023') #>> '{pix,chave}', 'pizza@boa.dev', 'aceito, cliente vê a chave');
select throws_ok($$ select chamar_entregador((select id from px)) $$, 'P0001', null, 'não chama entregador sem o Pix');
select informar_pix('00000000-0000-0000-0000-000000000023'), informar_pix('00000000-0000-0000-0000-000000000023');
select is((select count(*)::int from avisos where tipo = 'pix_informado'), 1, 'loja avisada uma vez');
select confirmar_pix((select id from px));
select lives_ok($$ select chamar_entregador((select id from px)) $$, 'Pix confirmado libera o entregador');

-- Horário: segunda das 18:00 às 02:00
reset role;
update lojas set horarios = '[null, {"abre": "18:00", "fecha": "02:00"}, null, null, null, null, null]';
create function aberta(quando timestamptz) returns text language sql as $$
  select privado.aberta_agora(l, p, quando) || ' ' || coalesce(privado.proxima_abertura(l, p, quando), '-')
  from lojas l join perfis p using (id) $$;
select is(aberta('2026-12-21 17:59-03'), 'false hoje às 18:00', 'segunda antes de abrir');
select is(aberta('2026-12-21 18:00-03'), 'true segunda às 18:00', 'segunda aberta');
select is(aberta('2026-12-22 01:59-03'), 'true segunda às 18:00', 'terça de madrugada ainda aberta');
select is(aberta('2026-12-22 02:00-03'), 'false segunda às 18:00', 'terça às duas fechou');
select is(aberta('2026-12-20 20:00-03'), 'false amanhã às 18:00', 'domingo avisa que abre amanhã');
select throws_ok($$ update lojas set horarios = '[{"abre": "25:00", "fecha": "02:00"}, null, null, null, null, null, null]' $$,
  '23514', null, 'hora inválida não entra');
update lojas set aberta = false;
select is(aberta('2026-12-21 20:00-03'), 'false -', 'pausada vence o horário');

select * from finish();
rollback;
