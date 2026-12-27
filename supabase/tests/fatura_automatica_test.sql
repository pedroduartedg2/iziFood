begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(43);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', i(id), 'role', 'authenticated')::text, true),
    set_config('role', 'authenticated', true);
$$;
grant execute on function entrar, i to authenticated, service_role;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', 'ad']) x;
insert into privado.administradores values (i('ad'));
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, chave_pix) values
  (i('a1'), 'burger', 'Lanches', 0, true, 'ze@teste.dev'), (i('b1'), 'outra', 'Pizza', 0, true, null);
update privado.cobranca set tolerancia_dias = 5, dia_vencimento = 10;
insert into privado.precos (mensalidade_centavos, comissao_bps, criado_em) values (11990, 800, now() - interval '3 months');
insert into privado.contratos values
  (i('a1'), (date_trunc('month', privado.hoje()) - interval '1 month')::date), (i('b1'), privado.hoje() + 30);

create function cob() returns privado.cobrancas_pix language sql security definer as $$
  select c.* from privado.cobrancas_pix c order by c.situacao in ('criando', 'esperando') desc, c.criada_em desc, c.mp_id desc nulls last limit 1
$$;
create function fat() returns uuid language sql security definer as $$ select id from faturas limit 1 $$;
create function avisos_de(quem text, titulo text) returns int language sql security definer as $$
  select count(*)::int from avisos where usuario_id = i($1) and avisos.titulo like $2
$$;
grant execute on function cob, fat, avisos_de to authenticated;

-- Fecha sozinha
select privado.cuidar_das_faturas();
select is((select array_agg(empresa_id) from faturas), array[i('a1')], 'fecha sem ninguém abrir a tela, e só de quem já paga');
select is((select total_centavos from faturas), 11990::bigint, 'com a mensalidade');
select is(avisos_de('0a', 'Fatura do iziFood'), 1, 'o dono é avisado');
select is(avisos_de('0b', '%'), 0, 'o atendente não');
select privado.cuidar_das_faturas();
select is((select count(*)::int from faturas), 1, 'rodar de novo não duplica');

-- Lembretes
create function no_dia(atraso int) returns void language sql as $$
  delete from avisos; update faturas set vence_em = privado.hoje() - $1; select privado.cuidar_das_faturas() $$;
select no_dia(-4); select is(avisos_de('0a', '%'), 0, '4 dias antes, nada');
select no_dia(-3); select is(avisos_de('0a', '%vence em 3 dias'), 1, '3 dias antes, lembra');
select no_dia(0); select is(avisos_de('0a', '%vence hoje'), 1, 'no dia, lembra');
select no_dia(3); select is(avisos_de('0a', '%'), 0, 'na tolerância não incomoda');
select no_dia(5); select is(avisos_de('0a', 'Último dia%'), 1, 'no último dia, avisa que vai fechar');
select is(privado.em_atraso(i('a1')), false, 'e ainda está aberta');
select no_dia(6); select is(avisos_de('0a', 'Seu catálogo fechou'), 1, 'no dia seguinte, avisa que fechou');
select is(privado.em_atraso(i('a1')), true, 'e fechou mesmo');
update faturas set informada_em = now();
select no_dia(0); select is(avisos_de('0a', '%'), 0, 'quem disse que pagou não é cobrado');
update faturas set informada_em = null, vence_em = privado.hoje() - 6;

-- Pagar
select entrar('0c');
select throws_ok($$ select pedir_cobranca_fatura(fat()) $$, 'P0001', null, 'outra loja não pede o código');
select entrar('0b');
select throws_ok($$ select pedir_cobranca_fatura(fat()) $$, 'P0001', null, 'nem o atendente');
select throws_ok($$ select mp_fatura_recusada() $$, '42501', null, 'e ninguém de fora avisa os administradores');
reset role; set local role anon;
select throws_ok($$ select pedir_cobranca_fatura(i('a1')) $$, '42501', null, 'nem quem não entrou');
reset role;
select entrar('0a');
select is(pedir_cobranca_fatura(fat()) ->> 'criar', 'true', 'o dono pede, e a função cria');
select is(pedir_cobranca_fatura(fat()) ->> 'criar', 'false', 'sem criar duas vezes');
reset role;
select is(mp_cobranca((cob()).id) - 'id' - 'loja' - 'criada_em', jsonb_build_object('mp_id', null, 'situacao', 'criando', 'centavos', 11990,
  'mp_usuario', 'izifood', 'numero', null, 'fatura', (select to_char(mes, 'MM/YYYY') from faturas), 'vencida', null,
  'fechar', false, 'reservar', false, 'capturar', false, 'devolver', false, 'devolvido', 0, 'credito', false, 'guardar', null, 'guardado', null, 'loja_nome', null), 'a função recebe o que precisa');
