begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated, service_role;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Sem Conta', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, chave_pix, retirada) values
  (i('a1'), 'burger', 'Lanches', 0, true, 'ze@teste.dev', true), (i('b1'), 'sem', 'Pizza', 0, true, 'rui@teste.dev', true);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values
  (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2500), (i('c2'), i('b1'), 'Pizza', 'Pizzas', 2500);

create function pede(id text, forma text, antes boolean default true, slug text default 'burger') returns void language sql as $$
  select pedir(p_token => i(id), p_slug => slug, p_total_centavos => 5000, p_nome => 'Maria', p_telefone => '119888877' || id, p_endereco => 'Rua X, 10', p_bairro => 'Centro',
    p_itens => jsonb_build_array(jsonb_build_object('produto_id', i(case slug when 'burger' then 'c1' else 'c2' end), 'quantidade', 2)),
    p_pagamento => forma::forma_pagamento, p_paga_antes => antes)
$$;
create function ped(id text) returns pedidos language sql security definer as $$
  select p.* from pedidos p where p.id = (select pedido_id from pedido_links where token = i($1))
$$;
create function cob(id text) returns privado.cobrancas_pix language sql security definer as $$
  select c.* from privado.cobrancas_pix c where c.pedido_id = (ped($1)).id
  order by c.situacao in ('criando', 'esperando', 'reservada') desc, c.situacao in ('vencida', 'recusada', 'cancelada') limit 1
$$;
create function resultado(id text, situacao text, codigo text default null) returns void language sql security definer as $$
  select mp_resultado((cob($1)).id, $2, 'ORD' || (cob($1)).id, $3)
$$;
create function mp(id text) returns jsonb language sql security definer as $$ select mp_cobranca((cob($1)).id) $$;
create function avisos_de(id text) returns text language sql security definer as $$
  select string_agg(tipo || ': ' || replace(titulo || ' | ' || corpo, 'nº ' || (ped($1)).numero, 'nº N'), E'\n' order by a.id) from avisos a where a.pedido_id = (ped($1)).id
$$;
create function atrasa(id text, tempo interval) returns void language sql security definer as $$ update pedidos set criado_em = criado_em - tempo where id = (ped($1)).id $$;
create function loja_ve(id text) returns integer language sql as $$ select count(*)::int from pedidos p where p.id = (ped($1)).id $$;
create function cuidar(quando timestamptz default now()) returns void language sql security definer as $$ select privado.cuidar_dos_parados($1) $$;
create function novidade(id text, antes jsonb) returns text language sql security definer as $$
  select concat_ws(' | ', n ->> 'titulo', n ->> 'corpo') from privado.novidade_do_pedido(jsonb_populate_record(ped($1), $2), ped($1)) n
$$;
grant execute on all functions in schema public to anon, authenticated;
revoke execute on function mp_resultado, mp_cobranca, mp_sem_codigo, mp_guardar_conta from anon, authenticated;
select ok(mp_guardar_conta(i('a1'), '77', '{"access_token": "A", "refresh_token": "R"}', now() + interval '180 days', 'APP_USR-publica'), 'loja com Mercado Pago');
select entrar('0a');
select ligar_credito(i('a1'), true);
select is(ver_loja('burger') ->> 'pix_automatico', 'true', 'o cardápio diz que o Pix é na hora');
select is(ver_loja('sem') ->> 'pix_automatico', 'false', 'sem Mercado Pago, não');
select throws_ok($$ select mp_sem_codigo(i('a1')) $$, '42501', null, 'ninguém manda para a loja sem pagar');

