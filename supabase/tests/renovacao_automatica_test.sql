begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(62);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', i(id), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
grant execute on function entrar, i to authenticated, service_role;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', 'ad']) x;
insert into privado.administradores values (i('ad'));
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Anual', '11999990009', 'São Paulo', 'SP', 'Rua B, 200'),
  (i('c1'), 'empresa', 'aprovado', 'Modelo', '11999990008', 'São Paulo', 'SP', 'Rua C, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'gerente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui'), (i('c1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, demonstracao) values
  (i('a1'), 'burger', 'Lanches', 0, true, false), (i('b1'), 'anual', 'Pizza', 0, true, false), (i('c1'), 'modelo', 'Pizza', 0, true, true);
update privado.cobranca set tolerancia_dias = 5, dia_vencimento = 10, anual_centavos = 149900;
insert into privado.precos (mensalidade_centavos, comissao_bps, criado_em) values (14990, 800, now() - interval '2 years');
insert into privado.contratos (empresa_id, cobrar_desde) values
  (i('a1'), (date_trunc('month', privado.hoje()) - interval '1 month')::date), (i('b1'), privado.hoje() - 200), (i('c1'), privado.hoje() - 90);
insert into faturas (empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em, anual_de, anual_ate, paga_em)
values (i('b1'), date_trunc('month', privado.hoje())::date, 0, 0, 0, 149900, privado.hoje(), privado.hoje() - 200, privado.hoje() + 164, now());

create function ren(loja text) returns privado.renovacoes language sql security definer as $$
  select r.* from privado.renovacoes r where r.empresa_id = i(loja) order by r.criada_em desc, r.situacao = 'encerrada' limit 1 $$;
create function avisos_de(quem text, titulo text) returns int language sql security definer as $$
  select count(*)::int from avisos where usuario_id = i($1) and avisos.titulo like $2 $$;
create function cartao(loja text) returns jsonb language sql as $$ select cobranca_da_loja(i(loja)) -> 'cartao' $$;
grant execute on function ren, avisos_de, cartao to authenticated, service_role;

-- ------------------------------------------------------------------ ligar
select is(privado.primeira_cobranca(i('a1')) > privado.hoje(), true, 'a primeira cobrança nunca é hoje');
select entrar('0b');
select throws_ok($$ select ligar_renovacao(i('a1')) $$, '42501', null, 'gerente não cadastra cartão');
select throws_ok($$ select desligar_renovacao(i('a1')) $$, '42501', null, 'nem desliga');
select entrar('0a');
select throws_ok($$ select renovacao_ver(i('a1')) $$, '42501', null, 'quem é dono não fala pela função pix');
select throws_ok($$ select renovacao_debito(i('a1'), 'x', 'paga', 1, 'x') $$, '42501', null, 'nem diz que pagou');
select throws_ok($$ select renovacao_marcar(i('a1'), 'x', null, 1, '{}') $$, '42501', null, 'nem que está ligada');
select is(cartao('a1') ->> 'situacao', 'desligada', 'começa desligada');
select ok((cartao('a1') ->> 'em')::date > privado_hoje.d, 'e mostra quando seria a primeira') from (select (now() at time zone 'America/Sao_Paulo')::date as d) privado_hoje;
select lives_ok($$ select ligar_renovacao(i('a1')) $$, 'o dono cadastra');
select is(cartao('a1') ->> 'situacao', 'ligando', 'fica conferindo até o Mercado Pago responder');
select throws_ok($$ select ligar_renovacao(i('a1')) $$, 'P0001', null, 'e não aceita outro no meio');
select entrar('0c');
select throws_ok($$ select ligar_renovacao(i('c1')) $$, 'P0001', null, 'loja de demonstração não cadastra');
select is(cartao('c1'), 'null', 'nem vê a opção');
reset role;
select is((renovacao_ver((ren('a1')).id) ->> 'inicial')::int, 14990, 'nasce com o que a loja deve');

set local role service_role;
select renovacao_encerrar((ren('a1')).id);
select is(avisos_de('0a', '%renovação automática%'), 0, 'cartão recusado no cadastro não manda aviso');
select entrar('0a');
select ligar_renovacao(i('a1'));
reset role;
create table atual as select (ren('a1')).id as id;
grant select on atual to service_role;
create function marcar(d date default null) returns void language sql security definer as $$
  select renovacao_marcar(a.id, coalesce((select mp_id from privado.renovacoes where id = a.id), 'sub1'), d, (v ->> 'centavos')::int, array(select jsonb_array_elements_text(v -> 'faturas'))::uuid[], '1234')
  from atual a cross join lateral renovacao_ver(a.id) v $$;
