begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(20);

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


select entrar('0b');
select novo(x) from unnest(array['um', 'dois', 'tres', 'quatro', 'cinco', 'pix', 'foi']) x; select novo('busca', busca => true);
select sair_para_entrega(ped('foi'));
reset role;
update pedidos set pagamento = 'pix', pix_confirmado_em = null, origem = 'catalogo' where id = ped('pix');

select entrar('0b');
select is(sair_em_grupo(array[ped('um'), ped('dois')], '  Beto  '), '{}'::uuid[], 'quem atende manda dois juntos');
select is(estado('um'), 'coletado propria Beto', 'fica com o nome de quem levou');
select is(estado('dois'), 'coletado propria Beto', 'nos dois');
select is(sair_em_grupo(array[ped('tres'), ped('pix'), ped('foi'), ped('busca')]), array[ped('pix'), ped('foi'), ped('busca')], 'sai o que dá e devolve o resto');
select is(estado('tres'), 'coletado propria', 'sem dizer quem, fica sem nome');
select is(estado('pix'), 'recebido', 'quem não pagou não sai');
select is(estado('foi'), 'coletado propria', 'o que já tinha saído não muda');
select throws_ok($$ select sair_em_grupo(array[ped('foi')], 'Beto') $$, 'Este pedido já foi atualizado.', 'nada saiu: diz por quê');
select throws_ok($$ select sair_em_grupo('{}') $$, 'Escolha de 1 a 50 pedidos.', 'lista vazia');
select throws_ok($$ select chamar_em_grupo(null) $$, 'Escolha de 1 a 50 pedidos.', 'lista nula');
select throws_ok($$ select chamar_em_grupo(array[ped('quatro')], true) $$, 'P0001', null, 'sem entregador fixo, explica e não chama');
select is(estado('quatro'), 'recebido', 'e o pedido continua na cozinha');
select is(chamar_em_grupo(array[ped('quatro'), ped('cinco'), ped('busca')]), array[ped('busca')], 'chama para os dois de uma vez');
select is(estado('quatro') || ' ' || estado('cinco'), 'buscando buscando', 'os dois esperam alguém');
select is(sair_em_grupo(array[ped('cinco')], repeat('a', 60)), '{}'::uuid[], 'ninguém veio: a loja leva, e o nome comprido é cortado');
select is(estado('cinco'), 'coletado propria ' || repeat('a', 40), 'em 40 letras');

select entrar('0c');
select throws_ok($$ select sair_em_grupo(array[ped('quatro')], 'Rui') $$, 'Estes pedidos já foram atualizados.', 'outra loja não mexe');
select throws_ok($$ select chamar_em_grupo(array[ped('quatro')]) $$, 'Estes pedidos já foram atualizados.', 'nem chama');
select entrar('');
select throws_ok($$ select sair_em_grupo(array[ped('quatro')]) $$, '42501', null, 'sem conta, não');
select throws_ok($$ select chamar_em_grupo(array[ped('quatro')]) $$, '42501', null, 'sem conta, também não');
reset role;
select * from finish();
rollback;
