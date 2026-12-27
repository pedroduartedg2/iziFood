begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(38);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta) values
  (i('a1'), 'burger', 'Lanches', 700, true), (i('b1'), 'outra', 'Pizza', 500, true);
insert into produtos (id, loja_id, nome, categoria, preco_centavos, tamanhos, adicionais, disponivel) values
  (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2500, '[]', '[{"nome": "Bacon", "preco_centavos": 400}]', true),
  (i('c2'), i('b1'), 'Pizza', 'Pizzas', 4000, '[]', '[]', true),
  (i('c4'), i('a1'), 'Em falta', 'Bebidas', 500, '[]', '[]', false);
insert into privado.contratos (empresa_id, cobrar_desde) values (i('a1'), '2020-01-01') on conflict (empresa_id) do update set cobrar_desde = excluded.cobrar_desde;
insert into privado.precos (empresa_id, mensalidade_centavos, comissao_bps) values (i('a1'), 0, 1000);

create temp table t (nome text primary key, id uuid);
grant all on t to anon, authenticated;
create function ped(n text) returns uuid language sql as $$ select id from t where nome = n $$;
create function novo(n text, agora boolean default false, pagar forma_pagamento default 'dinheiro', busca boolean default false, lista jsonb default null)
returns void language sql as $$
  insert into t select n, criar_pedido(p_empresa_id => i('a1'), p_cliente_nome => 'Maria', p_cliente_telefone => '11988887777',
    p_cliente_endereco => 'Rua das Flores, 10', p_cliente_bairro => 'Pinheiros', p_itens => '1x Lanche', p_valor_centavos => 3200,
    p_taxa_centavos => 700, p_pagamento => pagar, p_chamar_agora => agora, p_retirada => busca, p_lista => lista)
$$;
create function item(produto text, qtd int default 1, adicionais text[] default '{}', obs text default '') returns jsonb language sql as $$
  select jsonb_build_object('produto_id', i(produto), 'quantidade', qtd, 'tamanho', null, 'adicionais', adicionais, 'observacao', obs)
$$;
grant execute on function ped, novo, item to anon, authenticated;


insert into auth.users (id, email) values (i('e1'), 'e1@teste.dev');
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, veiculo, online) values
  (i('e1'), 'entregador', 'aprovado', 'João', '11955550000', 'São Paulo', 'SP', 'bicicleta', true);
insert into privado.entregador_documentos (entregador_id, contato_nome, contato_telefone, aceite_versao)
  values (i('e1'), 'Ana', '11988880000', 1);
create function estado(n text) returns text language sql security definer set search_path = public as $$ select concat_ws(' ', status, case when entrega_propria then 'propria' end, case when so_fixos then 'fixos' end, levado_por) from pedidos where id = ped(n) $$;
grant execute on function estado to anon, authenticated;


create function rua(n text, onde text, bairro text default 'Centro') returns void language sql as $$
  insert into t select n, criar_pedido(p_empresa_id => i('a1'), p_cliente_nome => 'Cliente ' || n, p_cliente_telefone => '11988887777',
    p_cliente_endereco => onde, p_cliente_bairro => bairro, p_itens => '1x Lanche', p_valor_centavos => 3200,
    p_taxa_centavos => 700, p_pagamento => 'dinheiro', p_chamar_agora => false, p_retirada => false, p_lista => null)
$$;
create function p(n text) returns pedidos language sql security definer set search_path = public as $$ select * from pedidos where id = ped(n) $$;
create function local_de(n text) returns text language sql security definer set search_path = public as $$ select array_to_string(ponto, ' ') from pedidos_cliente where pedido_id = ped(n) $$;
-- Passa o tempo entre uma porta e outra.
create function depois() returns void language sql security definer set search_path = public as $$ update pedidos set chegou_em = chegou_em - interval '5 minutes' where chegou_em is not null $$;
create function para_o_cliente(n text) returns jsonb language sql security definer set search_path = public as $$ select acompanhar(token) from pedido_links where pedido_id = ped(n) $$;
grant execute on function rua, p, local_de, depois, para_o_cliente to anon, authenticated;

