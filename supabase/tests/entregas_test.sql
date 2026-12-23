begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(41);

-- Pessoas: uma loja, três entregadores (um em outra cidade) e uma segunda loja.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'loja@teste.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'outraloja@teste.dev'),
  ('00000000-0000-0000-0000-000000000001', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-000000000002', 'beto@teste.dev'),
  ('00000000-0000-0000-0000-000000000003', 'caio@teste.dev');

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
create temp table t (pedido uuid);
grant all on t to authenticated;

set local role authenticated;

select entrar('0a');
select empresa('Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100');
select entrar('0b');
select empresa('Outra Loja', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
select entrar('01');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Ana', '11999990001', 'sao paulo ', 'SP', 'moto');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
update perfis set online = true where id = auth.uid();
select entrar('02');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Beto', '11999990002', 'São Paulo', 'SP', 'bicicleta');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
update perfis set online = true where id = auth.uid();
select entrar('03');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Caio', '21999990003', 'Rio de Janeiro', 'RJ', 'moto');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
update perfis set online = true where id = auth.uid();

reset role;
update perfis set situacao = 'aprovado';
set local role authenticated;

-- Perfis
select is((select count(*)::int from perfis), 1, 'cada um só vê o próprio perfil');
select throws_ok($$ update perfis set tipo = 'empresa' where id = auth.uid() $$, '42501', null, 'tipo não muda');
select throws_ok(
  $$ insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo)
     values ('00000000-0000-0000-0000-00000000000f', 'entregador', 'Falso', '11999990001', 'Rio', 'RJ', 'moto') $$,
  '42501', null, 'não cria perfil em nome de outro');
select throws_ok($$ select criar_pedido('00000000-0000-0000-0000-00000000000a', 'Cliente', '11988887777', 'Rua X, 1', 'Centro', 'x', 100, 100, 'pago') $$,
  '42501', null, 'entregador não cria pedido');

-- Criação
select entrar('0a');
insert into t select criar_pedido('00000000-0000-0000-0000-00000000000a', 'Maria', '11988887777', 'Rua das Flores, 10', 'Pinheiros',
  '2x X-Burger', 5000, 850, 'dinheiro', 'Apto 12', 10000, 'Sem cebola');
select is((select status::text from pedidos), 'buscando', 'pedido já nasce chamando entregador');
select ok((select pronto from pedidos), 'e pronto');
select is((select troco_centavos from pedidos_cliente), 10000, 'empresa vê os dados do cliente');
select throws_ok($$ update pedidos set status = 'entregue' $$, '42501', null, 'ninguém escreve direto em pedidos');
select throws_ok($$ select aceitar_pedido((select pedido from t)) $$, '42501', null, 'empresa não aceita entrega');
select entrar('0b');
select is((select count(*)::int from pedidos), 0, 'outra loja não vê o pedido');
select throws_ok($$ select cancelar_pedido((select pedido from t)) $$, 'P0001', null, 'outra loja não cancela');

-- Oferta
select entrar('03');
select is((select count(*)::int from pedidos), 0, 'entregador de outra cidade não vê');
select is((select count(*)::int from avisos), 0, 'nem é avisado');
select throws_ok($$ select aceitar_pedido((select pedido from t)) $$, 'P0001', null, 'nem aceita');
select entrar('01');
select is((select count(*)::int from pedidos), 1, 'mesma cidade com outra grafia vê');
select is((select titulo from avisos), 'Nova entrega: R$ 8,50', 'e é avisado com a taxa');
select is((select count(*)::int from pedidos_cliente), 0, 'sem ver os dados do cliente antes de aceitar');

-- Aceite
select lives_ok($$ select aceitar_pedido((select pedido from t)) $$, 'Ana aceita');
select is((select nome from pedidos_cliente), 'Maria', 'e passa a ver o cliente');
select entrar('02');
select throws_ok($$ select aceitar_pedido((select pedido from t)) $$, 'P0001',
  'Essa entrega não está mais disponível.', 'Beto chega tarde');
select is((select count(*)::int from pedidos), 0, 'e deixa de ver o pedido');
select throws_ok($$ select avancar_entrega((select pedido from t), 'na_loja') $$, 'P0001', null, 'Beto não avança a entrega da Ana');

-- Desistência e nova oferta
select entrar('0a');
select is((select titulo from avisos order by id desc limit 1), 'Ana aceitou a entrega', 'loja avisada do aceite');
select throws_ok($$ select marcar_pronto((select pedido from t)) $$, 'P0001', null, 'na entrega, chamar já é dizer que está pronto');
select entrar('01');
select throws_ok($$ select avancar_entrega((select pedido from t), 'entregue') $$, 'P0001', null, 'não pula etapas');
select desistir_entrega((select pedido from t));
select is((select count(*)::int from avisos where tipo = 'nova_entrega'), 1, 'quem desistiu não é chamado de novo');
select is((select count(*)::int from pedidos_cliente), 0, 'e perde o acesso ao cliente');
select entrar('0a');
select is((select tipo from avisos order by id desc limit 1), 'desistencia', 'loja avisada da desistência');
select entrar('02');
select is((select count(*)::int from avisos where tipo = 'nova_entrega'), 2, 'Beto é chamado de novo');

-- Entrega completa
select aceitar_pedido((select pedido from t));
select avancar_entrega((select pedido from t), 'na_loja');
select avancar_entrega((select pedido from t), 'coletado');
select throws_ok($$ select desistir_entrega((select pedido from t)) $$, 'P0001', null, 'não desiste depois da coleta');
select entrar('0a');
select throws_ok($$ select cancelar_pedido((select pedido from t)) $$, 'P0001', null, 'loja não cancela depois da coleta');
select entrar('02');
select avancar_entrega((select pedido from t), 'entregue');
select is((select count(*)::int from pedidos_cliente), 0, 'dados do cliente somem ao concluir');
select is((select status::text from pedidos), 'entregue', 'a entrega fica no histórico');
select entrar('0a');
select results_eq(
  $$ select tipo from avisos order by id $$,
  $$ values ('aceito'), ('desistencia'), ('aceito'), ('na_loja'), ('coletado'), ('entregue') $$,
  'loja recebeu todos os avisos na ordem');

-- Cancelamento
truncate t;
insert into t select criar_pedido('00000000-0000-0000-0000-00000000000a', 'João', '11988887777', 'Rua Y, 20', 'Lapa', 'Pizza', 4000, 700, 'pago',
  p_chamar_agora => false);
select entrar('01');
select is((select count(*)::int from pedidos where id = (select pedido from t)), 0, 'pedido não chamado fica invisível');
select entrar('0a');
select ok(not (select pronto from pedidos where id = (select pedido from t)), 'e ainda não está pronto');
select chamar_entregador((select pedido from t));
select ok((select pronto from pedidos where id = (select pedido from t)), 'chamar marca como pronto');
select entrar('01');
select aceitar_pedido((select pedido from t));
select entrar('0a');
select cancelar_pedido((select pedido from t));
select entrar('01');
select is((select tipo from avisos order by id desc limit 1), 'cancelado', 'entregador avisado do cancelamento');

-- Aparelhos
reset role;
select throws_ok($$ update pedidos set status = 'buscando', pronto = false where id = (select pedido from t) $$, '23514', null,
  'o banco não deixa chamar sem estar pronto');
select entrar('01');
select throws_ok($$ select registrar_dispositivo('https://interno.exemplo/x', 'a', 'b') $$, '23514', null,
  'só aceita serviços de push conhecidos');

reset role;
set local role anon;
select throws_ok($$ select * from pedidos $$, '42501', null, 'sem login não vê nada');

reset role;
select * from finish();
rollback;
