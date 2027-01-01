begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(60);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || id, true);
$$;
grant execute on function entrar to authenticated;
insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-0000-0000-0000000000' || x)::uuid, x || '@teste.dev', now()
  from unnest(array['0a', '0b', 'ad']) x;
insert into privado.administradores values ('00000000-0000-0000-0000-0000000000ad');
create temp table u (id uuid);
grant all on u to authenticated;
create function eu() returns uuid language sql as $$ select id from u $$;
grant execute on function eu to authenticated;
create function hoje() returns date language sql as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;
grant execute on function hoje to authenticated;
-- Faz o tempo passar: puxa para trás o plano pago e a renovação dele.
create function falta(dias integer) returns void language sql security definer as $$
  update faturas set anual_de = (hoje() + dias + 1 - interval '1 year')::date, anual_ate = hoje() + dias
  where anual_de is not null and paga_em is not null;
  update faturas set anual_de = hoje() + dias + 1, anual_ate = (hoje() + dias + 1 + interval '1 year')::date - 1, vence_em = hoje() + dias
  where anual_de is not null and paga_em is null
$$;
grant execute on function falta to authenticated;
create function aberta() returns boolean language sql security definer as $$ select (ver_loja('pizza-boa') ->> 'aberta')::boolean $$;
grant execute on function aberta to authenticated;
create function titulos(quem text, p_tipo text) returns text[] language sql security definer as $$
  select coalesce(array_agg(titulo order by id), '{}') from avisos where usuario_id = ('00000000-0000-0000-0000-0000000000' || quem)::uuid and tipo = p_tipo
$$;
grant execute on function titulos to authenticated;

set local role authenticated;
select entrar('0a');
insert into u select id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
insert into lojas (id, slug, categoria, taxa_centavos) select id, 'pizza-boa', 'Pizza', 700 from u;
insert into produtos (loja_id, nome, categoria, preco_centavos) select id, 'Calabresa', 'Pizzas', 5000 from u;
update lojas set aberta = true;
select is(cobranca_da_loja(eu()) -> 'anual_centavos', '0', 'loja em análise não vê o anual');
select throws_ok($$ select pedir_anual(eu()) $$, 'P0001', null, 'nem consegue pedir');
select throws_ok($$ select admin_salvar_anual(eu(), hoje(), 149900) $$, '42501', null, 'loja não registra plano pago');
select throws_ok($$ select admin_encerrar_anual(eu()) $$, '42501', null, 'nem encerra');
select throws_ok($$ select privado.pagar_fatura(gen_random_uuid()) $$, '42501', null, 'nem dá baixa');

select entrar('ad');
select throws_ok($$ select admin_salvar_anual(eu(), hoje(), 149900) $$, 'P0001', null, 'loja em análise não entra no anual');
select admin_salvar_cobranca(14990, 800, 30, 10, 5, 'izi@teste.dev', 'iziFood', 'São Paulo');
select is((admin_cobranca() ->> 'anual_centavos')::int, 149900, 'quem salva as regras sem falar do anual não muda o valor dele');
select admin_decidir(eu(), 'aprovado');
select is((select (anual ->> 'comeca')::date from admin_perfis() where id = eu()), hoje() + 30, 'a tela sugere começar depois do período grátis');
select throws_ok($$ select admin_salvar_anual(eu(), hoje() - 400, 149900) $$, 'P0001', null, 'período que já acabou não entra');
select throws_ok($$ select admin_salvar_anual(eu(), hoje(), -1) $$, 'P0001', null, 'nem valor negativo');
reset role;
-- A loja já paga por mês há dois meses.
update privado.contratos set cobrar_desde = (date_trunc('month', hoje()) - interval '1 month')::date;
update privado.precos set criado_em = now() - interval '6 months';

