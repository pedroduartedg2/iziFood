begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(39);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function tk(n int) returns uuid language sql immutable as $$
  select ('10000000-0000-0000-0000-00000000000' || n)::uuid $$;
grant execute on function entrar, conta, tk to anon, authenticated;
insert into auth.users (id, email) select conta(x), x || '@teste.dev' from unnest(array['0a', '0c', '0d', '0f']) x;
-- 0a dono das lojas, 0c e 0d clientes, 0f admin.
insert into privado.administradores values (conta('0f'));
create temp table u (n int, id uuid);
grant all on u to anon, authenticated;

set local role authenticated;
select entrar('0a');
insert into u select 1, id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
insert into u select 2, id from criar_empresa('Burger Dois', '11999990000', 'Rua Augusta, 200', 'Santos', 'SP');
insert into u select 3, id from criar_empresa('Loja em Análise', '11999990000', 'Rua Augusta, 300', 'Santos', 'SP');
insert into lojas (id, slug, categoria, taxa_centavos) select id, 'loja-' || n, 'Lanches', 500 from u;
insert into produtos (loja_id, nome, descricao, categoria, preco_centavos) select id, 'X-Búrguer ' || n, 'Pão e queijo', 'Lanches', 4000 from u;
insert into produtos (loja_id, nome, descricao, categoria, preco_centavos) values
  ((select id from u where n = 1), 'Pizza de calabresa', 'Molho e queijo', 'Pizzas', 5000),
  ((select id from u where n = 2), 'Queijo quente', null, 'Lanches', 1500);
insert into produtos (loja_id, nome, categoria, preco_centavos, disponivel) values ((select id from u where n = 1), 'Pizza esgotada', 'Pizzas', 5000, false);
select throws_ok($$ update lojas set slug = 'buscar' where slug = 'loja-1' $$, '23514', null, 'página do cliente não vira link de loja');
select throws_ok($$ update lojas set slug = 'perfil' where slug = 'loja-1' $$, '23514', null, 'perfil também é reservado');
reset role;
update perfis set situacao = 'aprovado' where id <> (select id from u where n = 3);
update lojas set aberta = true where slug <> 'loja-2';
update lojas set cidades = '[{"cidade": "Cubatão", "uf": "SP", "preco_centavos": 900}]' where slug = 'loja-2';

create function pedir_teste(n int) returns void language sql as $$
  select pedir(p_token => tk(n), p_slug => 'loja-1', p_nome => 'Marina Lopes', p_telefone => '1197777666' || n,
    p_endereco => 'Av. Brasil, 1200', p_bairro => 'Centro', p_complemento => 'Apto 3', p_pagamento => 'cartao',
    p_troco_centavos => null, p_observacao => 'Tocar o interfone', p_total_centavos => 4500,
    p_itens => (select jsonb_build_array(jsonb_build_object('produto_id', x ->> 'id', 'quantidade', 1, 'observacao', 'sem cebola',
      'tamanho', null, 'adicionais', '[]'::jsonb)) from jsonb_array_elements(ver_loja('loja-1') -> 'produtos') x where x ->> 'nome' like 'X-B%'));
$$;
create function dono_do_link(n int) returns uuid language sql security definer as $$ select cliente_id from public.pedido_links where token = tk(n) $$;
create function marcar_pedido(n int, para text) returns void language sql security definer as $$
  update public.pedidos set status = para::public.status_pedido where id = (select pedido_id from public.pedido_links where token = tk(n)) $$;

-- ------------------------------------------------------------- busca
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select results_eq($$ select nome from buscar_produtos('burguer') $$, array['X-Búrguer 1', 'X-Búrguer 2'], 'acha sem acento, com a loja aberta primeiro');
select results_eq($$ select nome from buscar_produtos('x burguer 1') $$, array['X-Búrguer 1'], 'pontuação não atrapalha');
select results_eq($$ select nome from buscar_produtos('PIZZAS') $$, array['Pizza de calabresa'], 'plural acha o singular e esgotado fica de fora');
select results_eq($$ select nome from buscar_produtos('queijo') $$,
  array['Pizza de calabresa', 'X-Búrguer 1', 'Queijo quente', 'X-Búrguer 2'], 'nome antes de descrição, dentro das abertas e das fechadas');
