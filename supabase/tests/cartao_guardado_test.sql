begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(44);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated, service_role;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0c', '0d']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('b1'), i('0a'), 'dono', 'Zé');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, chave_pix) values
  (i('a1'), 'burger', 'Lanches', 0, true, 'ze@teste.dev'), (i('b1'), 'outra', 'Pizza', 0, true, 'ze@teste.dev');
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values
  (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2500), (i('c2'), i('b1'), 'Pizza', 'Pizzas', 2500);
select mp_guardar_conta(i('a1'), '77', '{"access_token": "A"}', now() + interval '180 days', 'APP_USR-a');
select mp_guardar_conta(i('b1'), '88', '{"access_token": "B"}', now() + interval '180 days', 'APP_USR-b');
update privado.contas_mp set credito_em = now();

create function aceito(id text, slug text default 'burger') returns void language sql security definer as $$
  select pedir(i(id), slug, jsonb_build_array(jsonb_build_object('produto_id', case slug when 'burger' then i('c1') else i('c2') end, 'quantidade', 1)), 2500,
    'Maria', '119888877' || id, 'Rua X, 10', 'Centro', 'credito');
  update pedidos set confirmado_em = now() where id = (select pedido_id from pedido_links where token = i($1));
$$;
create function cob(id text) returns privado.cobrancas_pix language sql security definer as $$
  select c.* from privado.cobrancas_pix c where c.pedido_id = (select pedido_id from pedido_links where token = i($1))
  order by c.situacao in ('criando', 'esperando') desc, c.criada_em desc limit 1
$$;
create function resultado(id text, situacao text) returns void language sql security definer as $$
  select mp_resultado((cob($1)).id, $2, 'ORD' || (cob($1)).id)
$$;
create function guarda(id text, cartao text, final text default '1234', ano int default 2090) returns void language sql security definer as $$
  select mp_guardar_cartao((cob($1)).id, 'CLI', cartao, 'visa', final, 8, ano, 3)
$$;
create function k(cartao text) returns privado.cartoes language sql security definer as $$ select * from privado.cartoes where mp_cartao = $1 $$;
grant execute on function aceito, cob, resultado, guarda, k to anon, authenticated;

-- Permissões
select entrar('');
select throws_ok($$ select meus_cartoes() $$, '42501', null, 'sem conta não há cartões');
select throws_ok($$ select apagar_cartao(i('01')) $$, '42501', null, 'nem o que apagar');
select throws_ok($$ select mp_guardar_cartao(i('01'), 'a', 'b', 'visa', '1234', 1, 2090, 3) $$, '42501', null, 'guardar é só da função');
select throws_ok($$ select mp_cartao_apagar(i('01')) $$, '42501', null, 'ver o que apagar também');
select throws_ok($$ select mp_cartao_apagado(i('01')) $$, '42501', null, 'e dizer que apagou');
select entrar('0c');
select throws_ok($$ select mp_guardar_cartao(i('01'), 'a', 'b', 'visa', '1234', 1, 2090, 3) $$, '42501', null, 'nem com conta');
select throws_ok($$ select * from privado.cartoes $$, '42501', null, 'a tabela não abre');

-- Guardar
select entrar('');
select aceito('11');
select pedir_cobranca_cartao(i('11'), true, true);
select is((cob('11')).guardar_para, null, 'sem conta, o pedido de guardar não vale');
select guarda('11', 'K0');
select is((k('K0')).id, null, 'e nada é guardado');
select resultado('11', 'paga');