-- ------------------------------------------------------------------ recebido por fora
set local role authenticated;
select entrar('ad');
select admin_salvar_anual(eu(), hoje(), 140000, 145000);
select is((select array[anual_de, anual_ate] from faturas where anual_de is not null), null, 'quem administra não lê a tabela direto');
select is((admin_cobranca() -> 'anuais' -> 0 -> 'anual' ->> 'ate')::date, (hoje() + interval '1 year')::date - 1, 'vale 12 meses');
select is((admin_cobranca() -> 'anuais' -> 0 -> 'anual' ->> 'valor_centavos')::int, 145000, 'com a renovação combinada');
select is((admin_cobranca() ->> 'recebido_centavos')::int, 140000, 'e entra no recebido');
select throws_ok($$ select admin_salvar_anual(eu(), hoje() + 10, 149900) $$, 'P0001', null, 'dois anuais não se cruzam');
select is(titulos('0a', 'fatura'), array['Pagamento confirmado', 'Fatura do iziFood'], 'a loja recebe o recibo');
select entrar('0a');
select ok((cobranca_da_loja(eu()) -> 'anual' ->> 'dias')::int between 364 and 365, 'a loja vê quantos dias faltam');
select throws_ok($$ select pedir_anual(eu()) $$, 'P0001', null, 'e não compra outro por cima');
select is((select count(*)::int from faturas where anual_de is null and mensalidade_centavos = 14990), 1, 'o mês passado, antes do anual, continua cobrado');
reset role;
select is(privado.mes_tem_mensalidade(eu(), date_trunc('month', hoje())::date), false, 'o mês em que o anual começa não paga mensalidade');
select is(privado.mes_tem_mensalidade(eu(), (date_trunc('month', hoje()) + interval '5 months')::date), false, 'nem os do meio');

-- ------------------------------------------------------------------ antes de vencer
update faturas set paga_em = now() where anual_de is null;
delete from avisos;
delete from privado.emails;
select falta(31);
select privado.cuidar_das_faturas();
select is((select count(*)::int from faturas where paga_em is null), 0, 'com 31 dias ainda não há renovação');
select falta(30);
select privado.cuidar_das_faturas();
select is((select array[mensalidade_centavos, anual_de - hoje(), vence_em - hoje()] from faturas where paga_em is null), array[145000, 31, 30], 'com 30 dias a renovação aparece, e começa no dia seguinte ao fim');
select is(titulos('0a', 'anual'), array['Seu plano anual vence em 30 dias'], 'e a loja é avisada');
select is((select botao from privado.emails where tipo = 'anual'), 'Renovar o plano', 'por e-mail também');
select falta(20);
select privado.cuidar_das_faturas();
select is(cardinality(titulos('0a', 'anual')), 1, 'dia sem aviso marcado fica quieto');
create function passar(d integer) returns void language plpgsql as $$ begin perform falta(d); perform privado.cuidar_das_faturas(); end $$;
select passar(d) from unnest(array[15, 7, 3, 1, 0]) with ordinality x(d, n) order by n;
select is((titulos('0a', 'anual'))[2:], array['Seu plano anual vence em 15 dias', 'Seu plano anual vence em 7 dias', 'Seu plano anual vence em 3 dias',
  'Seu plano anual vence amanhã', 'Seu plano anual vence hoje'], 'avisa mais perto do fim');
select is(titulos('ad', 'anual_loja'), array['Pizza Boa: plano anual vence em 7 dias'], 'e quem administra sabe uma semana antes');
select ok(aberta(), 'no último dia a loja ainda vende');

-- ------------------------------------------------------------------ depois de vencer
delete from avisos;
select passar(-1);
select ok(not aberta(), 'no dia seguinte a loja fecha');
select is(titulos('0a', 'anual'), array['Seu plano anual venceu'], 'a loja é avisada');
select is(titulos('ad', 'anual_loja'), array['Pizza Boa: plano anual venceu'], 'e quem administra também');
select throws_like($$ insert into pedidos (origem, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento)
  values ('balcao', eu(), 'x', 'x', 'x', 'x', 'x', 0, 'pago') $$, '%plano anual da loja venceu%', 'nem o balcão recebe pedido novo');
select passar(d) from unnest(array[-3, -7, -15, -30]) with ordinality x(d, n) order by n;
select is((titulos('0a', 'anual'))[2:], array['Seu plano anual venceu há 3 dias', 'Seu plano anual venceu há 7 dias', 'Seu plano anual venceu há 15 dias',
  'Seu plano anual venceu há 30 dias'], 'e continua avisando quem não renova');
select is(privado.mes_tem_mensalidade(eu(), (date_trunc('month', hoje()) + interval '1 month')::date), false, 'anual vencido não vira mensalidade');
set local role authenticated;
select entrar('0a');
select ok((cobranca_da_loja(eu()) -> 'anual' ->> 'vencido')::boolean, 'a tela da loja mostra vencido');
select informar_fatura((select id from faturas where paga_em is null));
select ok(aberta(), 'avisar que pagou reabre até conferir');
select entrar('ad');
select admin_decidir_fatura((admin_cobranca() -> 'faturas' -> 0 ->> 'id')::uuid, false);
select ok(not aberta(), 'se o Pix não caiu, fecha de novo');
reset role;

