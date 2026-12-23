begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(35);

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
-- Fechada, com mínimo e com fidelidade: nada disso vale no balcão.
insert into lojas (id, slug, categoria, taxa_centavos, aberta, minimo_centavos, fidelidade_pedidos, fidelidade_porcento, fidelidade_desde) values
  (i('a1'), 'burger', 'Lanches', 700, false, 5000, 2, 10, now() - interval '1 day'), (i('b1'), 'outra', 'Pizza', 500, true, 0, null, null, null);
insert into produtos (id, loja_id, nome, categoria, preco_centavos, tamanhos, adicionais, disponivel) values
  (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2500, '[]', '[{"nome": "Bacon", "preco_centavos": 400}]', true),
  (i('c2'), i('b1'), 'Pizza', 'Pizzas', 4000, '[]', '[]', true),
  (i('c3'), i('a1'), 'Suco', 'Bebidas', 800, '[{"nome": "300 ml", "preco_centavos": 800}, {"nome": "500 ml", "preco_centavos": 1200}]', '[]', true),
  (i('c4'), i('a1'), 'Em falta', 'Bebidas', 500, '[]', '[]', false);
insert into privado.contratos (empresa_id, cobrar_desde) values (i('a1'), '2020-01-01') on conflict (empresa_id) do update set cobrar_desde = excluded.cobrar_desde;
insert into privado.precos (empresa_id, mensalidade_centavos, comissao_bps) values (i('a1'), 0, 1000);

create function vende(id text, total int, pagar forma_pagamento default 'cartao', nome text default null, entregue boolean default false,
  itens jsonb default jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 2))) returns bigint language sql as $$
  select vender_no_balcao(i(id), i('a1'), itens, total, pagar, nome, entregue)
$$;
create function item(produto text, tamanho text default null, adicionais text[] default '{}', obs text default '') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('produto_id', i(produto), 'quantidade', 1, 'tamanho', tamanho, 'adicionais', adicionais, 'observacao', obs))
$$;
grant execute on function vende, item to anon, authenticated;

-- quem pode
select entrar('');
select throws_ok($$ select vende('11', 5000) $$, '42501', null, 'sem conta não vende');
select entrar('0c');
select throws_ok($$ select vende('11', 5000) $$, '42501', 'Você não tem permissão para fazer isso nesta loja.', 'outra loja não vende');

-- atendente vende, com a loja fechada e abaixo do mínimo
select entrar('0b');
select throws_ok($$ select vende('11', 4000) $$, 'O cardápio mudou. Confira os itens e envie de novo.', 'o preço é o do cadastro');
select throws_ok($$ select vende('11', 4000, itens => item('c2')) $$, 'O cardápio mudou. Confira os itens e envie de novo.', 'produto de outra loja não entra');
select throws_ok($$ select vende('11', 500, itens => item('c4')) $$, 'O cardápio mudou. Confira os itens e envie de novo.', 'produto em falta não entra');
select throws_ok($$ select vende('11', 800, itens => item('c3')) $$, 'O cardápio mudou. Confira os itens e envie de novo.', 'com tamanhos, precisa escolher um');
select throws_ok($$ select vende('11', 0, itens => '[]') $$, 'O pedido está vazio ou tem itens demais.', 'vazio não vai');
select throws_ok($$ select vende('11', 5000, 'pago') $$, 'Escolha como a pessoa pagou.', 'precisa dizer a forma');
select throws_ok($$ select vende('11', 5000, nome => 'x') $$, 'Escreva o nome com pelo menos 2 letras.', 'nome de uma letra não vale');
select lives_ok($$ select vende('11', 2900, 'dinheiro', ' 5 ', itens => item('c1', null, '{Bacon}', 'sem cebola')) $$, 'atendente vende');
select is((select row(origem, status, retirada, taxa_centavos, pagamento, confirmado_em is not null, pago_em is not null)::text from pedidos where id = i('11')),
  '(balcao,recebido,t,0,dinheiro,t,t)', 'entra direto em preparo, pago e sem taxa');
select is((select row(nome, telefone, itens, valor_centavos)::text from pedidos_cliente where pedido_id = i('11')),
  '("Mesa 5",,"1x X-Burger - Bacon (sem cebola)",2900)', 'número vira mesa');
select is((select row(nome, opcoes, preco_centavos, quantidade, observacao)::text from pedido_itens where pedido_id = i('11')),
  '(X-Burger,Bacon,2900,1,"sem cebola")', 'guarda os itens');
select is(vende('11', 9999), (select numero from pedidos where id = i('11')), 'enviar de novo devolve o mesmo pedido');
select is((select count(*) from pedidos), 1::bigint, 'sem criar outro');
select entrar('0c');
select throws_ok($$ select vender_no_balcao(i('11'), i('b1'), item('c2'), 4000, 'cartao') $$, '23505', null, 'o código de outra loja não serve');

-- avisos
reset role;
select is((select array_agg(usuario_id) from avisos where pedido_id = i('11')), array[i('0a')], 'o resto da equipe é avisado, quem lançou não');

-- já pago: só entrega
select entrar('0b');
select lives_ok($$ select marcar_pronto(i('11')) $$, 'fica pronto');
select lives_ok($$ select entregar_no_balcao(i('11')) $$, 'entrega sem perguntar o pagamento');
select is((select pagamento from pedidos where id = i('11')), 'dinheiro', 'e mantém como foi pago');

-- paga depois
select lives_ok($$ select vende('12', 1200, null, itens => item('c3', '500 ml')) $$, 'vende para pagar depois');
select is((select row(c.nome, p.pago_em)::text from pedidos p join pedidos_cliente c on c.pedido_id = p.id where p.id = i('12')), '(Balcão,)', 'sem nome e em aberto');
select throws_ok($$ select entregar_no_balcao(i('12')) $$, 'Escolha como a pessoa pagou.', 'não encerra sem receber');
select throws_ok($$ select entregar_no_balcao(i('12'), 'pago') $$, 'Escolha como a pessoa pagou.', 'nem sem dizer a forma');
select is((select status from pedidos where id = i('12')), 'recebido', 'e continua na lista');
select lives_ok($$ select entregar_no_balcao(i('12'), 'pix') $$, 'recebe e encerra');
select is((select row(status, pagamento, pago_em is not null, pix_confirmado_em is not null)::text from pedidos where id = i('12')), '(entregue,pix,t,t)', 'com a forma certa');

-- entregue na hora
select throws_ok($$ select vende('13', 5000, null, entregue => true) $$, 'Escolha como a pessoa pagou.', 'na hora, só pago');
select lives_ok($$ select vende('13', 5000, 'pix', entregue => true) $$, 'vende e entrega na hora');
select is((select status from pedidos where id = i('13')), 'entregue', 'já encerrado');
select lives_ok($$ select vende('14', 5000) $$, 'mais um');
select lives_ok($$ select cancelar_pedido(i('14')) $$, 'dá para cancelar');

-- dinheiro
reset role;
select is((select count(*) from avisos where pedido_id = i('13')), 0::bigint, 'entregue na hora não avisa ninguém');
select is((select count(*) from privado.comissoes), 0::bigint, 'o balcão não paga comissão');
select is(privado.vendas(i('a1'), 'hoje') - 'dias' - 'anterior',
  '{"total": 9100, "pedidos": 3, "a_mao": 0, "produtos": [{"nome": "X-Burger", "quantidade": 3, "total": 7900}, {"nome": "Suco", "quantidade": 1, "total": 1200}]}'::jsonb,
  'entra no resumo de vendas e nos mais vendidos');

select * from finish();
rollback;
