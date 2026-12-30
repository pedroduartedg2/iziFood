begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(50);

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

-- a loja leva um pedido em preparo
select entrar('0b');
select lives_ok($$ select novo('a') $$, 'atendente salva o pedido');
select throws_ok($$ select encerrar_entrega(ped('a'), true) $$, 'Este pedido já foi atualizado.', 'não encerra antes de sair');
select entrar('');
select throws_ok($$ select sair_para_entrega(ped('a')) $$, '42501', null, 'sem conta não mexe');
select throws_ok($$ select encerrar_entrega(ped('a'), true) $$, '42501', null, 'nem encerra');
select entrar('0c');
select throws_ok($$ select sair_para_entrega(ped('a')) $$, 'Este pedido já foi atualizado.', 'outra loja não mexe');
select entrar('0b');
select lives_ok($$ select sair_para_entrega(ped('a')) $$, 'sai para entrega');
select is((select row(status, entrega_propria, pronto, entregador_id is null)::text from pedidos where id = ped('a')), '(coletado,t,t,t)', 'a caminho, sem entregador');
select throws_ok($$ select sair_para_entrega(ped('a')) $$, 'Este pedido já foi atualizado.', 'não sai duas vezes');
select throws_ok($$ select chamar_entregador(ped('a')) $$, 'Este pedido já foi atualizado.', 'nem chama entregador depois');
select entrar('0c');
select throws_ok($$ select encerrar_entrega(ped('a'), true) $$, 'Este pedido já foi atualizado.', 'outra loja não encerra');
select entrar('0b');
select lives_ok($$ select encerrar_entrega(ped('a'), true) $$, 'entrega');
select is((select status::text from pedidos where id = ped('a')), 'entregue', 'entregue');
select is((select devolver_centavos from pedidos where id = ped('a')), null, 'dinheiro da própria loja não tem acerto');
select throws_ok($$ select encerrar_entrega(ped('a'), false) $$, 'Este pedido já foi atualizado.', 'não encerra duas vezes');
reset role;
select is((select count(*) from privado.comissoes where pedido_id = ped('a')), 0::bigint, 'pedido digitado pela loja não paga comissão');
update pedidos set status = 'coletado', origem = 'catalogo' where id = ped('a');
insert into privado.origem_do_pedido (pedido_id, loja_id, fonte) values (ped('a'), i('a1'), 'izifood');
update pedidos set status = 'entregue' where id = ped('a');
select is((select base_centavos || ',' || valor_centavos from privado.comissoes where pedido_id = ped('a')), '2500,250', 'no da lista, a taxa de entrega fica fora da comissão');
select is((select string_agg(tipo, ',' order by id) from pedido_eventos where pedido_id = ped('a')), 'recebido,coletado,entregue', 'histórico completo');

-- já tinha chamado entregador e ninguém veio
select entrar('0a');
select novo('b', agora => true);
select is((select status::text from pedidos where id = ped('b')), 'buscando', 'estava procurando');
select lives_ok($$ select sair_para_entrega(ped('b')) $$, 'a loja assume');
select lives_ok($$ select encerrar_entrega(ped('b'), false) $$, 'não achou o cliente');
select is((select status::text from pedidos where id = ped('b')), 'nao_entregue', 'encerra sem entregar');

-- quem não pode sair
select novo('c', busca => true);
select throws_ok($$ select sair_para_entrega(ped('c')) $$, 'Este pedido já foi atualizado.', 'retirada não sai');
select novo('d', pagar => 'pix');
select throws_ok($$ select sair_para_entrega(ped('d')) $$, 'Confirme que o Pix caiu antes de sair para a entrega.', 'Pix precisa cair antes');
select is((select status::text from pedidos where id = ped('d')), 'recebido', 'e nada muda');
reset role;
set local session_replication_role = replica; -- o cadastro do entregador não importa aqui
update pedidos set status = 'aceito', entregador_id = i('0c'), entregador_nome = 'Ana' where id = ped('d');
set local session_replication_role = origin;
select entrar('0a');
select throws_ok($$ select sair_para_entrega(ped('d')) $$, 'Este pedido já foi atualizado.', 'com entregador a caminho a loja não assume');

-- o que o cliente lê
reset role;
insert into pedido_links (pedido_id, token) select ped('b'), i('e1') on conflict (pedido_id) do nothing;
select is((select privado.novidade_do_pedido(jsonb_populate_record(p, '{"status": "recebido"}'), jsonb_populate_record(p, '{"status": "coletado"}')) ->> 'corpo'
  from pedidos p where id = ped('b')), 'Burger do Zé está indo até você.', 'o aviso usa o nome da loja');
