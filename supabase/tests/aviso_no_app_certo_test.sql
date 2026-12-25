begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(18);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function ap(n text) returns text language sql immutable as $$ select 'https://fcm.googleapis.com/' || n $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true),
    set_config('role', 'authenticated', true);
$$;
grant execute on function i, ap, entrar to anon, authenticated, service_role;
insert into auth.users (id, email) values (i('0a'), 'a@teste.dev'), (i('0b'), 'b@teste.dev');
-- A mesma pessoa tem loja, entrega e opera o iziFood.
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100');
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, veiculo) values
  (i('0a'), 'entregador', 'aprovado', 'Ana', '11999990001', 'São Paulo', 'SP', 'moto');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Ana');
insert into privado.administradores values (i('0a')) on conflict do nothing;
insert into pedidos (id, origem, status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento)
  values (i('d1'), 'balcao', 'recebido', i('a1'), 'Burger do Zé', '11999990000', 'Rua', 'x', 'Centro', 500, 'cartao');
delete from avisos;

select privado.avisar_equipe(i('a1'), 'novo_pedido', 'da loja', 'x', i('d1'));
insert into avisos (usuario_id, pedido_id, tipo, titulo, corpo) values (i('0a'), i('d1'), 'nova_entrega', 'da entrega', 'x');
insert into avisos (usuario_id, tipo, titulo, corpo) values (i('0a'), 'cadastro', 'do entregador', 'x'), (i('0a'), 'equipe', 'loja saiu', 'x');
select privado.avisar_admins('fatura_paga', 'de quem opera', 'x');
select is((select app from avisos where titulo = 'da loja'), 'loja', 'pedido novo é da loja');
select is((select app from avisos where titulo = 'da entrega'), 'entregador', 'nova entrega é do entregador');
select is((select app from avisos where titulo = 'do entregador'), 'entregador', 'o cadastro do entregador também');
select is((select app from avisos where titulo = 'loja saiu'), 'loja', 'loja encerrada é da loja');
select is((select app from avisos where titulo = 'de quem opera'), 'loja', 'quem opera recebe no app da loja');

create function chega(t text) returns text language sql as $$
  select coalesce(string_agg(replace(d.endpoint, ap(''), ''), ',' order by d.endpoint), '')
  from aparelhos_dos_avisos(array(select id from avisos where titulo = t)) d
$$;

select entrar('0a');
select lives_ok($$ select registrar_dispositivo(ap('velho'), 'k', 'a') $$, 'o app antigo ainda registra');
reset role;
select is(chega('da loja'), 'velho', 'sem o app certo, chega no antigo');
select entrar('0a');
select registrar_dispositivo(ap('cliente'), 'k', 'a', 'cliente'), registrar_dispositivo(ap('entrega'), 'k', 'a', 'entregador');
reset role;
select is(chega('da loja'), 'cliente,velho', 'pedido novo nunca chega no app de entrega');
select is(chega('da entrega'), 'entrega', 'a entrega já vai só no app dela');
select entrar('0a');
select registrar_dispositivo(ap('loja'), 'k', 'a', 'loja'), registrar_dispositivo(ap('loja2'), 'k', 'a', 'loja');
reset role;
select is(chega('da loja'), 'loja,loja2', 'pedido novo vai só nos aparelhos com o app da loja');
select is(chega('de quem opera'), 'loja,loja2', 'o de quem opera também');
select is(chega('da entrega'), 'entrega', 'e a entrega continua no dela');
select entrar('0a');
select registrar_dispositivo(ap('velho'), 'k2', 'a', 'entregador'), registrar_dispositivo(ap('loja'), 'k2', 'a');
reset role;
select is(chega('da entrega'), 'entrega,velho', 'o antigo se identifica quando abre');
select is((select app || p256dh from dispositivos where endpoint = ap('loja')), 'lojak2', 'e não esquece quem é');
select entrar('0b');
select throws_ok($$ select registrar_dispositivo(ap('x'), 'k', 'a', 'outro') $$, '23514', null, 'só os apps que existem');
select throws_ok($$ select * from aparelhos_dos_avisos(array[1]) $$, '42501', null, 'ninguém lê para onde vão os avisos');
set local role anon;
select throws_ok($$ select registrar_dispositivo(ap('x'), 'k', 'a', 'loja') $$, '42501', null, 'sem conta não registra');
set local role service_role;
select lives_ok($$ select * from aparelhos_dos_avisos(array[1]) $$, 'só a função que envia');

select * from finish();
rollback;