select entrar('0b');
select rua('um', 'Rua A, 1'); select rua('dois', 'Rua B, 2'); select rua('tres', 'Rua C, 3', 'Alto');
reset role;
insert into pedido_links (token, pedido_id) select gen_random_uuid(), id from t;

-- A loja marca onde fica.
select entrar('0b');
select throws_ok($$ select marcar_loja(i('a1'), array[-20.89, -42.02]) $$, 'P0001', 'Só o dono ou um gerente marca onde fica a loja.', 'atendente não muda o local da loja');
select entrar('0a');
select lives_ok($$ select marcar_loja(i('a1'), array[-20.89, -42.02]) $$, 'o dono marca onde fica a loja');
select throws_ok($$ select marcar_loja(i('b1'), array[-20.89, -42.02]) $$, 'P0001', 'Só o dono ou um gerente marca onde fica a loja.', 'só na própria loja');
select throws_ok($$ select marcar_loja(i('a1'), array[-200, 0]) $$, 'P0001', 'Confira o local.', 'só um lugar que existe');
select is(pontos_da_rota(array[ped('um')]), '{"loja": [-20.89, -42.02], "paradas": {}}'::jsonb, 'sem nenhum local, só a loja');

-- O cliente diz onde está.
reset role;
select set_config('k.um', (select token::text from pedido_links where pedido_id = ped('um')), true);
set role anon;
select lives_ok($$ select marcar_local(current_setting('k.um')::uuid, array[-20.900001, -42.03]) $$, 'quem pediu marca o local sem ter conta');
reset role;
select is(local_de('um'), '-20.9 -42.03', 'fica com cinco casas');
select is(local_de('dois'), null, 'só no pedido dele');

-- A saída guarda a ordem que a loja escolheu.
select entrar('0b');
select is(sair_em_grupo(array[ped('dois'), ped('tres'), ped('um')], 'Beto'), '{}'::uuid[], 'três saem juntos');
select is(array[(p('dois')).parada, (p('tres')).parada, (p('um')).parada], array[1, 2, 3]::smallint[], 'na ordem em que foram mandados');
select ok((p('um')).saida is not null and (p('um')).saida = (p('dois')).saida, 'com a mesma saída');
select is(para_o_cliente('um') - (select array_agg(k) from jsonb_object_keys(para_o_cliente('um')) k where k not in ('parada', 'antes', 'chegou')),
  '{"parada": 3, "antes": null, "chegou": false}'::jsonb, 'o cliente sabe a parada, e não uma contagem que ninguém está fazendo');
select ok(not para_o_cliente('um') ? 'saida' and not para_o_cliente('um')::text like '%' || (p('um')).saida || '%', 'a chave da rota não vai para o cliente');
select set_config('k.rota', (p('um')).saida::text, true);
reset role;

