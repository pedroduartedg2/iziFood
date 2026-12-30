begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(26);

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
create function estado(n text) returns text language sql security definer set search_path = public as $$ select row(status, entrega_propria, devolver_centavos)::text from pedidos where id = ped(n) $$;
grant execute on function estado to anon, authenticated;

select entrar('0b');
select novo('preparo'); select novo('rua'); select novo('chamando', agora => true); select novo('busca', busca => true); select novo('ja_foi');
select sair_para_entrega(ped('rua'));
select sair_para_entrega(ped('ja_foi')); select encerrar_entrega(ped('ja_foi'), true);
select novo('com_joao'); select novo('joao_vindo'); select novo('sem_aceite'); select novo('sem_pix'); select novo('pix_ok');
reset role;
update pedidos set status = 'coletado', entregador_id = i('e1'), taxa_centavos = 700 where id = ped('com_joao');
update pedidos set status = 'aceito', entregador_id = i('e1') where id = ped('joao_vindo');
update pedidos set confirmado_em = null, origem = 'catalogo' where id = ped('sem_aceite');
update pedidos set pagamento = 'pix', pix_confirmado_em = null, origem = 'catalogo' where id = ped('sem_pix');
update pedidos set pagamento = 'pix', pix_confirmado_em = now(), origem = 'catalogo' where id = ped('pix_ok');
insert into privado.origem_do_pedido (pedido_id, loja_id, fonte) values (ped('pix_ok'), i('a1'), 'izifood');
delete from avisos;

-- quem não pode
select entrar('');
select throws_ok($$ select dar_baixa(array[ped('preparo')]) $$, '42501', null, 'sem conta não dá baixa');
select entrar('0c');
select is(dar_baixa(array[ped('preparo'), ped('rua')]), array[ped('preparo'), ped('rua')], 'outra loja não mexe em nenhum');
select is(estado('rua'), '(coletado,t,)', 'e nada mudou');
select entrar('e1');
select is(dar_baixa(array[ped('com_joao')]), array[ped('com_joao')], 'nem quem entrega');

-- a equipe
select entrar('0b');
select throws_ok($$ select dar_baixa('{}') $$, 'Escolha de 1 a 200 pedidos.', 'precisa escolher');
select throws_ok($$ select dar_baixa(array(select gen_random_uuid() from generate_series(1, 201))) $$, 'Escolha de 1 a 200 pedidos.', 'e não exagerar');
select is(
  dar_baixa(array[ped('preparo'), ped('rua'), ped('chamando'), ped('busca'), ped('com_joao'), ped('pix_ok'), ped('ja_foi'), ped('joao_vindo'), ped('sem_aceite'), ped('sem_pix')]),
  array[ped('ja_foi'), ped('joao_vindo'), ped('sem_aceite'), ped('sem_pix')], 'encerra os que dá e devolve os que ficaram');
select is(estado('preparo'), '(entregue,t,)', 'em preparo: a loja levou');
select is(estado('rua'), '(entregue,t,)', 'a caminho');
select is(estado('chamando'), '(entregue,t,)', 'procurando entregador');
select is(estado('busca'), '(entregue,f,)', 'retirada');
select is(estado('pix_ok'), '(entregue,t,)', 'já pago pelo app');
select is(estado('com_joao'), '(entregue,f,2500)', 'com entregador, o dinheiro fica para acertar');
select is(estado('joao_vindo'), '(aceito,f,)', 'entregador vindo buscar: fica');
select is((select status::text from pedidos where id = ped('sem_aceite')), 'recebido', 'sem aceite: fica');
select is((select status::text from pedidos where id = ped('sem_pix')), 'recebido', 'sem pagamento: fica');
reset role;
select is((select string_agg(tipo, ',' order by id) from pedido_eventos where pedido_id = ped('preparo')), 'recebido,entregue', 'não diz que saiu para entrega agora');
select is((select count(*) from pedido_eventos where pedido_id = ped('sem_pix') and tipo = 'entregue'), 0::bigint, 'quem ficou de fora não ganha histórico');
select is((select count(*) from avisos where usuario_id = i('e1')), 1::bigint, 'quem levou é avisado');
select is((select count(*) from privado.comissoes where pedido_id = ped('pix_ok')), 1::bigint, 'a comissão conta uma vez');

-- balcão em aberto
select entrar('0b');
select vender_no_balcao(i('11'), i('a1'), jsonb_build_array(item('c1')), 2500, null);
select vender_no_balcao(i('12'), i('a1'), jsonb_build_array(item('c1')), 2500, 'dinheiro');
select is(dar_baixa(array[i('11'), i('12')]), array[i('11')], 'sem dizer como pagou, o que está em aberto fica');
select is((select pagamento::text from pedidos where id = i('12')), 'dinheiro', 'o que já estava pago sai');
select novo('misto');
select is(dar_baixa(array[i('11'), ped('misto')], 'cartao'), '{}'::uuid[], 'com a forma, saem todos');
select is((select row(status, pagamento, pago_em is not null)::text from pedidos where id = i('11')), '(entregue,cartao,t)', 'recebido no cartão');
select is((select pagamento::text from pedidos where id = ped('misto')), 'dinheiro', 'a forma do balcão não muda os outros');
select is(dar_baixa(array[i('11'), ped('misto')], 'cartao'), array[i('11'), ped('misto')], 'de novo não faz nada');

select * from finish();
rollback;