select entrar('');
select is(acompanhar(i('e1')) ->> 'entrega_propria', 'true', 'o cliente vê que é entrega da loja');
reset role;
update pedidos set status = 'recebido', entrega_propria = false where id = ped('b');
select is(acompanhar(i('e1')) ->> 'entrega_propria', 'false', 'loja comum em preparo');

-- o ajuste da loja
select entrar('0a');
select lives_ok($$ update lojas set entrega_propria = true where id = i('a1') $$, 'dono liga a entrega própria');
select is((select entrega_propria from lojas where id = i('a1')), true, 'ligou');
select is(acompanhar(i('e1')) ->> 'entrega_propria', 'true', 'em preparo já vale o costume da loja');
reset role;
update pedidos set status = 'buscando' where id = ped('b');
select is(acompanhar(i('e1')) ->> 'entrega_propria', 'false', 'se chamou entregador, volta ao comum');

-- pedido com produtos do catálogo
select entrar('0b');
select lives_ok($$ select novo('e', lista => jsonb_build_array(item('c1', 2, '{Bacon}', 'sem cebola'), item('c1'))) $$, 'escolhe do catálogo');
select is((select itens from pedidos_cliente where pedido_id = ped('e')), E'2x X-Burger - Bacon (sem cebola)\n1x X-Burger', 'o resumo vem dos produtos');
select is((select sum(preco_centavos * quantidade)::int from pedido_itens where pedido_id = ped('e')), 8300, 'guarda preço e quantidade');
select is((select count(*)::int from pedido_itens where pedido_id = ped('a')), 0, 'pedido escrito à mão não tem itens');
select throws_ok($$ select novo('f', lista => jsonb_build_array(item('c2'))) $$, 'O cardápio mudou. Confira os itens e envie de novo.', 'produto de outra loja não entra');
select throws_ok($$ select novo('f', lista => jsonb_build_array(item('c4'))) $$, 'O cardápio mudou. Confira os itens e envie de novo.', 'nem o que está em falta');
select throws_ok($$ select novo('f', lista => '[]') $$, 'O pedido está vazio ou tem itens demais.', 'nem lista vazia');
select throws_ok($$ select novo('f', lista => '{}') $$, 'O pedido está vazio ou tem itens demais.', 'nem outra coisa');

-- a loja já diz ao criar que vai levar
insert into t select 'g', criar_pedido(p_empresa_id => i('a1'), p_cliente_nome => 'Maria', p_cliente_telefone => '11988887777',
  p_cliente_endereco => 'Rua das Flores, 10', p_cliente_bairro => 'Pinheiros', p_itens => '1x Lanche', p_valor_centavos => 3200,
  p_taxa_centavos => 700, p_pagamento => 'pago', p_entrega_propria => true);
select is((select row(status, pronto, entrega_propria)::text from pedidos where id = ped('g')), '(recebido,f,t)', 'fica em preparo e não chama ninguém');
-- quem entrega sozinho não chama os entregadores do iziFood, só os que convidou
select throws_ok($$ select chamar_entregador(ped('g')) $$, 'Sua loja não usa os entregadores do iziFood. Para mudar, abra Entrega, nos ajustes da loja.', 'não chama o app');
select is((select status::text from pedidos where id = ped('g')), 'recebido', 'e o pedido fica como estava');
select throws_ok($$ select novo('h', agora => true) $$, 'Sua loja não usa os entregadores do iziFood. Para mudar, abra Entrega, nos ajustes da loja.', 'nem ao criar o pedido');
reset role;
insert into auth.users (id, email) values (i('01'), '01@teste.dev');
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, veiculo) values (i('01'), 'entregador', 'aprovado', 'Ana Souza', '11999990001', 'São Paulo', 'SP', 'bicicleta');
insert into entregadores_fixos values (i('a1'), i('01'));
select entrar('0a');
select novo('i');
select lives_ok($$ select chamar_entregador(ped('i'), true) $$, 'os convidados pela loja continuam valendo');
select throws_ok($$ select chamar_entregador(ped('i')) $$, 'Sua loja não usa os entregadores do iziFood. Para mudar, abra Entrega, nos ajustes da loja.', 'mas não abre para a cidade toda');
select lives_ok($$ update lojas set entrega_propria = false where id = i('a1') $$, 'o dono muda nos ajustes');
select lives_ok($$ select chamar_entregador(ped('g')) $$, 'e passa a chamar');
select is((select row(status, entrega_propria)::text from pedidos where id = ped('g')), '(buscando,f)', 'e vira entrega comum');
select is((select entrega_propria from pedidos where id = ped('c')), false, 'retirada nunca é entrega da loja');

select * from finish();
rollback;