select entrar('0c');
select aceito('12');
select pedir_cobranca_cartao(i('12'), true);
select is((cob('12')).guardar_para, null, 'quem não marcou não guarda');
select resultado('12', 'recusada');
select pedir_cobranca_cartao(i('12'), true, true);
reset role;
select is(mp_cobranca((cob('12')).id) ->> 'guardar', '0c@teste.dev', 'a função recebe o e-mail da conta');
select resultado('12', 'esperando');
select guarda('12', 'K1');
select entrar('0c');
select is(meus_cartoes(), '[]', 'em análise, o cartão ainda não vale');
select resultado('12', 'paga');
select is(meus_cartoes() - 0, '[]', 'aprovado: só um');
select is(meus_cartoes() -> 0 #- '{id}', '{"mp": "K1", "bandeira": "visa", "final": "1234", "digitos": 3, "validade": "08/90", "vencido": false, "loja": "Burger do Zé"}', 'com o que a tela precisa');
select entrar('0d');
select is(meus_cartoes(), '[]', 'outra pessoa não vê');
select apagar_cartao((k('K1')).id);
select is((k('K1')).dono, i('0c'), 'nem apaga');

-- Pagar com ele
select aceito('13');
select throws_ok(format('select pedir_cobranca_cartao(i(%L), true, false, %L)', '13', (k('K1')).id), 'P0001', 'Este cartão não está mais guardado. Digite os dados dele.', 'nem paga com ele');
select is((cob('13')).id, null, 'e a tentativa não conta');
select entrar('');
select throws_ok(format('select pedir_cobranca_cartao(i(%L), true, false, %L)', '13', (k('K1')).id), 'P0001', null, 'sem conta também não');
select entrar('0c');
select is(jsonb_array_length(meus_cartoes(i('13'))), 1, 'aparece no pedido da mesma loja');
select aceito('14', 'outra');
select is(meus_cartoes(i('14')), '[]', 'e não no de outra');
select throws_ok(format('select pedir_cobranca_cartao(i(%L), true, false, %L)', '14', (k('K1')).id), 'P0001', null, 'onde também não paga');
select is(pedir_cobranca_cartao(i('13'), true, true, (k('K1')).id) ->> 'criar', 'true', 'paga com o guardado');
select ok((cob('13')).cartao_id = (k('K1')).id and (cob('13')).guardar_para is null, 'sem guardar de novo');
reset role;
select is(mp_cobranca((cob('13')).id) -> 'guardado', '{"cliente": "CLI", "bandeira": "visa"}', 'a função recebe com quem cobrar');
select resultado('13', 'recusada');
select entrar('0c');
select is(jsonb_array_length(meus_cartoes(i('13'))), 1, 'recusado uma vez, continua guardado');

-- Guardar de novo
select pedir_cobranca_cartao(i('13'), true, true);
select guarda('13', 'K1');
select resultado('13', 'recusada');
select is(jsonb_array_length(meus_cartoes()), 1, 'o mesmo código não repete nem some com a recusa');
select pedir_cobranca_cartao(i('13'), true, true);
select guarda('13', 'K2');
select ok((k('K2')).id is not null and (k('K2')).dono is null, 'igual com outro código: sobra um para apagar lá');
select resultado('13', 'paga');
select is(meus_cartoes() -> 0 ->> 'mp', 'K1', 'e fica o primeiro');
select is(jsonb_array_length(meus_cartoes()), 1, 'sozinho');

-- Não aprovado
select aceito('15');
select pedir_cobranca_cartao(i('15'), true, true);
select guarda('15', 'K3', '9999');
select is((k('K3')).dono, i('0c'), 'enquanto o banco não responde, espera');
select resultado('15', 'recusada');
select is((k('K3')).dono, null, 'recusado não fica');
reset role;
select is(mp_cartao_apagar((k('K3')).id) ->> 'cartao', 'K3', 'a função sabe qual apagar');
select is(mp_cartao_apagar((k('K1')).id), null, 'e não mexe em cartão com dono');
select mp_cartao_apagado((k('K1')).id);
select ok((k('K1')).id is not null, 'nem por engano');
select mp_cartao_apagado((k('K3')).id);
select is((k('K3')).id, null, 'apagado lá, some daqui');

-- Vencido e esquecido
select entrar('0c');
select aceito('16');
select pedir_cobranca_cartao(i('16'), true, true);
select guarda('16', 'K4', '5555', 2020);
reset role;
update privado.cartoes set criado_em = now() - interval '2 days' where mp_cartao = 'K4';
select privado.varrer_cartoes();
select is((k('K4')).dono, null, 'o que esperou um dia sem pagamento sai');
update privado.cartoes set vence = current_date where mp_cartao = 'K1';
select entrar('0c');
select is(meus_cartoes(i('16')), '[]', 'vencido não aparece para pagar');
select is(meus_cartoes() -> 0 ->> 'vencido', 'true', 'mas aparece no perfil, para apagar');
select throws_ok(format('select pedir_cobranca_cartao(i(%L), true, false, %L)', '14', (k('K1')).id), 'P0001', null, 'e não paga');

-- Apagar
select apagar_cartao((k('K1')).id);
select is(meus_cartoes(), '[]', 'a pessoa apaga');
select is((k('K1')).dono, null, 'e ele espera sair de lá');
reset role;
update privado.cartoes set dono = i('0c') where mp_cartao = 'K1';
delete from auth.users where id = i('0c');
select ok((k('K1')).id is not null and (k('K1')).dono is null, 'excluir a conta também manda apagar');
delete from privado.contas_mp where loja_id = i('a1');
select is((select count(*)::int from privado.cartoes), 0, 'a loja desligou o Mercado Pago: não sobra nada aqui');

select * from finish();
rollback;