-- Pix: paga, e só então a loja vê
select entrar('');
select pede('11', 'pix');
select ok((ped('11')).a_pagar, 'nasce esperando o pagamento');
select is(avisos_de('11'), null, 'a loja não é avisada');
select is(acompanhar(i('11')) ->> 'a_pagar', 'true', 'a pessoa vai para o pagamento');
select is(acompanhar(i('11')) -> 'pix' ->> 'automatico', 'true', 'com o código');
select is((acompanhar(i('11')) ->> 'resta_segundos')::int, 1200, 'e 20 minutos');
select is(pedir_cobranca(i('11')) ->> 'criar', 'true', 'a cobrança nasce antes do aceite');
select entrar('0a');
select is(loja_ve('11'), 0, 'a loja não vê o pedido');
select is((select count(*)::int from pedidos_cliente), 0, 'nem os dados de quem pediu');
select is((select count(*)::int from pedido_itens), 0, 'nem os itens');
select throws_ok($$ select confirmar_pedido((ped('11')).id) $$, '23514', null, 'nem aceita, mesmo sabendo o código');
select atrasa('11', '10 minutes');
select resultado('11', 'paga');
select ok(not (ped('11')).a_pagar and (ped('11')).pix_confirmado_em is not null and (ped('11')).pix_automatico, 'caiu: o pedido segue');
select is((ped('11')).criado_em, now(), 'o prazo da loja começa agora');
select is(avisos_de('11'), 'novo_pedido: Novo pedido: R$ 50,00 | Pedido nº N: Maria, Centro. Já está pago.', 'um aviso só, de pedido novo');
select is(loja_ve('11'), 1, 'agora a loja vê');
select is(novidade('11', '{"pix_confirmado_em": null}'), 'Pix recebido | Seu pedido foi para Burger do Zé. A gente avisa quando a loja responder.', 'e quem pagou sabe que falta a resposta');
select is(acompanhar(i('11')) ->> 'pagou_antes', 'true', 'a página sabe a ordem das etapas');
select lives_ok($$ select confirmar_pedido((ped('11')).id, 40) $$, 'a loja aceita');
select ok((ped('11')).previsto_para is not null, 'e já promete a hora');
select is(novidade('11', '{"confirmado_em": null}') like 'Pedido aceito | Burger do Zé está preparando.%', true, 'sem falar em pagar de novo');
select lives_ok($$ select chamar_entregador((ped('11')).id) $$, 'e chama o entregador');

-- Pix: a loja não responde, ou recusa
select entrar('');
select pede('12', 'pix'); select pedir_cobranca(i('12')); select resultado('12', 'paga');
reset role; select set_config('request.jwt.claims', '', true);
select cuidar(now() + interval '16 minutes');
select is((ped('12')).fim_automatico, 'sem_resposta', 'sem resposta, cancela sozinho');
select is(mp('12') ->> 'devolver', 'true', 'e o Pix volta');
select is(novidade('12', '{"status": "recebido"}'), 'A loja não respondeu | Burger do Zé não respondeu a tempo. O Pix volta sozinho para a sua conta.', 'a pessoa sabe do dinheiro');
select entrar(''); select pede('13', 'pix'); select pedir_cobranca(i('13')); select resultado('13', 'paga');
select entrar('0a'); select cancelar_pedido((ped('13')).id, 'movimento');
select is(mp('13') ->> 'devolver', 'true', 'recusado: o Pix volta');

-- Ninguém pagou
select entrar('');
select pede('14', 'pix'); select pedir_cobranca(i('14')); select resultado('14', 'esperando', '000201');
reset role; select set_config('request.jwt.claims', '', true);
select cuidar(now() + interval '19 minutes');
select is((ped('14')).status::text, 'recebido', 'ainda dá tempo');
select cuidar(now() + interval '21 minutes');
select is((ped('14')).fim_automatico, 'sem_pagamento', 'acabou o tempo de pagar');
select is(avisos_de('14'), null, 'a loja nem fica sabendo');
select is(mp('14') ->> 'fechar', 'true', 'o código é fechado');
select entrar('0a');
select is(loja_ve('14'), 0, 'e o pedido não aparece no histórico dela');
select resultado('14', 'paga');
select is(mp('14') ->> 'devolver', 'true', 'pagou no último segundo: volta');
select is(loja_ve('14'), 0, 'e continua fora da loja');

-- Desistir antes de pagar
select entrar('');
select pede('15', 'credito');
select lives_ok($$ select cancelar_meu_pedido(i('15')) $$, 'desiste');
select is(avisos_de('15'), null, 'sem incomodar a loja');