-- O link de quem leva, sem conta.
set role anon;
select is(ver_rota(gen_random_uuid()), null, 'rota que não existe não mostra nada');
select is(ver_rota(null), null, 'nem sem a chave');
select is(jsonb_path_query_array(ver_rota(current_setting('k.rota')::uuid), '$.paradas[*].cliente.nome'), '["Cliente dois", "Cliente tres", "Cliente um"]'::jsonb, 'as paradas na ordem');
select is(ver_rota(current_setting('k.rota')::uuid) #>> '{paradas,0,cliente,telefone}', '11988887777', 'com o contato de quem recebe');
select throws_ok($$ select * from pedidos $$, '42501', null, 'e nada além disso');
select lives_ok($$ select marcar_parada(current_setting('k.rota')::uuid, ped('dois'), true, array[-20.91, -42.04]) $$, 'marca que entregou');
select is(ver_rota(current_setting('k.rota')::uuid) #> '{paradas,0,cliente}' ? 'telefone', false, 'o contato de quem já recebeu some');
select throws_ok($$ select marcar_parada(gen_random_uuid(), ped('tres')) $$, 'P0001', 'A loja já encerrou esta entrega.', 'com outra chave, não marca');
reset role;
select is(local_de('dois'), '-20.91 -42.04', 'a porta ensina o local');
select ok((p('dois')).status = 'coletado' and (p('dois')).chegou_em is not null, 'o pedido continua aberto, até a loja dar baixa');
select ok((p('tres')).proxima_em is not null and (p('um')).proxima_em is null, 'só quem é a próxima parada fica sabendo');
select is(array[para_o_cliente('tres') ->> 'antes', para_o_cliente('um') ->> 'antes', para_o_cliente('dois') ->> 'chegou'], array['0', '1', 'true'], 'agora a contagem é de verdade');
select is(privado.novidade_do_pedido((select x from pedidos x where id = ped('um')), (select jsonb_populate_record(x, '{"proxima_em": "2026-01-01"}') from pedidos x where id = ped('um'))) ->> 'titulo',
  'Você é a próxima parada', 'e recebe o aviso');
select ok(not privado.novidade_do_pedido((select x from pedidos x where id = ped('um')), (select jsonb_populate_record(x, '{"proxima_em": "2026-01-01"}') from pedidos x where id = ped('um')))::text like '%Beto%', 'sem o nome de quem leva');

-- O que não ensina.
set role anon;
select marcar_parada(current_setting('k.rota')::uuid, ped('tres'), true, array[-20.95, -42.09]);
reset role;
select is(local_de('tres'), null, 'marcar tudo de uma vez não ensina local errado');
select depois();
set role anon;
select marcar_parada(current_setting('k.rota')::uuid, ped('tres'), false);
select marcar_parada(current_setting('k.rota')::uuid, ped('tres'), true, array[-20.8901, -42.0201]);
reset role;
select is(local_de('tres'), null, 'marcar já de volta na loja também não');
select ok((p('tres')).chegou_em is not null, 'mas a entrega fica marcada');

-- O próximo pedido no mesmo endereço.
select entrar('0b');
select rua('volta', 'RUA B  2'); select rua('perto', 'Rua Z, 9');
select is(local_de('volta'), '-20.91 -42.04', 'o mesmo endereço, escrito de outro jeito, já nasce com o local');
select is(pontos_da_rota(array[ped('volta'), ped('perto')]) -> 'paradas' -> ped('perto')::text, '{"ponto": [-20.91, -42.04], "certo": false}'::jsonb, 'outro no mesmo bairro usa o meio do bairro');
select entrar('0c');
select is(pontos_da_rota(array[ped('volta')]) -> 'paradas', '{}'::jsonb, 'outra loja não vê');

-- Baixa e dados apagados.
select entrar('0b');
select dar_baixa(array[ped('um'), ped('dois'), ped('tres')]);
set role anon;
select is(ver_rota(current_setting('k.rota')::uuid), null, 'depois da baixa, a rota não mostra mais ninguém');
select throws_ok($$ select marcar_parada(current_setting('k.rota')::uuid, ped('um')) $$, 'P0001', 'A loja já encerrou esta entrega.', 'nem marca');
reset role;
update pedidos_cliente set nome = 'Dados apagados', telefone = null, endereco = null where pedido_id = ped('dois');
select is(local_de('dois'), null, 'apagar os dados apaga o local do pedido');
select is((select count(*)::int from privado.locais), 0, 'e o que a loja aprendeu com ele');
select is(privado.conferir_enderecos('[{"id": "00000000-0000-0000-0000-000000000001", "endereco": "Rua A, 1", "ponto": [1, 2], "leva": true}]') -> 0 -> 'leva', 'true'::jsonb, 'o endereço guarda que o local pode ir com o pedido');

select * from finish();
rollback;