-- Pagou a renovação pelo Mercado Pago, 30 dias atrasada.
set local role authenticated;
select entrar('0a');
select pedir_cobranca_fatura((select id from faturas where paga_em is null));
reset role;
select mp_resultado((select id from privado.cobrancas_pix), 'paga', 'mp1');
select is((select array[anual_de, anual_ate] from faturas where paga_em is not null order by anual_ate desc nulls last limit 1),
  array[hoje(), (hoje() + interval '1 year')::date - 1], 'quem paga atrasado começa a contar do pagamento');
select ok(aberta(), 'e a loja volta na hora');
select ok((titulos('ad', 'fatura_paga'))[1] like 'Plano anual pago: R$ 1450,00%', 'quem administra vê que caiu');
select is((select titulo from avisos where tipo = 'fatura' and usuario_id = '00000000-0000-0000-0000-00000000000a' order by id desc limit 1), 'Pagamento confirmado', 'a loja recebe o recibo');

-- ------------------------------------------------------------------ renovar antes não perde dias
delete from privado.cobrancas_pix;
delete from faturas where anual_de is not null and anual_ate < hoje();
select falta(10);
select privado.preparar_renovacoes();
update privado.contratos set anual_centavos = null;
select privado.preparar_renovacoes();
select is((select mensalidade_centavos from faturas where paga_em is null), 149900, 'mudou o valor, a renovação aberta acompanha');
select privado.pagar_fatura((select id from faturas where paga_em is null));
select is((select anual_de - hoje() from faturas order by anual_ate desc nulls last limit 1), 11, 'renovou antes, começa quando o atual acaba');
select privado.preparar_renovacoes();
select is((select count(*)::int from faturas where paga_em is null), 0, 'e não cobra de novo');

-- ------------------------------------------------------------------ encerrar
set local role authenticated;
select entrar('ad');
select throws_ok($$ select admin_encerrar_anual(eu(), 149901) $$, 'P0001', null, 'não devolve mais do que recebeu');
select admin_encerrar_anual(eu(), 149900);
select is((select (anual ->> 'dias')::int from admin_perfis() where id = eu()), 10, 'primeiro cai a renovação, e o ano atual continua');
select admin_encerrar_anual(eu());
select is((select anual ->> 'ate' from admin_perfis() where id = eu()), null, 'depois o ano atual, e a loja volta a pagar por mês');
select ok(aberta(), 'sem fechar');
select throws_ok($$ select admin_encerrar_anual(eu()) $$, 'P0001', null, 'e não há mais o que encerrar');
reset role;
select is(privado.mes_tem_mensalidade(eu(), date_trunc('month', hoje())::date), hoje() = date_trunc('month', hoje())::date, 'o mês da troca só paga se ela foi no dia 1º');
select is(privado.mes_tem_mensalidade(eu(), (date_trunc('month', hoje()) + interval '1 month')::date), true, 'o seguinte já paga');

-- ------------------------------------------------------------------ a loja compra no app
delete from faturas;
update privado.contratos set mensal_desde = null;
set local role authenticated;
select entrar('0b');
select throws_ok($$ select pedir_anual(eu()) $$, '42501', null, 'só quem é dono pede');
select entrar('0a');
select is(pedir_anual(eu()), pedir_anual(eu()), 'pedir duas vezes não duplica');
select is((cobranca_da_loja(eu()) ->> 'em_atraso')::boolean, false, 'pedir não é dívida');
reset role;
update faturas set paga_em = now() where anual_de is null;
select is(resumo_exclusao() -> 'fecham' -> 0 -> 'deve', 'false', 'nem na hora de excluir a conta');
update faturas set vence_em = hoje() - 60 where anual_de is not null;
select ok(aberta(), 'desistir de pagar não fecha a loja');
select privado.pagar_fatura(id) from faturas where anual_de is not null;
set local role authenticated;
select entrar('0a');
select ok((cobranca_da_loja(eu()) -> 'anual' ->> 'dias')::int between 364 and 365, 'pagou, está no anual');
select entrar('ad');
select admin_salvar_cobranca(14990, 800, 30, 10, 5, 'izi@teste.dev', 'iziFood', 'São Paulo', 0);
select admin_encerrar_anual(eu());
select entrar('0a');
select is(cobranca_da_loja(eu()) -> 'anual_centavos', '0', 'com valor zero o anual some da tela da loja');
select throws_ok($$ select pedir_anual(eu()) $$, 'P0001', null, 'e não dá para pedir');

select * from finish();
rollback;
