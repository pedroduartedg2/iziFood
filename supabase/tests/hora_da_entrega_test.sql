begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(30);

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
create function local(n text, lat float8, lon float8) returns void language sql security definer set search_path = public as $$ update pedidos_cliente set ponto = array[lat, lon] where pedido_id = ped(n) $$;
-- Dentro do teste o relógio não anda: em quantos minutos a conta diz que chega, arredondado para 5.
create function em(n text) returns int language sql security definer set search_path = public as $$ select round(extract(epoch from chega_em - now()) / 60)::int from pedidos where id = ped(n) $$;
create function cedo(n text, quanto interval) returns void language sql security definer set search_path = public as $$ update pedidos set atualizado_em = atualizado_em - quanto where id = ped(n) $$;
create function para_o_cliente(n text) returns jsonb language sql security definer set search_path = public as $$ select acompanhar((select token from pedido_links where pedido_id = ped(n))) $$;
grant execute on function rua, p, local, em, cedo, para_o_cliente to anon, authenticated;
insert into auth.users (id, email) values (i('e2'), 'e2@teste.dev');
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, veiculo, online) values
  (i('e2'), 'entregador', 'aprovado', 'Rita', '11955550002', 'São Paulo', 'SP', 'bicicleta', true);
insert into privado.entregador_documentos (entregador_id, contato_nome, contato_telefone, aceite_versao) values (i('e2'), 'Ana', '11988880000', 1);

select is(privado.minutos_ate(array[-20.89, -42.02], array[-20.89, -42.02]), 0::float8, 'no mesmo lugar, zero');
select is(round(privado.minutos_ate(array[-20.89, -42.02], array[-20.91, -42.02])), 9::float8, 'uns 2 km dão 9 minutos');
select is(privado.minutos_ate(array[-20.89, -42.02], array[-23.5, -46.6]), null, 'outra cidade não entra na conta');
select is(privado.minutos_ate(null, array[-20.89, -42.02]), null, 'nem quando falta a loja');

-- A loja leva.
select entrar('0b');
select rua('um', 'Rua A, 1'); select rua('dois', 'Rua B, 2'); select rua('tres', 'Rua C, 3'); select rua('longe', 'Rua D, 4', 'Outro');
select sair_para_entrega(ped('longe'));
select is(em('longe'), null, 'sem o ponto da loja, não há previsão');
select entrar('0a');
select marcar_loja(i('a1'), array[-20.89, -42.02]);
reset role;
select local('um', -20.91, -42.02), local('dois', -20.93, -42.02);
select entrar('0b');
select sair_em_grupo(array[ped('um'), ped('dois'), ped('tres')], 'Beto');
select ok(em('um') between 9 and 14, 'a primeira parada: 9 minutos, arredondados para cima');
select ok(em('dois') between 21 and 26, 'a segunda soma o caminho e o tempo na porta');
select is(em('tres'), null, 'de onde não sabemos, não inventa');
select set_config('k.rota', (p('um')).saida::text, true);
reset role;
insert into pedido_links (token, pedido_id) values (gen_random_uuid(), ped('dois'));
select is((para_o_cliente('dois') ->> 'chega_em')::timestamptz, (p('dois')).chega_em, 'o cliente vê a hora dele');
select entrar('');
select is((ver_rota(current_setting('k.rota')::uuid) #>> '{paradas,1,chega_em}')::timestamptz, (p('dois')).chega_em, 'quem leva também');
select marcar_parada(current_setting('k.rota')::uuid, ped('um'));
select ok(em('dois') between 9 and 14, 'entregou uma: a próxima é contada daquela porta');
select marcar_parada(current_setting('k.rota')::uuid, ped('dois'));
reset role;
select is(para_o_cliente('dois') -> 'chega_em', 'null'::jsonb, 'entregue não tem mais previsão');

-- Pelo app: o que combina.
select entrar('0b');
select rua('a', 'Rua E, 1'); select rua('b', 'Rua F, 2'); select rua('c', 'Rua G, 3'); select rua('d', 'Rua H, 4', 'Sem local');
reset role;
select local('a', -20.91, -42.02), local('b', -20.911, -42.021), local('c', -20.86, -42.02);
update pedidos set criado_em = criado_em - interval '1 minute' where id = ped('a');
select entrar('0b');
select chamar_em_grupo(array[ped('a'), ped('b'), ped('c'), ped('d')]);
select entrar('e1');
select is(jsonb_array_length(entregas_juntas()), 1, 'só as que ficam no mesmo caminho');
select is(entregas_juntas() -> 0 -> 'ids', jsonb_build_array(ped('a'), ped('b')), 'as duas');
select is(entregas_juntas() -> 0 ->> 'com', null, 'nenhuma já aceita');
select ok((entregas_juntas() -> 0 ->> 'minutos')::int in (25, 30), 'com o tempo até voltar');
select ok(entregas_juntas()::text not like '%-20.%', 'e sem dizer onde cada pessoa mora');
select entrar('0c');
select is(entregas_juntas(), '[]'::jsonb, 'quem não entrega não vê nada');
select entrar('e2');
select aceitar_pedido(ped('b'));
select entrar('e1');
select throws_ok($$ select aceitar_juntos(array[ped('a'), ped('b')]) $$, 'P0001', 'Uma destas entregas já foi com outra pessoa. Veja se a outra ainda serve para você.', 'as duas ou nenhuma');
select is(estado('a'), 'buscando', 'a que sobrou continua aberta');
select entrar('e2');
select is((entregas_juntas() -> 0) - 'minutos'::text, jsonb_build_object('ids', jsonb_build_array(ped('a')), 'com', ped('b')), 'quem já vai à loja vê a que combina com a dele');
select aceitar_juntos(array[ped('a')]);
select is(estado('a'), 'aceito', 'e aceita');
select throws_ok($$ select aceitar_juntos('{}') $$, 'P0001', 'Escolha até 3 entregas.', 'lista vazia não passa');

-- A previsão de quem entrega pelo app.
select avancar_entrega(ped('a'), 'na_loja'), avancar_entrega(ped('b'), 'na_loja');
select avancar_entrega(ped('a'), 'coletado', true);
select ok(em('a') between 9 and 14, 'pegou o pedido: já tem hora');
select avancar_entrega(ped('b'), 'coletado', true);
select seguir_ordem(array[ped('b'), ped('a')]);
select ok((p('b')).parada = 1 and (p('a')).parada = 2 and em('b') <= em('a'), 'vale a ordem que o app mostrou');
reset role;
update pedidos set chega_em = now() + interval '1 hour' where id = ped('b');
select entrar('e2');
select seguir_ordem(array[ped('b'), ped('a')]);
select is(em('b'), 60, 'mandar a mesma ordem de novo não empurra a previsão');
select cedo('a', '10 minutes'), cedo('b', '10 minutes');
select avancar_entrega(ped('b'), 'nao_entregue');
select ok(em('a') <= 6, 'terminou uma: a outra é contada daquela porta');
select entrar('e1');
select seguir_ordem(array[ped('a')]);
select is((p('a')).parada, 2::smallint, 'ninguém muda a ordem de outra pessoa');
select entrar('');
select throws_ok($$ select entregas_juntas() $$, '42501', null, 'sem conta, não');
select throws_ok($$ select seguir_ordem('{}') $$, '42501', null, 'nem a ordem');

select * from finish();
rollback;
