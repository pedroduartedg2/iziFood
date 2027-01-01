begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(34);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia');
-- Sem retirada e com pedido mínimo: comer no local não depende de nenhum dos dois.
insert into lojas (id, slug, categoria, taxa_centavos, aberta, minimo_centavos, retirada) values (i('a1'), 'burger', 'Lanches', 700, true, 5000, false);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2500);
insert into cupons (loja_id, codigo, tipo, valor, um_por_cliente) values (i('a1'), 'UMAVEZ', 'porcento', 10, true);
insert into privado.precos (empresa_id, mensalidade_centavos, comissao_bps) values (i('a1'), 0, 800);

create function pede(token text, mesa int default null, total int default 2500, celular text default null, no_local boolean default true,
  cupom text default null, marcado timestamp default null, pagar forma_pagamento default 'cartao') returns void language sql as $$
  select pedir(p_token => i(token), p_slug => 'burger', p_itens => jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1)),
    p_total_centavos => total, p_nome => 'Ana', p_telefone => celular, p_endereco => null, p_bairro => null, p_pagamento => pagar,
    p_cupom => cupom, p_agendado => marcado, p_no_local => no_local, p_mesa => mesa)
$$;
grant execute on function pede to anon, authenticated;
create function p(qual text) returns pedidos language sql security definer as $$
  select p.* from public.pedidos p join public.pedido_links l on l.pedido_id = p.id where l.token = i(qual) $$;
grant execute on function p to anon, authenticated;

-- desligado por padrão
select entrar('');
select is(ver_loja('burger') ->> 'no_local', 'false', 'começa desligado');
select throws_ok($$ select pede('11') $$, 'Esta loja não está recebendo pedidos para comer no local agora.', 'desligado, não entra');

-- quem liga
select entrar('0b');
select throws_ok($$ update lojas set no_local = true, mesas = 8 where id = i('a1') $$, '42501', null, 'atendente não liga');
select entrar('0a');
update lojas set no_local = true, mesas = 8 where id = i('a1');
select is((select mesas from lojas where id = i('a1')), 8::smallint, 'o dono liga e diz quantas mesas tem');
select throws_ok($$ update lojas set mesas = 0 where id = i('a1') $$, '23514', null, 'zero mesa não vale');
select throws_ok($$ update pedidos set mesa = 3 $$, '42501', null, 'ninguém muda a mesa de um pedido por fora');

-- a mesa
select entrar('');
select is(ver_loja('burger') ->> 'mesas', '8', 'o cliente vê quantas mesas há');
select throws_ok($$ select pede('11') $$, 'Escolha a sua mesa.', 'com mesas, precisa dizer qual');
select throws_ok($$ select pede('11', 9) $$, 'Escolha a sua mesa.', 'mesa que não existe não vale');
select throws_ok($$ select pede('11', 5, marcado => now()::timestamp + interval '3 hours') $$, 'Para comer no local, o pedido é para agora.', 'sem hora marcada');
select lives_ok($$ select pede('11', 5) $$, 'pede sem celular, sem retirada ligada e abaixo do mínimo');
select throws_ok($$ select pede('12', no_local => false, celular => '11988887777') $$, null, null, 'fora do local, as regras de entrega continuam');

select is((p('11')).mesa, 5::smallint, 'a mesa fica no pedido');
select ok((p('11')).no_local and (p('11')).retirada, 'é um pedido sem entrega');
select is((p('11')).taxa_centavos, 0, 'sem taxa');
select is((p('11')).destino_bairro, 'No local', 'o destino é a própria loja');
select is(acompanhar(i('11')) ->> 'mesa', '5', 'o cliente vê a mesa no pedido');
select is(acompanhar(i('11')) ->> 'no_local', 'true', 'e que é para comer lá');
select throws_ok($$ select pede('13', 5, 2250, cupom => 'UMAVEZ') $$, 'Coloque seu celular para usar este cupom.', 'cupom de uma vez por pessoa pede o celular');
select lives_ok($$ select pede('13', 5, 2250, '11988887777', cupom => 'UMAVEZ') $$, 'com o celular, o cupom vale');

-- a loja
set local role postgres;
select ok(exists (select 1 from avisos where tipo = 'novo_pedido' and pedido_id = (p('11')).id and corpo like '%mesa 5%'), 'o aviso já diz a mesa');
select entrar('0a');
select confirmar_pedido((p('11')).id);
select marcar_pronto((p('11')).id);
select is((p('11')).status::text, 'recebido', 'pronto não chama entregador');
select ok((p('11')).pronto, 'fica pronto para servir');
set local role postgres;
select ok((select privado.novidade_do_pedido(jsonb_populate_record(x, '{"pronto": false}'), x) ->> 'corpo' from p('11') x) like '%até a mesa 5%', 'o cliente é avisado que já vai para a mesa');
select ok((select z.texto from p('11') x, privado.texto_do_zap(jsonb_populate_record(x, '{"pronto": false}'), x) z) like '%até a mesa 5%', 'no WhatsApp também');
select entrar('0a');
select lives_ok($$ select entregar_no_balcao((p('11')).id) $$, 'a loja encerra quando leva até a mesa');
select is((p('11')).status::text, 'entregue', 'encerrado');
select is(planilha_vendas(i('a1'), (now() at time zone 'America/Sao_Paulo')::date) -> 0 ->> 'no_local', 'true', 'a planilha separa quem comeu no local');

-- sem número de mesa: chama pelo nome
update lojas set mesas = null where id = i('a1');
select entrar('');
select lives_ok($$ select pede('14', 5) $$, 'sem mesas numeradas também pede');
select is((p('14')).mesa, null, 'e o número do link antigo não entra no pedido');

-- o Wi-Fi da loja é uma rede só
select set_config('request.headers', '{"x-forwarded-for": "200.1.2.3", "cf-connecting-ip": "200.1.2.3"}', true);
select lives_ok($$ select pede((20 + n)::text) from generate_series(1, 25) n $$, 'uma noite cheia na mesma rede passa');
select throws_like($$ select pede((50 + n)::text) from generate_series(1, 30) n $$, 'Muitos pedidos saíram da sua rede%', 'mas ainda tem limite');

-- app antigo, sem os campos novos
set local role postgres;
select is((select count(*)::int from pg_proc where proname = 'pedir' and pronamespace = 'public'::regnamespace), 1, 'só existe um pedir');
select ok(has_function_privilege('anon', (select oid from pg_proc where proname = 'pedir' and pronamespace = 'public'::regnamespace), 'execute'), 'quem não tem conta pode pedir');
select * from finish();
rollback;