-- Vários pedidos sem pagar não travam a pessoa
select pedir(i('2' || n), 'burger', jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1)), 2500, 'Ana', '11977776666', 'Rua X, 10', 'Centro', 'pix', p_paga_antes => true)
from generate_series(1, 3) n;
select lives_ok($$ select pedir(i('24'), 'burger', jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1)), 2500, 'Ana', '11977776666', 'Rua X, 10', 'Centro', 'dinheiro', p_paga_antes => true) $$, 'quem não terminou de pagar pode pedir de novo');
select ok(not (ped('24')).a_pagar, 'dinheiro vai direto para a loja');

-- Cartão: reserva, e cobra no aceite
select pede('31', 'credito');
select is(acompanhar(i('31')) -> 'cartao' ->> 'chave', 'APP_USR-publica', 'o formulário abre na hora');
select is(pedir_cobranca_cartao(i('31')) ->> 'situacao', 'pronto', 'e aceita o cartão');
select is(pedir_cobranca_cartao(i('31'), true) ->> 'criar', 'true', 'cria a cobrança');
select is(mp('31') ->> 'reservar', 'true', 'que só reserva');
select resultado('31', 'reservada');
select ok((ped('31')).reservado and not (ped('31')).a_pagar and (ped('31')).pix_confirmado_em is not null, 'reservado: o pedido segue');
select is(avisos_de('31'), 'novo_pedido: Novo pedido: R$ 50,00 | Pedido nº N: Maria, Centro. O cartão já foi aprovado.', 'a loja recebe');
select is(novidade('31', '{"pix_confirmado_em": null}') like 'Cartão aprovado | %', true, 'e a pessoa também sabe');
select is(pedir_cobranca_cartao(i('31'), true) ->> 'situacao', 'paga', 'não cobra de novo');
select is(mp('31') ->> 'capturar', 'false', 'antes do aceite, nada é cobrado');
select is(mp('31') ->> 'fechar', 'false', 'nem liberado');
select resultado('31', 'esperando');
select is((cob('31')).situacao, 'reservada', 'aviso atrasado não desfaz a reserva');
select entrar('0a');
select throws_ok($$ select desligar_mercado_pago(i('a1')) $$, 'P0001', null, 'com reserva aberta não desliga a conta');
reset role;
select mp_conta_caiu(i('a1'), '77');
select ok(not mp_guardar_conta(i('a1'), '78', '{"access_token": "B"}', now() + interval '180 days', 'APP_USR-outra'), 'nem troca por outra');
select ok(mp_guardar_conta(i('a1'), '77', '{"access_token": "A"}', now() + interval '180 days', 'APP_USR-publica'), 'mas a mesma, que caiu, volta');
select entrar('0a');
select ligar_credito(i('a1'), true);
select confirmar_pedido((ped('31')).id);
select is(mp('31') ->> 'capturar', 'true', 'aceitou: cobra');
select resultado('31', 'paga');
select ok(not (ped('31')).reservado and (ped('31')).pix_confirmado_em is not null and (ped('31')).pagamento = 'credito', 'cobrado');
select is((select count(*)::int from avisos where pedido_id = (ped('31')).id), 1, 'sem outro aviso para a loja');

-- Recusado: libera a reserva
select entrar(''); select pede('32', 'credito'); select pedir_cobranca_cartao(i('32'), true); select resultado('32', 'reservada');
select entrar('0a'); select cancelar_pedido((ped('32')).id);
select is(mp('32') ->> 'fechar', 'true', 'recusou: libera');
select is(mp('32') ->> 'capturar', 'false', 'e não cobra');
select is(novidade('32', '{"status": "recebido"}'), 'Pedido cancelado | Nada foi cobrado. O valor reservado no cartão é liberado pelo seu banco em alguns dias.', 'a pessoa sabe que não pagou');
select resultado('32', 'cancelada');
select is(avisos_de('32') like '%não foi cobrado%' or avisos_de('32') like '%cobre na%', false, 'sem alarme para a loja');

-- Item em falta depois de reservar: cobra o total e devolve a diferença
select entrar(''); select pede('33', 'credito'); select pedir_cobranca_cartao(i('33'), true); select resultado('33', 'reservada');
select entrar('0a');
select lives_ok($$ select tirar_itens((ped('33')).id, jsonb_build_array(jsonb_build_object('id', (select min(id) from pedido_itens where pedido_id = (ped('33')).id), 'quantidade', 1))) $$, 'faltou um item');
select is(mp('33') ->> 'fechar', 'false', 'a reserva continua');
select confirmar_pedido((ped('33')).id);
select resultado('33', 'paga');
reset role;
select is(mp_reservar_parte((cob('33')).id) ->> 'centavos', '2500', 'cobrado, devolve a diferença');

