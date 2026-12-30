begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(51);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', '0d', '01']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco, veiculo, placa) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100', null, null),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200', null, null),
  (i('01'), 'entregador', 'aprovado', 'Ana Souza', '11999990001', 'São Paulo', 'SP', null, 'bicicleta', null);
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, bairros, chave_pix) values
  (i('a1'), 'burger', 'Lanches', 700, true, '[{"nome": "Centro", "preco_centavos": 700}]', '52998224725'),
  (i('b1'), 'outra', 'Pizza', 500, true, '[]', null);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values
  (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2505), (i('c2'), i('b1'), 'Pizza', 'Pizzas', 4000);
insert into privado.contratos (empresa_id, cobrar_desde) values (i('a1'), '2020-01-01') on conflict (empresa_id) do update set cobrar_desde = excluded.cobrar_desde;
insert into privado.precos (empresa_id, mensalidade_centavos, comissao_bps) values (i('a1'), 0, 1000);

-- Aqui todo pedido do cardápio veio da lista do iziFood, que é o que paga comissão.
create function veio_da_lista() returns trigger language plpgsql security definer as $$
begin
  insert into privado.origem_do_pedido (pedido_id, loja_id, fonte) values (new.id, new.empresa_id, 'izifood');
  return null;
end $$;
create trigger veio_da_lista after insert on pedidos for each row when (new.origem = 'catalogo') execute function veio_da_lista();

create function pede(token text, total int, quando text default null, cupom text default null, fone text default '11988887777',
  retirada boolean default true, pagar forma_pagamento default 'cartao') returns void language sql as $$
  select pedir(p_token => i(token), p_slug => 'burger', p_itens => jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 2)),
    p_total_centavos => total, p_nome => 'Maria', p_telefone => fone,
    p_endereco => case when not retirada then 'Rua das Flores, 10' end, p_bairro => case when not retirada then 'Centro' end,
    p_pagamento => pagar, p_retirada => retirada, p_cupom => cupom, p_agendado => quando::timestamp)
$$;
create function ped(qual text) returns uuid language sql security definer as $$ select pedido_id from pedido_links where token = i(qual) $$;
-- Entrega no balcão, sem passar pelas telas. Cada pedido um minuto depois do outro.
create function entrega(qual text) returns void language sql security definer as $$
  update pedidos set status = 'entregue', confirmado_em = now(), atualizado_em = now() + interval '1 minute' * numero where id = ped(qual)
$$;
create function vaga(n int) returns text language sql security definer as $$
  select v::text from (select distinct v from lojas l, perfis p, privado.vagas(l, p) v where l.id = i('a1') and p.id = l.id) x order by 1 offset n limit 1
$$;
create function dia_todo() returns jsonb language sql as $$ select jsonb_agg('{"abre": "00:00", "fecha": "00:00"}'::jsonb) from generate_series(1, 7) $$;
grant execute on function pede, ped, entrega, vaga to anon, authenticated;
update lojas set retirada = true;

-- horários que dá para marcar. 2026-12-23 é quarta, e São Paulo está 3 horas atrás de UTC
create function vagas(horarios jsonb, momento text, muda text default '') returns text[] language plpgsql as $$
declare l lojas; p perfis;
begin
  select * into l from lojas where id = i('a1'); select * into p from perfis where id = i('a1');
  l.agenda := muda <> 'desligada'; l.horarios := horarios; l.aberta := muda <> 'fechada';
  if muda = 'pendente' then p.situacao := 'pendente'; end if;
  return array(select to_char(v, 'DD HH24:MI') from privado.vagas(l, p, (momento || '-03')::timestamptz) v);
end $$;
select is(vagas('[null,null,null,{"abre":"18:00","fecha":"20:00"},null,null,null]', '2026-12-23 10:00'),
  array['23 18:30', '23 19:00', '23 19:30'], 'de meia em meia hora, meia hora depois de abrir e antes de fechar');
select is(vagas('[null,null,null,{"abre":"18:00","fecha":"20:00"},null,null,null]', '2026-12-23 18:10'), array['23 19:30'], 'com 1 hora de antecedência');
select is(vagas('[null,null,null,{"abre":"18:10","fecha":"19:30"},null,null,null]', '2026-12-23 10:00'), array['23 19:00'], 'arredonda para a meia hora seguinte');
select is(vagas('[null,null,null,{"abre":"22:00","fecha":"01:00"},null,null,null]', '2026-12-23 10:00'),
  array['23 22:30', '23 23:00', '23 23:30', '24 00:00', '24 00:30'], 'passa da meia-noite');
