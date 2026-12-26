begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(62);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono@d.dev'), ('00000000-0000-0000-0000-0000000000a2', 'atende@d.dev'), ('00000000-0000-0000-0000-0000000000a3', 'outra@d.dev');
insert into public.perfis (id, tipo, nome, telefone, endereco, cidade, uf, situacao) values
  ('00000000-0000-0000-0000-0000000000f1', 'empresa', 'Loja Um', '32999990001', 'Rua A, 1', 'Tombos', 'MG', 'aprovado'),
  ('00000000-0000-0000-0000-0000000000f2', 'empresa', 'Loja Dois', '32999990002', 'Rua B, 2', 'Tombos', 'MG', 'aprovado');
insert into public.equipe (empresa_id, usuario_id, papel, nome) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1', 'dono', 'Dona'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a2', 'atendente', 'Atende'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a3', 'dono', 'Outra');
insert into public.lojas (id, slug, categoria, taxa_centavos, aberta, chave_pix, retirada) values
  ('00000000-0000-0000-0000-0000000000f1', 'loja-um-dia', 'Lanches', 500, true, 'loja@d.dev', true);
insert into public.produtos (id, loja_id, nome, categoria, preco_centavos) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 'Lanche', 'Lanches', 2000),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000f1', 'Suco', 'Bebidas', 700);
insert into public.cupons (loja_id, codigo, tipo, valor, minimo_centavos) values
  ('00000000-0000-0000-0000-0000000000f1', 'DEZ', 'porcento', 10, 0), ('00000000-0000-0000-0000-0000000000f1', 'MENOS25', 'valor', 2500, 2600);

