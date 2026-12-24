begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(48);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', '01', '02']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco, veiculo, placa, online) values
  (i('a1'), 'empresa', 'aprovado', 'Burger', '32999990000', 'Tombos', 'MG', 'Rua Principal, 100', null, null, false),
  (i('b1'), 'empresa', 'aprovado', 'Sem catálogo', '32999990009', 'Tombos', 'MG', 'Rua B, 200', null, null, false),
  (i('01'), 'entregador', 'aprovado', 'Ana Souza', '32999990001', 'Tombos', 'MG', null, 'bicicleta', null, true),
  (i('02'), 'entregador', 'aprovado', 'Davi Lima', '32999990002', 'Carangola', 'MG', null, 'bicicleta', null, true);
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, retirada, bairros) values
  (i('a1'), 'burger', 'Lanches', 500, true, true, '[{"nome": "Centro", "preco_centavos": 500}, {"nome": "Niterói", "preco_centavos": 700}]');
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2000);

create function pede(token text, total int, cidade text default null, bairro text default 'Centro', retirada boolean default false)
returns void language sql as $$
  select pedir(p_token => i(token), p_slug => 'burger', p_itens => jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1)),
    p_total_centavos => total, p_nome => 'Maria', p_telefone => '32988887777', p_endereco => 'Rua das Flores, 10',
    p_bairro => bairro, p_pagamento => 'cartao', p_retirada => retirada, p_cidade => cidade)
$$;
create function novo(empresa text, cidade text, retirada boolean default false) returns uuid language sql as $$
  select criar_pedido(p_empresa_id => i(empresa), p_cliente_nome => 'João', p_cliente_telefone => '32977776666',
    p_cliente_endereco => 'Rua Nova, 20', p_cliente_bairro => 'Triângulo', p_itens => '1x X-Burger', p_valor_centavos => 2000,
    p_taxa_centavos => 1800, p_pagamento => 'pago', p_retirada => retirada, p_cidade => cidade)
$$;
create function dados(p uuid) returns text language sql security definer as $$
  select concat_ws(' | ', p.destino_bairro, p.taxa_centavos, c.endereco) from pedidos p join pedidos_cliente c on c.pedido_id = p.id where p.id = $1
$$;
create function ped(qual text) returns uuid language sql security definer as $$ select pedido_id from pedido_links where token = i(qual) $$;
grant execute on function pede, novo, dados, ped to anon, authenticated;

-- a loja escolhe as cidades
select entrar('0a');
select is((select cidades from lojas), '[]'::jsonb, 'começa só com a própria cidade');
select throws_ok($$ update lojas set cidades = '{}' $$, '23514', null, 'só aceita lista');
select throws_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "MG"}]' $$, '23514', null, 'sem taxa, não');
select throws_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "MG", "preco_centavos": -5}]' $$, '23514', null, 'taxa negativa, não');
select throws_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "mg", "preco_centavos": 5}]' $$, '23514', null, 'estado errado, não');
select throws_ok($$ update lojas set cidades = '[{"uf": "MG", "preco_centavos": 5}]' $$, '23514', null, 'sem nome, não');
select throws_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "MG", "preco_centavos": 5}, {"cidade": "CARANGOLA", "uf": "MG", "preco_centavos": 9}]' $$,
  '23514', null, 'repetida, não');
select lives_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "MG", "preco_centavos": 1500}, {"cidade": "Porciúncula", "uf": "RJ", "preco_centavos": 0}]' $$,
  'dono coloca duas, até de outro estado');
select entrar('0b');
select throws_ok($$ update lojas set cidades = '[]' $$, null, null, 'atendente não muda');

-- quem pede
select entrar('');
select is(jsonb_array_length(ver_loja('burger') -> 'cidades'), 2, 'o catálogo mostra as cidades');
select is((select jsonb_array_length(cidades) from listar_lojas() where slug = 'burger'), 2, 'e a lista de lojas também');
select throws_ok($$ select pede('10', 2500, 'muriae-mg') $$, 'Esta loja não entrega nessa cidade.', 'cidade fora da lista não pede');
select throws_ok($$ select pede('10', 2500, 'carangola-mg') $$, 'O cardápio mudou. Confira sua sacola e envie de novo.', 'não vale a taxa da cidade da loja');
select lives_ok($$ select pede('11', 3500, 'carangola-mg') $$, 'pede de Carangola com a taxa de lá');
select is(dados(ped('11')), 'Centro, Carangola | 1500 | Rua das Flores, 10, Centro, Carangola - MG', 'o endereço sai com a cidade certa');
select lives_ok($$ select pede('12', 2000, 'porciuncula-rj', 'Bairro que não está na lista') $$, 'na vizinha, qualquer bairro serve, e a taxa pode ser zero');
select is(dados(ped('12')), 'Bairro que não está na lista, Porciúncula | 0 | Rua das Flores, 10, Bairro que não está na lista, Porciúncula - RJ', 'com o estado certo');
select lives_ok($$ select pede('13', 2700, null, 'Niterói') $$, 'sem dizer a cidade, é a da loja');
select is(dados(ped('13')), 'Niterói | 700 | Rua das Flores, 10, Niterói, Tombos - MG', 'como antes');
select throws_ok($$ select pede('14', 2500, 'tombos-mg', 'Outro bairro') $$, 'Esta loja não entrega nesse bairro.', 'na cidade da loja, a lista de bairros continua valendo');
reset role;
delete from pedidos;
select entrar('');
select lives_ok($$ select pede('15', 2500, 'tombos-mg') $$, 'dizendo a cidade da loja, dá no mesmo');
select is(dados(ped('15')), 'Centro | 500 | Rua das Flores, 10, Centro, Tombos - MG', 'e o resumo não repete a cidade');
select lives_ok($$ select pede('16', 2000, 'muriae-mg', null, true) $$, 'na retirada a cidade não importa');
select is(dados(ped('16')), 'Retirada | 0', 'nem é guardada');
select lives_ok($$ select pede('17', 3500, 'carangola-mg', repeat('b', 80)) $$, 'bairro comprido não quebra');
select is(length(split_part(dados(ped('17')), ' | ', 1)), 80, 'quem encurta é ele, não a cidade');