select marcar(privado.hoje() + 3);
select is((ren('a1')).situacao, 'ativa', 'o Mercado Pago aceitou: ligada');
select is((ren('a1')).centavos, 14990, 'com o valor em aberto');
select is(avisos_de('0a', 'Renovação automática ligada'), 1, 'e o dono recebe a confirmação');
select entrar('0a');
select is(cartao('a1') - 'faturas', jsonb_build_object('situacao', 'ligada', 'final', '1234', 'centavos', 14990, 'em', (now() at time zone 'America/Sao_Paulo')::date + 3), 'a tela mostra cartão, valor e dia');
select is(ligar_renovacao(i('a1')), (select (ren('a1')).id), 'cadastrar de novo troca o cartão, sem criar outra');
reset role;

-- ------------------------------------------------------------------ avisos
delete from avisos;
update faturas set vence_em = privado.hoje() + 3 where empresa_id = i('a1');
select privado.cuidar_das_faturas();
select is(avisos_de('0a', 'Cobrança no cartão em 3 dias'), 1, 'avisa 3 dias antes de cobrar');
select is(avisos_de('0a', 'A fatura do iziFood vence%'), 0, 'e não pede para pagar o que o cartão paga');
select is((select privado.cartao_paga_em(id) from faturas where empresa_id = i('a1')), privado.hoje() + 3, 'a administração vê o dia');

-- ------------------------------------------------------------------ cobrou
set local role service_role;
select renovacao_debito(id, 'd1', 'recusada', 14990, 'p1') from atual;
select renovacao_debito(id, 'd1', 'recusada', 14990, 'p2') from atual;
reset role;
select is(avisos_de('0a', 'O cartão não passou'), 1, 'recusou: avisa uma vez só');
select entrar('0a');
select is(cartao('a1') ->> 'situacao', 'recusada', 'e a tela mostra');
reset role;
delete from avisos;
select privado.cuidar_das_faturas();
select is(avisos_de('0a', 'A fatura do iziFood vence em 3 dias'), 1, 'com o cartão recusado, volta a pedir o pagamento');
select renovacao_trocar(id, '9876') from atual;
select entrar('0a');
select is(cartao('a1') ->> 'situacao', 'ligada', 'cartão novo limpa a recusa');
select is(cartao('a1') ->> 'final', '9876', 'e mostra o número novo');
reset role;
delete from avisos;
select renovacao_debito(id, 'd1', 'paga', 14990, 'p3') from atual;
select is((select count(*)::int from faturas where empresa_id = i('a1') and paga_em is null), 0, 'passou na outra tentativa: fatura paga sozinha');
select is(avisos_de('0a', 'Pagamento confirmado'), 1, 'com recibo');
select is(avisos_de('ad', 'Fatura paga: R$ 149,90'), 1, 'e a administração fica sabendo');
select renovacao_debito(id, 'd1', 'paga', 14990, 'p3') from atual;
select is(avisos_de('0a', 'Pagamento confirmado'), 1, 'a mesma cobrança não conta duas vezes');
select is(jsonb_array_length(renovacao_ver(id) -> 'devolver'), 0, 'nada a devolver') from atual;

-- ------------------------------------------------------------------ nada em aberto
select is((renovacao_ver(id) ->> 'pausar')::boolean, true, 'sem nada em aberto, pausa perto do dia') from atual;
update privado.renovacoes set dia = privado.hoje() + 20 where id = (select id from atual);
select is((renovacao_ver(id) ->> 'pausar')::boolean, false, 'e não o mês todo') from atual;
select renovacao_debito(id, 'd2', 'paga', 14990, 'p4') from atual;
select is(renovacao_ver(id) -> 'devolver', '[{"id": "d2", "pagamento": "p4", "centavos": 14990}]', 'cobrou sem nada em aberto: volta tudo') from atual;
select renovacao_devolvida('d2');
select is(avisos_de('0a', 'Devolvemos R$ 149,90'), 1, 'e a loja é avisada');
select is(jsonb_array_length(renovacao_ver(id) -> 'devolver'), 0, 'uma vez só') from atual;

-- Pagou com Pix antes, e o cartão também foi cobrado com duas faturas.
insert into faturas (id, empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em) values
  (i('f1'), i('a1'), '2020-01-01', 1, 10000, 800, 14990, privado.hoje() + 9), (i('f2'), i('a1'), '2020-02-01', 0, 0, 0, 14990, privado.hoje() + 9);
select marcar();
select is((ren('a1')).centavos, 30780, 'a próxima cobrança soma o que estiver em aberto');
update faturas set paga_em = now() where id = i('f1');
select renovacao_debito(id, 'd3', 'paga', 30780, 'p5') from atual;
select ok((select paga_em is not null from faturas where id = i('f2')), 'paga a que faltava');
select is((select devolver_centavos from privado.debitos where mp_id = 'd3'), 15790, 'e devolve a que já estava paga');
select renovacao_devolvida('d3');