select is((vagas('[null,null,null,{"abre":"22:00","fecha":"03:00"},null,null,null]', '2026-12-24 01:10'))[1:2], array['24 02:30', '30 22:30'], 'e continua valendo de madrugada');
select is(vagas('[null,null,null,{"abre":"18:00","fecha":"19:00"},null,null,null]', '2026-12-23 23:00'), '{}', 'só até 7 dias');
select is(vagas(null, '2026-12-23 10:00'), '{}', 'sem horário automático não tem vaga');
select is(vagas(dia_todo(), '2026-12-23 10:00', x), '{}', 'loja ' || x || ' não tem vaga') from unnest(array['desligada', 'fechada', 'pendente']) x;

select entrar('');
select is(ver_loja('burger') -> 'agenda', 'false', 'começa desligada');
select is(horarios_para_marcar('burger'), '[]', 'e sem horários');
select entrar('0b');
select throws_ok($$ update lojas set agenda = true $$, null, null, 'atendente não liga');
select entrar('0a');
select lives_ok($$ update lojas set agenda = true, horarios = dia_todo() $$, 'dono liga');
select entrar('');
select is(ver_loja('burger') -> 'agenda', 'true', 'quem pede vê que dá para marcar');
-- Depois das 22h30, hoje já não tem horário, e sobram os outros 6 dias.
select cmp_ok(jsonb_array_length(horarios_para_marcar('burger')), '>=', 6, 'uma semana de horários');
select throws_ok($$ select pede('11', 5010, '2020-01-01 19:00') $$, 'Esse horário não está mais disponível. Escolha outro.', 'horário que passou não vale');
select throws_ok($$ select pede('11', 5010, (vaga(3)::timestamp + interval '7 minutes')::text) $$, 'Esse horário não está mais disponível. Escolha outro.', 'horário quebrado também não');
select lives_ok($$ select pede('11', 5010, vaga(3)) $$, 'marca');
select is(acompanhar(i('11')) ->> 'agendado_para', to_char(vaga(3)::timestamp, 'YYYY-MM-DD"T"HH24:MI'), 'e acompanha com o horário da loja');
select is(acompanhar(i('11')) -> 'fidelidade', 'null'::jsonb, 'sem cartão fidelidade');
reset role;
select ok((select corpo like '%, para __/__ às __:__.' and titulo = 'Pedido marcado: R$ 50,10' from avisos where usuario_id = i('0a') order by id desc limit 1), 'a loja é avisada com o horário');
update lojas set horarios = jsonb_set(horarios, array[extract(dow from now() at time zone 'America/Sao_Paulo')::text], 'null') where id = i('a1');
update lojas set horarios = jsonb_set(horarios, array[extract(dow from (now() at time zone 'America/Sao_Paulo') - interval '1 day')::text], 'null') where id = i('a1');
select entrar('');
select is(ver_loja('burger') -> 'aberta', 'false', 'loja fechada hoje');
select throws_ok($$ select pede('12', 5010) $$, 'A loja está fechada agora.', 'fechada não recebe pedido para agora');
select lives_ok($$ select pede('12', 5010, vaga(0)) $$, 'mas recebe pedido marcado');
reset role;

-- lembrete
select privado.lembrar_agendados(vaga(3)::timestamp at time zone 'America/Sao_Paulo' - interval '8 days');
select is((select count(*) from avisos where tipo = 'agendado'), 0::bigint, 'cedo demais não lembra');
update pedidos set agendado_para = now() + interval '3 hours', confirmado_em = now() where id = ped('11');
update pedidos set agendado_para = now() + interval '5 hours' where id = ped('12');
select privado.lembrar_agendados(now() + interval '2 hours 5 minutes');
select is((select count(*) from avisos where tipo = 'agendado'), 0::bigint, '55 minutos antes ainda não');
select privado.lembrar_agendados(now() + interval '2 hours 10 minutes');
select is((select array_agg(titulo like 'Hora de preparar o pedido nº %') from avisos where tipo = 'agendado'), array[true, true], '50 minutos antes avisa a equipe toda');
select privado.lembrar_agendados(now() + interval '2 hours 15 minutes');
select is((select count(*) from avisos where tipo = 'agendado'), 2::bigint, 'uma vez só');
select entrar('');
select throws_ok(format('select preparar_agora(%L)', ped('12')), '42501', null, 'só quem é da loja adianta um pedido');
select entrar('0b');
select throws_ok(format('select preparar_agora(%L)', ped('12')), 'Este pedido já foi atualizado.', 'nem antes de aceitar');
select confirmar_pedido(ped('12'));
select lives_ok(format('select preparar_agora(%L)', ped('12')), 'a equipe adianta');
select is(acompanhar(i('12')) ->> 'para_depois', 'false', 'e quem pediu vê o preparo');
select entrar('');
reset role;
update pedidos set lembrado_em = null, confirmado_em = null where id = ped('12');
select privado.lembrar_agendados(now() + interval '5 hours');
select ok((select titulo like 'Falta aceitar o pedido nº %' from avisos where tipo = 'agendado' order by id desc limit 1), 'lembra também o que ninguém aceitou');
select ok(exists (select 1 from cron.job where command like '%lembrar_agendados%'), 'e roda sozinho');
update lojas set horarios = null, agenda = false;