-- a loja anota um pedido e o entregador vê a cidade antes de aceitar
select entrar('0a');
select throws_ok($$ select novo('a1', 'muriae-mg') $$, 'Esta loja não entrega nessa cidade.', 'nem a loja anota para fora da lista');
select set_config('teste.p', novo('a1', 'carangola-mg')::text, true);
select is(dados(current_setting('teste.p')::uuid), 'Triângulo, Carangola | 1800 | Rua Nova, 20, Triângulo, Carangola - MG', 'a taxa é a que a loja digitou');
select is(dados(novo('a1', 'muriae-mg', true)), 'Retirada | 0', 'retirada de quem é de fora');
select entrar('01');
select is((select corpo from avisos where pedido_id = current_setting('teste.p')::uuid), 'Burger → Triângulo, Carangola', 'o entregador da cidade da loja é avisado, com a cidade do cliente');
select is((select destino_bairro from pedidos where id = current_setting('teste.p')::uuid), 'Triângulo, Carangola', 'e vê a entrega');
select entrar('02');
select is((select count(*)::int from avisos), 0, 'quem é da cidade vizinha não é chamado: a coleta é longe');
select entrar('0c');
select is(dados(novo('b1', null)), 'Triângulo | 1800 | Rua Nova, 20, Triângulo, Tombos - MG', 'loja sem catálogo continua anotando');
select throws_ok($$ select novo('b1', 'carangola-mg') $$, 'Esta loja não entrega nessa cidade.', 'e só na cidade dela');

-- taxa por bairro também na vizinha
select entrar('0a');
select throws_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "MG", "preco_centavos": 1500, "bairros": "Centro"}]' $$, '23514', null, 'bairros é uma lista');
select throws_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "MG", "preco_centavos": 1500, "bairros": null}]' $$, '23514', null, 'ou não vem');
select throws_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "MG", "preco_centavos": 1500, "bairros": [{"nome": "Centro"}]}]' $$, '23514', null, 'todo bairro tem taxa');
select throws_ok($$ update lojas set cidades = '[{"cidade": "Carangola", "uf": "MG", "preco_centavos": 900, "bairros": [{"nome": "Centro", "preco_centavos": 1500}]}]' $$,
  '23514', null, 'a taxa que aparece na lista tem que ser a menor de verdade');
select lives_ok($$ update lojas set cidades = '[{"cidade": "Porciúncula", "uf": "RJ", "preco_centavos": 1000, "bairros": []},
  {"cidade": "Carangola", "uf": "MG", "preco_centavos": 1500, "bairros": [{"nome": "Centro", "preco_centavos": 1500}, {"nome": "Zona rural", "preco_centavos": 2500}]}]' $$,
  'dono cobra por bairro numa e taxa única na outra');
reset role;
delete from pedidos;
select entrar('');
select is(ver_loja('burger') #>> '{cidades,1,bairros,1,nome}', 'Zona rural', 'quem pede vê os bairros');
select throws_ok($$ select pede('21', 3500, 'carangola-mg', 'Zona rural') $$, 'O cardápio mudou. Confira sua sacola e envie de novo.', 'não vale a taxa de outro bairro');
select lives_ok($$ select pede('21', 4500, 'carangola-mg', 'Zona rural') $$, 'cada bairro com a sua');
select is(dados(ped('21')), 'Zona rural, Carangola | 2500 | Rua das Flores, 10, Zona rural, Carangola - MG', 'com a taxa e o endereço certos');
select throws_ok($$ select pede('22', 2700, 'carangola-mg', 'Niterói') $$, 'Esta loja não entrega nesse bairro.', 'bairro da cidade da loja não serve na vizinha');
select throws_ok($$ select pede('22', 4500, null, 'Zona rural') $$, 'Esta loja não entrega nesse bairro.', 'nem o contrário');
select lives_ok($$ select pede('22', 3000, 'porciuncula-rj', 'Qualquer') $$, 'na outra segue a taxa única');
select lives_ok($$ select pede('23', 2700, 'tombos-mg', 'Niterói') $$, 'e a cidade da loja não mudou');
select is((ver_loja('burger') -> 'taxa_centavos')::int, 500, 'nem a taxa dela');

select * from finish();
rollback;