-- A rotina
create function chamou() returns int language sql security definer as $$ select count(*)::int from net.chamadas where body ? 'renovacoes' $$;
select vault.create_secret('http://x/enviar-push', 'push_url') where not exists (select 1 from vault.decrypted_secrets where name = 'push_url');
create temp table base as select chamou() as n;
update privado.renovacoes set conferida_em = now() - interval '2 hours';
select privado.conferir_renovacoes();
select is(chamou() - n, 0, 'longe da cobrança, não incomoda o Mercado Pago') from base;
insert into faturas (empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em) values (i('a1'), '2020-03-01', 0, 0, 0, 5000, privado.hoje() + 9);
select privado.conferir_renovacoes();
select is(chamou() - n, 1, 'fatura nova: acerta o valor lá') from base;
select privado.conferir_renovacoes();
select is(chamou() - n, 1, 'sem repetir antes da resposta') from base;

-- ------------------------------------------------------------------ plano anual
select entrar('0c');
select ligar_renovacao(i('b1'));
reset role;
update atual set id = (ren('b1')).id;
select is((renovacao_ver(id) ->> 'inicial')::int, 100, 'com o ano pago, a assinatura nasce sem a mensalidade') from atual;
update privado.renovacoes set mp_id = 'sub2', situacao = 'ativa', final = '5555', dia = privado.hoje() + 7 where id = (select id from atual);
create function falta(dias int) returns void language sql as $$
  update faturas set anual_ate = privado.hoje() + dias where empresa_id = i('b1') and paga_em is not null;
  delete from faturas where empresa_id = i('b1') and paga_em is null;
  delete from avisos; select privado.cuidar_das_faturas() $$;
select falta(41);
select is((select count(*)::int from faturas where empresa_id = i('b1') and paga_em is null), 0, 'com 41 dias ainda não há renovação');
select falta(40);
select is((select count(*)::int from faturas where empresa_id = i('b1') and paga_em is null), 1, 'com cartão, ela nasce 40 dias antes');
select is((renovacao_ver(id) ->> 'centavos')::int, 0, 'mas espera a última cobrança antes do fim') from atual;
select falta(30);
select is((renovacao_ver(id) ->> 'centavos')::int, 149900, 'que é esta') from atual;
select is(avisos_de('0c', 'Cobrança no cartão em 7 dias'), 1, 'no anual, avisa 7 dias antes');
select is(avisos_de('0c', 'Seu plano anual vence%'), 0, 'sem pedir para renovar');
select marcar(privado.hoje());
select renovacao_debito(id, 'd4', 'paga', 149900, 'p6') from atual;
select is((select anual_ate - privado.hoje() from privado.plano_anual(i('b1'))), (privado.hoje() + 31 + interval '1 year')::date - 1 - privado.hoje(), 'cobrou: mais 12 meses depois dos atuais');
select is(avisos_de('ad', 'Plano anual pago: R$ 1499,00'), 1, 'a administração vê que renovou');

-- Desligou, mas a cobrança do ano já tinha saído.
delete from faturas where empresa_id = i('b1') and anual_de > privado.hoje();
select falta(20);
select marcar(privado.hoje() + 5);
select entrar('0c');
select desligar_renovacao(i('b1'));
select is(cartao('b1') ->> 'situacao', 'desligada', 'desliga na hora');
reset role;
select is((ren('b1')).situacao, 'cancelando', 'e o cancelamento vai para o Mercado Pago');
select renovacao_debito(id, 'd5', 'paga', 149900, 'p7') from atual;
select is((select devolver_centavos from privado.debitos where mp_id = 'd5'), 149900, 'quem desligou não renova o ano: volta tudo');
select renovacao_encerrar(id) from atual;
select is(avisos_de('0c', 'A renovação automática parou'), 0, 'quem desligou não recebe aviso de que parou');
delete from avisos;
select falta(15);
select is(avisos_de('0c', 'Seu plano anual vence em 15 dias'), 1, 'e volta a receber os lembretes');

-- ------------------------------------------------------------------ parou sozinha, loja encerrada, tentativas
select renovacao_encerrar((ren('a1')).id);
select is(avisos_de('0a', 'A renovação automática parou'), 1, 'o Mercado Pago cancelou: a loja é avisada');
select entrar('0a');
select ligar_renovacao(i('a1'));
reset role;
update privado.renovacoes set situacao = 'ativa', mp_id = 'sub3' where id = (ren('a1')).id;
update perfis set situacao = 'encerrado' where id = i('a1');
select is((select situacao from privado.renovacoes where mp_id = 'sub3'), 'cancelando', 'loja encerrada cancela a assinatura');
update perfis set situacao = 'aprovado' where id = i('a1');
update privado.renovacoes set situacao = 'encerrada';
insert into privado.renovacoes (empresa_id, dia, situacao) select i('a1'), privado.hoje(), 'encerrada' from generate_series(1, 5);
select entrar('0a');
select throws_like($$ select ligar_renovacao(i('a1')) $$, '%muitas tentativas%', 'muitos cartões no mesmo dia: para');
reset role;
delete from faturas where empresa_id = i('c1');
delete from perfis where id = i('c1');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'privado'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')), 'nenhuma função interna ficou aberta');

select * from finish();
rollback;