-- A reserva se perdeu depois do aceite
select entrar(''); select pede('34', 'credito'); select pedir_cobranca_cartao(i('34'), true); select resultado('34', 'reservada');
select entrar('0a'); select confirmar_pedido((ped('34')).id); select resultado('34', 'cancelada');
select ok((ped('34')).pagamento = 'cartao' and (ped('34')).pix_confirmado_em is null and not (ped('34')).reservado, 'vira cobrança na entrega');
select is(avisos_de('34') like '%pix: Pedido nº N: cobre na entrega | O cartão pelo app não passou. Cobre R$ 50,00 na maquininha.', true, 'e a loja sabe');
select lives_ok($$ select chamar_entregador((ped('34')).id) $$, 'o pedido segue');

-- A resposta do banco chega depois de a pessoa desistir
select entrar(''); select pede('35', 'credito'); select pedir_cobranca_cartao(i('35'), true); select cancelar_meu_pedido(i('35')); select resultado('35', 'reservada');
select is((cob('35')).situacao, 'esperando', 'não vira reserva do pedido');
select is(mp('35') ->> 'fechar', 'true', 'e é liberada');
select ok((ped('35')).a_pagar and avisos_de('35') is null, 'a loja não recebe nada');

-- Trocar a forma de pagar antes de o pedido sair
select pede('36', 'credito');
select trocar_pagamento(i('36'), 'pix');
select ok((ped('36')).a_pagar, 'para Pix, continua esperando');
select is(pedir_cobranca(i('36')) ->> 'criar', 'true', 'com o código na hora');
select pede('37', 'credito');
select trocar_pagamento(i('37'), 'cartao');
select is(avisos_de('37'), 'novo_pedido: Novo pedido: R$ 50,00 | Pedido nº N: Maria, Centro.', 'para a maquininha, vai direto para a loja');

-- O Mercado Pago não respondeu: volta ao Pix de antes
select pede('38', 'pix'); select pedir_cobranca(i('38'));
reset role;
select ok(mp_sem_codigo((cob('38')).id), 'sem código, o pedido vai para a loja');
select ok(not mp_sem_codigo((cob('38')).id), 'uma vez só');
select entrar('0a'); select confirmar_pedido((ped('38')).id);
select entrar('');
select isnt(acompanhar(i('38')) -> 'pix', 'null'::jsonb, 'e a pessoa paga depois do aceite');

-- Quem fica como era
select pede('41', 'pix', false);
select ok(not (ped('41')).a_pagar and avisos_de('41') is not null, 'app antigo: a loja recebe na hora');
select pede('42', 'pix', true, 'sem');
select ok(not (ped('42')).a_pagar, 'loja sem Mercado Pago: idem');
select is(acompanhar(i('42')) -> 'pix', 'null'::jsonb, 'e paga depois do aceite');

-- Marcado para muito depois: a loja responde antes de a reserva vencer
reset role;
select is(privado.responde_ate(jsonb_populate_record(ped('31'), jsonb_build_object('reservado', true, 'agendado_para', now() + interval '6 days'))), (ped('31')).criado_em + interval '4 days', 'no máximo 4 dias');
select is(privado.responde_ate(jsonb_populate_record(ped('31'), jsonb_build_object('agendado_para', now() + interval '6 days'))), now() + interval '6 days' - interval '15 minutes', 'sem reserva, até a hora marcada');

-- Guardar o cartão vale já na reserva
insert into auth.users (id, email) values (i('0d'), 'ana@teste.dev');
select entrar('0d'); select pede('51', 'credito'); select pedir_cobranca_cartao(i('51'), true, true); select resultado('51', 'reservada');
reset role;
select mp_guardar_cartao((cob('51')).id, 'CLI', 'CARD', 'master', '4321', 11, 2031, 3);
select entrar('0d');
select is(jsonb_array_length(meus_cartoes()), 1, 'aprovado, o cartão fica guardado');

select * from finish();
rollback;