-- cartão fidelidade
select entrar('0b');
select throws_ok($$ select salvar_fidelidade(i('a1'), 3, 20) $$, '42501', null, 'atendente não cria o cartão');
select entrar('0a');
select throws_ok($$ select salvar_fidelidade(i('a1'), 1, 20) $$, 'Escolha de 2 a 50 pedidos.', 'um pedido só não é cartão');
select throws_ok($$ select salvar_fidelidade(i('a1'), 3, 95) $$, 'Escolha um desconto de 1% a 90%.', 'nem sai de graça');
select throws_ok($$ update lojas set fidelidade_pedidos = 3 $$, '42501', null, 'só pela função');
select entrega('12'); -- antes de ligar: não conta
select salvar_fidelidade(i('a1'), 3, 20);
select entrar('');
select is(ver_loja('burger') -> 'fidelidade', '{"pedidos": 3, "porcento": 20}', 'quem pede vê a regra');
select pede(x, 5010) from unnest(array['21', '22', '23']) x;
select pede('31', 5010, fone => '11955554444');
select entrega(x) from unnest(array['21', '31', '22']) x;
select is(acompanhar(i('22')) -> 'fidelidade', '{"selo": 2, "pedidos": 3, "porcento": 20, "premio": null}', 'conta os entregues desta pessoa');
select is(acompanhar(i('31')) -> 'fidelidade' ->> 'selo', '1', 'cada celular tem o seu cartão');
select entrega('23');
select matches(acompanhar(i('23')) -> 'fidelidade' -> 'premio' ->> 'codigo', '^FIEL[0-9A-F]{8}$', 'no terceiro ganha o cupom');
select pede('24', 5010);
select entrega('24');
select is(acompanhar(i('24')) -> 'fidelidade' ->> 'selo', '1', 'e o cartão recomeça');
select lives_ok($$ select pede('25', 4008, cupom => acompanhar(i('23')) -> 'fidelidade' -> 'premio' ->> 'codigo') $$, 'usa o prêmio');
select is(acompanhar(i('23')) -> 'fidelidade' -> 'premio', 'null'::jsonb, 'que vale uma vez');
select entrar('0a');
select is(cupons_da_loja(i('a1')), '[]', 'e não aparece nos cupons da loja');
select salvar_fidelidade(i('a1'), null, null);
select entrega('25');
select is((select selo from pedidos_cliente where pedido_id = ped('25')), null, 'desligado não conta');

-- planilha
select entrar('0b');
select throws_ok($$ select planilha_vendas(i('a1'), current_date) $$, '42501', null, 'atendente não baixa');
reset role;
update pedidos set atualizado_em = '2026-10-31 23:30-03' where id = ped('21');
update pedidos set atualizado_em = '2026-11-01 00:10-03' where id = ped('25');
select entrar('0a');
select is((select jsonb_agg(x - 'numero') from jsonb_array_elements(planilha_vendas(i('a1'), '2026-10-15')) x),
  '[{"quando": "2026-10-31T23:30", "origem": "catalogo", "da_lista": true, "retirada": true, "no_local": false, "pagamento": "cartao", "total": 5010, "taxa": 0, "desconto": 0, "comissao": 501}]',
  'o mês é o da loja, com o valor e a comissão');
select is((select jsonb_agg(x -> 'desconto') from jsonb_array_elements(planilha_vendas(i('a1'), '2026-11-01')) x), '[1002]', 'e o desconto');
select * from finish();
rollback;