select is(privado.tem_cobranca_aberta(i('a1')), false, 'fatura aberta não prende a conta da loja');
select mp_resultado((cob()).id, 'esperando', 'ORD1', 'codigo-1', now() + interval '1 day');
select entrar('0a');
select is(pedir_cobranca_fatura(fat()) ->> 'codigo', 'codigo-1', 'o código aparece');
reset role;
update privado.cobrancas_pix set conferida_em = now() - interval '10 minutes';
select privado.conferir_cobrancas();
select ok((cob()).conferida_em < now() - interval '9 minutes', 'a conferência de 5 em 5 minutos deixa a fatura para depois');
update privado.cobrancas_pix set conferida_em = now() - interval '26 minutes';
select privado.conferir_cobrancas();
select is((cob()).conferida_em, now(), 'mas não esquece dela');
select mp_resultado((cob()).id, 'vencida');
select is((select paga_em from faturas), null, 'código vencido não paga nada');
select entrar('0a');
select is(pedir_cobranca_fatura(fat()) ->> 'criar', 'true', 'e dá para pedir outro');
reset role;
select mp_resultado((cob()).id, 'esperando', 'ORD2', 'codigo-2', now() + interval '1 day');
delete from avisos;
select mp_resultado((mp_cobranca(null, 'ORD2') ->> 'id')::uuid, 'paga', 'ORD2');
select isnt((select paga_em from faturas), null, 'o Pix caiu, a fatura fica paga');
select is(privado.em_atraso(i('a1')), false, 'e o catálogo abre na hora');
select is(avisos_de('ad', 'Fatura paga: R$ 119,90'), 1, 'quem opera sabe');
select is(avisos_de('0a', 'Pagamento confirmado'), 1, 'e o dono também');
select mp_resultado((mp_cobranca(null, 'ORD2') ->> 'id')::uuid, 'paga', 'ORD2');
select is(avisos_de('ad', '%'), 1, 'aviso repetido não conta duas vezes');
select entrar('0a');
select is(pedir_cobranca_fatura(fat()) ->> 'situacao', 'paga', 'fatura paga não gera outro código');
reset role;
select mp_resultado((mp_cobranca(null, 'ORD1') ->> 'id')::uuid, 'paga', 'ORD1');
select is(avisos_de('ad', '%duas vezes'), 1, 'se um código antigo também cair, avisa para devolver');

-- Confirmada à mão com código aberto
update faturas set paga_em = null;
select entrar('0a');
select pedir_cobranca_fatura(fat());
reset role;
select mp_resultado((cob()).id, 'esperando', 'ORD3', 'codigo-3', now() + interval '1 day');
select entrar('ad');
select lives_ok($$ select admin_decidir_fatura(fat(), true) $$, 'dá para confirmar à mão');
reset role;
select is(mp_cobranca(null, 'ORD3') ->> 'fechar', 'true', 'e o código aberto é para fechar');
select mp_resultado((cob()).id, 'cancelada');
select isnt((select paga_em from faturas), null, 'fechar o código não mexe na fatura');

-- Limite e recusa
update faturas set paga_em = null;
insert into privado.cobrancas_pix (fatura_id, loja_id, mp_usuario, centavos, situacao)
  select fat(), i('a1'), 'izifood', 1, 'cancelada' from generate_series(1, 10);
select entrar('0a');
select is(pedir_cobranca_fatura(fat()) ->> 'situacao', 'manual', 'muitas tentativas voltam para a chave Pix');
reset role;
update privado.cobrancas_pix set criada_em = now() - interval '2 days';
select entrar('0a');
select is(pedir_cobranca_fatura(fat()) ->> 'criar', 'true', 'e no outro dia tenta de novo');
reset role;
delete from avisos;
set local role service_role;
select mp_fatura_recusada(); select mp_fatura_recusada();
reset role;
select is(avisos_de('ad', '%parou'), 1, 'conta recusada avisa uma vez por dia');
select throws_ok($$ insert into privado.cobrancas_pix (loja_id, mp_usuario, centavos) values (i('a1'), 'x', 1) $$, '23514', null, 'cobrança é sempre de um pedido ou de uma fatura');
select is((select count(*)::int from cron.job where jobname = 'cuidar-das-faturas'), 1, 'a rotina da manhã está agendada');
delete from faturas;
select is((select count(*)::int from privado.cobrancas_pix), 0, 'sem fatura, sem cobrança');

select * from finish();
rollback;