select results_eq($$ select nome from buscar_produtos('queijo', 'santos-sp') $$, array['Queijo quente', 'X-Búrguer 2'], 'filtra pela cidade da loja');
select results_eq($$ select loja_slug from buscar_produtos('quente', 'cubatao-sp') $$, array['loja-2'], 'loja que entrega na cidade também aparece');
select is_empty($$ select 1 from buscar_produtos('búrguer 3') $$, 'loja em análise não aparece');
select is_empty($$ select 1 from buscar_produtos('x') $$, 'uma letra só não busca');
select is_empty($$ select 1 from buscar_produtos(null) $$, 'busca vazia não traz nada');
select is_empty($$ select 1 from buscar_produtos('%') $$, 'símbolo não vira curinga');

-- ------------------------------------------------------------- sem conta
select pedir_teste(1);
select is(dono_do_link(1), null, 'sem entrar, o pedido não é de nenhuma conta');
select is(jsonb_array_length(meus_pedidos()), 0, 'sem link e sem conta, nada');
select is(meus_pedidos(array[tk(1)]) -> 0 ->> 'loja_nome', 'Pizza Boa', 'com o link do aparelho, vê o pedido');
select is(meus_pedidos(array[tk(1)]) -> 0 -> 'sacola' -> 0 ->> 'observacao', 'sem cebola', 'e os itens para pedir de novo');
select ok(not (meus_pedidos(array[tk(1)])::text ~ 'Brasil|11977776661'), 'sem endereço nem celular');
select throws_ok($$ select guardar_pedidos(array[tk(1)]) $$, '42501', null, 'guardar é só para quem entrou');
select throws_ok($$ select minha_entrega() $$, '42501', null, 'endereço da conta também');

-- ------------------------------------------------------------- com conta
reset role;
update pedidos set criado_em = now() - interval '1 hour'; -- os dois nascem no mesmo instante do teste
set local role authenticated;
select entrar('0c');
select pedir_teste(2);
select is(dono_do_link(2), conta('0c'), 'quem entrou tem o pedido na conta');
select is(jsonb_array_length(meus_pedidos()), 1, 'e vê sem precisar do link');
select is(guardar_pedidos(array[tk(1), tk(2)]), array[tk(1), tk(2)], 'leva os pedidos do aparelho');
select is(meus_pedidos() -> 0 ->> 'token', tk(2)::text, 'o mais novo vem primeiro');
select is(minha_entrega(), null, 'sem endereço no começo');
select guardar_entrega('Marina Lopes', '11977776666', 'Av. Brasil, 1200', 'Centro', 'sao-paulo-sp', null);
select is(minha_entrega() ->> 'endereco', 'Av. Brasil, 1200', 'endereço guardado');
select is(minha_conta() ->> 'nome', 'Marina Lopes', 'a conta sem nome ganha o do pedido');
select guardar_entrega('Mãe da Marina', '11977776666', 'Rua B, 20', 'Centro', 'sao-paulo-sp', 'Casa');
select is(minha_conta() ->> 'nome', 'Marina Lopes', 'pedir para outra pessoa não muda o nome da conta');
select throws_ok($$ select guardar_entrega('Marina', '123', 'Rua B, 20', 'Centro', null, null) $$, '23514', null, 'celular inválido não entra');

select entrar('0d');
select is(guardar_pedidos(array[tk(1)]), '{}'::uuid[], 'pedido de uma conta não vai para outra');
select is(jsonb_array_length(meus_pedidos()), 0, 'e não aparece nela');
select is(minha_entrega(), null, 'nem o endereço');
select entrar('0a');
select throws_ok($$ select cliente_id from pedido_links $$, '42501', null, 'a loja não vê de que conta veio');

-- ------------------------------------------------------------- apagar
select entrar('0c');
select marcar_pedido(1, 'cancelado');
select is(apagar_meus_dados('{}'), array[tk(1)], 'apaga os encerrados da conta, sem precisar do link');
select is(minha_entrega(), null, 'e o endereço dela');
select throws_like($$ select excluir_minha_conta() $$, '%pedido a caminho%', 'com pedido andando, espera');
reset role;
update pedidos set criado_em = now() - interval '2 days' where id = (select pedido_id from pedido_links where token = tk(2));
create temp table p2 as select pedido_id from pedido_links where token = tk(2);
set local role authenticated;
select entrar('0c');
select lives_ok($$ select excluir_minha_conta() $$, 'pedido esquecido aberto não prende a conta');
reset role;
select is((select nome || coalesce(telefone, '') || coalesce(endereco, '') from pedidos_cliente where pedido_id = (select pedido_id from p2)),
  'Dados apagados', 'os dados saem dos pedidos junto com a conta');
select is((select observacao from pedido_itens where pedido_id = (select pedido_id from p2)), null, 'e as observações');
select is((select count(*)::int from pedidos where id = (select pedido_id from p2)), 1, 'a loja continua com o pedido');

select * from finish();
rollback;