create temp table nomes (nome text primary key, token uuid default gen_random_uuid(), id uuid);
grant all on nomes to anon, authenticated;
create function pg_temp.sou(quem text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', case when quem is null then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || quem)::text end, true);
end $$;
/** Dois lanches, dois sucos e R$ 5 de entrega: R$ 59 sem cupom. */
create function pg_temp.pede(p_nome text, p_pagamento text default 'cartao', p_cupom text default null, p_total integer default 5900, p_retirada boolean default false) returns uuid language plpgsql as $$
declare t uuid;
begin
  perform pg_temp.sou(null);
  insert into nomes (nome) values (p_nome) returning token into t;
  perform public.pedir(t, 'loja-um-dia', '[{"produto_id":"00000000-0000-0000-0000-0000000000d1","quantidade":2,"adicionais":[],"observacao":"sem cebola"},{"produto_id":"00000000-0000-0000-0000-0000000000d2","quantidade":2,"adicionais":[]}]',
    p_total, 'Cliente ' || p_nome, '329888800' || lpad((select count(*) from nomes)::text, 2, '0'), 'Rua C, 3', 'Centro', p_pagamento::public.forma_pagamento, null,
    case when p_pagamento = 'dinheiro' then 10000 end, null, p_retirada, p_cupom);
  update nomes set id = (select pedido_id from public.pedido_links where token = t) where nome = p_nome;
  return (select id from nomes where nome = p_nome);
end $$;
create function pg_temp.ped(p_nome text) returns uuid language sql stable as $$ select id from nomes where nome = p_nome $$;
create function pg_temp.tk(p_nome text) returns uuid language sql stable as $$ select token from nomes where nome = p_nome $$;
create function pg_temp.o(p_nome text) returns public.pedidos language sql stable security definer as $$ select p from public.pedidos p join nomes n on n.id = p.id where n.nome = p_nome $$;
create function pg_temp.cli(p_nome text) returns public.pedidos_cliente language sql stable security definer as $$ select c from public.pedidos_cliente c join nomes n on n.id = c.pedido_id where n.nome = p_nome $$;
create function pg_temp.cob(p_nome text) returns privado.cobrancas_pix language sql stable security definer as $$ select c from privado.cobrancas_pix c join nomes n on n.id = c.pedido_id where n.nome = p_nome order by c.criada_em desc, c.situacao limit 1 $$;
/** [["Suco", 0]] vira o que a tela manda. */
create function pg_temp.fica(p_nome text, p_fica jsonb) returns jsonb language sql stable security definer as $$
  select jsonb_agg(jsonb_build_object('id', i.id, 'quantidade', (f ->> 1)::int)) from jsonb_array_elements(p_fica) f
  join public.pedido_itens i on i.nome = f ->> 0 and i.pedido_id = (select id from nomes where nome = p_nome) $$;
create function pg_temp.loja() returns jsonb language sql stable security definer as $$ select public.ver_loja('loja-um-dia') $$;

-- ---------------------------------------------------------------- pausa
select pg_temp.sou('a2');
select ok(public.pausar_loja('00000000-0000-0000-0000-0000000000f1', 30) between now() + interval '28 minutes' and now() + interval '30 minutes', 'atendente pausa por 30 minutos');
select is(pg_temp.loja() ->> 'aberta', 'false', 'pausada não recebe pedido');
select is(pg_temp.loja() ->> 'pausada', 'true', 'e quem abre a loja sabe que é só uma pausa');
select matches(pg_temp.loja() ->> 'abre', '^(hoje|amanhã) às \d\d:\d\d$', 'com a hora em que volta');
select throws_like($$ select pg_temp.pede('na-pausa') $$, 'A loja está fechada%', 'pedir na pausa não passa');
select ok((select privado.aberta_agora(l, p, now() + interval '31 minutes') from public.lojas l join public.perfis p using (id) where l.slug = 'loja-um-dia'), 'volta sozinha');
select pg_temp.sou('a2');
select is(public.pausar_loja('00000000-0000-0000-0000-0000000000f1'), null, 'voltar antes');
select is(pg_temp.loja() ->> 'aberta', 'true', 'abriu na hora');
select throws_ok($$ select public.pausar_loja('00000000-0000-0000-0000-0000000000f1', 600) $$, 'Escolha uma pausa de até 3 horas.', 'pausa longa é fechar a loja');
select public.pausar_loja('00000000-0000-0000-0000-0000000000f1', 15);
update public.lojas set aberta = false where slug = 'loja-um-dia';
update public.lojas set aberta = true where slug = 'loja-um-dia';
select is((select pausada_ate from public.lojas where slug = 'loja-um-dia'), null, 'fechar e abrir à mão tira a pausa');
select pg_temp.sou('a3');
select throws_like($$ select public.pausar_loja('00000000-0000-0000-0000-0000000000f1', 15) $$, 'Você não tem permissão%', 'outra loja não pausa');
-- Todo dia, das 18h às 23h. 22h50 mais 30 minutos passa da hora de fechar.
select is((select privado.proxima_abertura(l, p) from public.lojas l join public.perfis p using (id) where l.slug = 'loja-um-dia'), null, 'sem horário e sem pausa não promete hora');
select pg_temp.sou(null);
update public.lojas set horarios = (select jsonb_agg('{"abre":"18:00","fecha":"23:00"}'::jsonb) from generate_series(1, 7)), pausada_ate = '2026-12-29 23:20-03' where slug = 'loja-um-dia';
select is((select privado.proxima_abertura(l, p, '2026-12-29 22:50-03') from public.lojas l join public.perfis p using (id) where l.slug = 'loja-um-dia'), 'amanhã às 18:00', 'pausa que passa da hora de fechar: volta no outro dia');
update public.lojas set pausada_ate = '2026-12-29 20:20-03' where slug = 'loja-um-dia';
select is((select privado.proxima_abertura(l, p, '2026-12-29 19:50-03') from public.lojas l join public.perfis p using (id) where l.slug = 'loja-um-dia'), 'hoje às 20:20', 'pausa no meio da noite');
select is((select privado.proxima_abertura(l, p, '2026-12-29 21:00-03') || privado.aberta_agora(l, p, '2026-12-29 21:00-03') from public.lojas l join public.perfis p using (id) where l.slug = 'loja-um-dia'), 'amanhã às 18:00true', 'pausa vencida não conta mais');
update public.lojas set horarios = null, pausada_ate = null where slug = 'loja-um-dia';

-- ---------------------------------------------------------------- previsão
select pg_temp.pede('hora');
select pg_temp.sou('a2');
select throws_ok($$ select public.confirmar_pedido(pg_temp.ped('hora'), 500) $$, 'Escolha um tempo de até 3 horas.', 'tempo sem sentido');
select public.confirmar_pedido(pg_temp.ped('hora'), 40);
select ok((pg_temp.o('hora')).previsto_para between now() + interval '40 minutes' and now() + interval '45 minutes', 'a hora prometida conta do aceite');
select is(extract(epoch from (pg_temp.o('hora')).previsto_para)::bigint % 300, 0::bigint, 'arredondada de 5 em 5 minutos');
select is((public.acompanhar(pg_temp.tk('hora')) ->> 'previsto_para')::timestamptz, (pg_temp.o('hora')).previsto_para, 'quem pediu vê');
select matches(privado.novidade_do_pedido(jsonb_populate_record(pg_temp.o('hora'), '{"confirmado_em":null}'), pg_temp.o('hora')) ->> 'corpo', 'está preparando\. Chega às \d\d:\d\d\.$', 'e lê no aviso do celular');
create temp table antes as select (pg_temp.o('hora')).previsto_para as era;
select public.avisar_atraso(pg_temp.ped('hora'), 20);
select is((pg_temp.o('hora')).previsto_para, (select era from antes) + interval '20 minutes', 'a loja avisa que vai demorar mais 20');
select pg_temp.sou('a3');
select throws_ok($$ select public.avisar_atraso(pg_temp.ped('hora'), 20) $$, 'Este pedido já foi atualizado.', 'outra loja não mexe');
select pg_temp.pede('hora-pix', 'pix');
select pg_temp.sou('a1');
select public.confirmar_pedido(pg_temp.ped('hora-pix'), 30);
select is((pg_temp.o('hora-pix')).previsto_para, null, 'com Pix, só começa a contar depois de pago');
select public.confirmar_pix(pg_temp.ped('hora-pix'));
select ok((pg_temp.o('hora-pix')).previsto_para >= now() + interval '30 minutes', 'pagou, começou');
select pg_temp.pede('sem-hora');
select pg_temp.sou('a1');
select public.confirmar_pedido(pg_temp.ped('sem-hora'));
select is((pg_temp.o('sem-hora')).previsto_para, null, 'o app antigo aceita sem prometer hora');
select throws_ok($$ select public.avisar_atraso(pg_temp.ped('sem-hora'), 10) $$, 'Este pedido já foi atualizado.', 'sem promessa não há atraso');

-- ---------------------------------------------------------------- motivo
select pg_temp.pede('recusa');
select pg_temp.sou('a2');
select throws_ok($$ select public.cancelar_pedido(pg_temp.ped('recusa'), 'mudanca') $$, 'Escolha outro motivo.', 'a loja não usa o motivo de quem pediu');
select throws_ok($$ select public.cancelar_pedido(pg_temp.ped('recusa'), 'qualquer') $$, '23514', null, 'motivo inventado não entra');
select public.cancelar_pedido(pg_temp.ped('recusa'), 'movimento');
select is(public.acompanhar(pg_temp.tk('recusa')) ->> 'motivo', 'movimento', 'quem pediu sabe por quê');
select is(privado.novidade_do_pedido(jsonb_populate_record(pg_temp.o('recusa'), '{"status":"recebido"}'), pg_temp.o('recusa')) ->> 'corpo',
  'A loja está com muito movimento e não daria conta a tempo. Nada foi cobrado.', 'também no aviso do celular');
select public.cancelar_pedido(pg_temp.ped('sem-hora'));
select is((pg_temp.o('sem-hora')).status::text, 'cancelado', 'o app antigo cancela sem motivo');

-- ---------------------------------------------------------------- tirar item, sem pagamento no app
select pg_temp.pede('falta', 'dinheiro');
select pg_temp.sou('a3');
select throws_ok($$ select public.tirar_itens(pg_temp.ped('falta'), pg_temp.fica('falta', '[["Suco", 0]]')) $$, 'Este pedido não pode mais ser mudado.', 'outra loja não mexe nos itens');
select pg_temp.sou('a2');
select throws_ok($$ select public.tirar_itens(pg_temp.ped('falta'), pg_temp.fica('falta', '[["Suco", 3]]')) $$, 'O pedido mudou. Confira os itens de novo.', 'só dá para tirar, nunca pôr');
select throws_ok($$ select public.tirar_itens(pg_temp.ped('falta'), pg_temp.fica('falta', '[["Suco", -1]]')) $$, 'O pedido mudou. Confira os itens de novo.', 'nem ficar negativo');
select throws_ok($$ select public.tirar_itens(pg_temp.ped('falta'), pg_temp.fica('hora-pix', '[["Suco", 0]]')) $$, 'O pedido mudou. Confira os itens de novo.', 'nem mexer no item de outro pedido');
select throws_ok($$ select public.tirar_itens(pg_temp.ped('falta'), pg_temp.fica('falta', '[["Suco", 0], ["Lanche", 0]]')) $$, 'Não sobrou nenhum item. Recuse ou cancele o pedido.', 'tirar tudo é recusar');
select is(public.tirar_itens(pg_temp.ped('falta'), pg_temp.fica('falta', '[["Suco", 0], ["Lanche", 1]]'), true), 2500, 'um lanche a menos e nenhum suco');
select is((pg_temp.cli('falta')).itens, '1x Lanche (sem cebola)', 'a comanda sai certa');
select is((pg_temp.o('falta')).total_centavos || ' ' || (pg_temp.cli('falta')).valor_centavos, '2500 2500', 'o total muda para todo mundo');
select is((pg_temp.o('falta')).tirados, '1x Lanche, 2x Suco', 'fica anotado o que saiu');
select is((select count(*)::int from public.produtos where id in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2') and disponivel), 0, 'e sai do cardápio até a loja voltar');
select is((pg_temp.o('falta')).devolucao_centavos, null, 'nada foi pago, nada volta');
select pg_temp.sou(null);
update public.produtos set disponivel = true;
select public.aceitar_mudanca(pg_temp.tk('falta'));
select public.aceitar_mudanca(pg_temp.tk('falta'));
select is((pg_temp.o('falta')).mudanca_aceita, true, 'quem pediu diz que está bom');
select is((select count(*)::int from public.avisos where pedido_id = pg_temp.ped('falta') and tipo = 'mudanca'), 2, 'a equipe recebe um aviso cada, mesmo com dois toques');

-- Depois do aceite, quem não respondeu ainda pode desistir.
select pg_temp.pede('desiste');
select pg_temp.sou('a1');
select public.confirmar_pedido(pg_temp.ped('desiste'), 30);
select pg_temp.sou(null);
select throws_like($$ select public.cancelar_meu_pedido(pg_temp.tk('desiste')) $$, 'A loja já confirmou%', 'sem mudança, o aceite vale');
select pg_temp.sou('a1');
select public.tirar_itens(pg_temp.ped('desiste'), pg_temp.fica('desiste', '[["Suco", 1]]'));
select pg_temp.sou(null);
select public.cancelar_meu_pedido(pg_temp.tk('desiste'));
select is((pg_temp.o('desiste')).status || ' ' || (pg_temp.o('desiste')).motivo, 'cancelado mudanca', 'com mudança, a pessoa pode desistir');

-- Cupom.
select pg_temp.pede('dez', 'cartao', 'dez', 5360);
select pg_temp.pede('menos', 'cartao', 'menos25', 3400);
select pg_temp.sou('a1');
select is(public.tirar_itens(pg_temp.ped('dez'), pg_temp.fica('dez', '[["Suco", 0]]')), 4100, 'dez por cento do que sobrou');
select is(public.tirar_itens(pg_temp.ped('menos'), pg_temp.fica('menos', '[["Suco", 0]]')), 2000, 'desconto em reais continua inteiro');

-- ---------------------------------------------------------------- tirar item, com pagamento no app
select pg_temp.sou(null);
insert into privado.contas_mp (loja_id, mp_usuario, segredo_id, vence_em) values ('00000000-0000-0000-0000-0000000000f1', '999', gen_random_uuid(), now() + interval '90 days');
select pg_temp.pede('codigo', 'pix');
select pg_temp.sou('a1');
select public.confirmar_pedido(pg_temp.ped('codigo'), 30);
select pg_temp.sou(null);
select public.pedir_cobranca(pg_temp.tk('codigo'));
select public.mp_resultado((pg_temp.cob('codigo')).id, 'esperando', 'MP-1', 'codigo-velho');
select pg_temp.sou('a1');
select public.tirar_itens(pg_temp.ped('codigo'), pg_temp.fica('codigo', '[["Suco", 0]]'));
select pg_temp.sou(null);
select is(public.mp_cobranca((pg_temp.cob('codigo')).id) ->> 'fechar', 'true', 'o código com o valor antigo precisa fechar');
select is(public.pedir_cobranca(pg_temp.tk('codigo')) - 'id', '{"criar": false, "conferir": true, "situacao": "criando"}'::jsonb, 'e ninguém mais recebe esse código');
-- Pagou no último segundo, com o valor antigo.
select public.mp_resultado((pg_temp.cob('codigo')).id, 'paga', 'MP-1');
select is((pg_temp.o('codigo')).mudanca_aceita, true, 'quem paga está de acordo');
select is(public.mp_reservar_parte((pg_temp.cob('codigo')).id), '{"ate": 4500, "tentar": true, "centavos": 1400}'::jsonb, 'a diferença volta');
select is(public.mp_reservar_parte((pg_temp.cob('codigo')).id), '{"ate": 4500, "tentar": false, "centavos": 1400}'::jsonb, 'perguntar logo em seguida não soma nem pede outra devolução');
update privado.cobrancas_pix set devolvendo_desde = now() - interval '4 minutes' where id = (pg_temp.cob('codigo')).id;
select is(public.mp_reservar_parte((pg_temp.cob('codigo')).id) -> 'tentar', 'true'::jsonb, 'minutos depois, pode tentar de novo');
select public.mp_parte_feita((pg_temp.cob('codigo')).id, 4500, true);
select public.mp_parte_feita((pg_temp.cob('codigo')).id, 4500, true);
select is((pg_temp.cob('codigo')).devolvido_centavos || ' ' || (pg_temp.o('codigo')).devolucao_centavos || ' ' || (pg_temp.o('codigo')).devolucao_pela_loja, '1400 1400 false', 'anotado uma vez só');
select is(public.mp_reservar_parte((pg_temp.cob('codigo')).id), null, 'e não falta mais nada');
-- Já pago, falta mais um lanche, e o Mercado Pago não deixa.
select pg_temp.sou('a1');
select public.tirar_itens(pg_temp.ped('codigo'), pg_temp.fica('codigo', '[["Lanche", 1]]'));
select pg_temp.sou(null);
select is(public.mp_reservar_parte((pg_temp.cob('codigo')).id), '{"ate": 2500, "tentar": true, "centavos": 2000}'::jsonb, 'segunda falta: só a parte nova');
select public.mp_parte_feita((pg_temp.cob('codigo')).id, 2500, false);
select is((pg_temp.o('codigo')).devolucao_centavos || ' ' || (pg_temp.o('codigo')).devolucao_pela_loja, '3400 true', 'recusado: a loja devolve');
select is((select count(*)::int from public.avisos where pedido_id = pg_temp.ped('codigo') and titulo like 'Devolva R$ 20,00%'), 1, 'e o dono recebe um aviso');
update public.pedidos set status = 'cancelado' where id = pg_temp.ped('codigo');
select is(public.mp_reservar_parte((pg_temp.cob('codigo')).id), null, 'cancelado: volta tudo de uma vez, não em partes');
-- Pix conferido à mão.
select pg_temp.sou('a1');
select public.tirar_itens(pg_temp.ped('hora-pix'), pg_temp.fica('hora-pix', '[["Suco", 1]]'));
select is((pg_temp.o('hora-pix')).devolucao_centavos || ' ' || (pg_temp.o('hora-pix')).devolucao_pela_loja, '700 true', 'pago na chave da loja: ela devolve');
select throws_ok($$ select public.tirar_itens(pg_temp.ped('recusa'), pg_temp.fica('recusa', '[["Suco", 0]]')) $$, 'Este pedido não pode mais ser mudado.', 'pedido encerrado fica como está');

select * from finish();
rollback;
