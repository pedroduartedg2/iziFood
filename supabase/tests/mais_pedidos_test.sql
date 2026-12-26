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
  (i('a1'), 'empresa', 'aprovado', 'Lanches', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta) values
  (i('a1'), 'lanches', 'Lanches', 700, true), (i('b1'), 'outra', 'Lanches', 500, true);
insert into produtos (id, loja_id, nome, categoria, preco_centavos)
  select i('c' || n), i('a1'), 'Item ' || n, 'Lanches', 1000 from generate_series(1, 8) n;
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values (i('d1'), i('b1'), 'Da outra', 'Lanches', 1000);

-- vezes pedidos com o item, cada um com qtd unidades
create function vender(item text, vezes int, qtd int default 1, atras interval default '1 day', st status_pedido default 'entregue', loja text default 'a1')
returns void language plpgsql as $$
declare p uuid;
begin
  for n in 1..vezes loop
    insert into pedidos (status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento, criado_em, atualizado_em)
    values (st, i(loja), 'x', 'x', 'x', 'x', 'Centro', 500, 'cartao', now() - atras - interval '1 hour', now() - atras) returning id into p;
    insert into pedido_itens (pedido_id, produto_id, nome, preco_centavos, quantidade) values (p, i(item), 'x', 1000, qtd);
  end loop;
end $$;
create function topo(loja text default 'lanches') returns text language sql security definer as $$
  select string_agg(right(x, 2), ' ' order by n) from jsonb_array_elements_text(ver_loja(loja) -> 'destaques' -> 'produtos') with ordinality t (x, n) $$;
grant execute on function topo to anon, authenticated;

-- automático
select is(ver_loja('lanches') -> 'destaques', 'null'::jsonb, 'sem vendas, a seção não aparece');
select vender('c1', 3);
select vender('c2', 5);
select vender('c3', 2, 50);
select is(topo(), null, 'com dois itens bem pedidos ainda não aparece');
select vender('c4', 4);
select is(topo(), 'c2 c4 c1', 'três itens com 3 pedidos: aparece, do mais pedido ao menos');
select is(ver_loja('lanches') #>> '{destaques,nome}', 'Mais pedidos', 'no automático o nome é sempre este');
select vender('c5', 9, 1, '61 days');
select vender('c6', 9, 1, '1 day', 'cancelado');
select is(topo(), 'c2 c4 c1', 'venda antiga e pedido cancelado não contam');
select vender('c3', 1, 1);
select is(topo(), 'c2 c4 c3 c1', 'no empate de pedidos, vale quem vendeu mais unidades');
select vender('c5', 3);
select vender('c6', 3);
select vender('c7', 3);
select is(cardinality(string_to_array(topo(), ' ')), 6, 'no máximo seis');
update produtos set disponivel = false where id = i('c2');
select ok(topo() not like '%c2%', 'item em falta sai');
update produtos set disponivel = true where id = i('c2');
select vender('d1', 9, 1, '1 day', 'entregue', 'b1');
select is(topo('outra'), null, 'cada loja conta as próprias vendas');
insert into pedidos (status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento, atualizado_em)
  select 'entregue', i('a1'), 'x', 'x', 'x', 'x', 'Centro', 500, 'cartao', now() from generate_series(1, 300);
select is(topo(), null, 'olha só os últimos 300 pedidos');
delete from pedidos where not exists (select 1 from pedido_itens x where x.pedido_id = pedidos.id);
select isnt(topo(), null, 'e volta quando as vendas estão entre eles');

-- a loja escolhe
select entrar('0b');
select throws_ok($$ update lojas set destaques_modo = 'nenhum' where id = i('a1') $$, '42501', null, 'atendente não muda');
select throws_ok($$ select mais_pedidos_da_loja(i('a1')) $$, null, null, 'nem consulta');
select entrar('0c');
select throws_ok($$ select mais_pedidos_da_loja(i('a1')) $$, null, null, 'outra loja também não');
select entrar('0a');
select is(cardinality(mais_pedidos_da_loja(i('a1'))), 6, 'o dono vê o que o automático mostra');
select lives_ok($$ update lojas set destaques_modo = 'escolhidos', destaques = array[i('c8'), i('c1'), i('d1'), i('c2')], destaques_nome = ' Queridinhos ' where id = i('a1') $$, 'o dono escolhe');
select is(topo(), 'c8 c1 c2', 'na ordem escolhida, e só o que é da loja');
select is(ver_loja('lanches') #>> '{destaques,nome}', 'Queridinhos', 'com o nome que ela deu');
select throws_ok($$ update lojas set destaques_nome = ' x ' where id = i('a1') $$, '23514', null, 'nome curto demais');
select throws_ok($$ update lojas set destaques = array_fill(i('c1'), array[13]) where id = i('a1') $$, '23514', null, 'até doze');
select throws_ok($$ update lojas set destaques_modo = 'outro' where id = i('a1') $$, '23514', null, 'só há três jeitos');
delete from produtos where id = i('c8');
update produtos set disponivel = false where id = i('c1');
select is(topo(), 'c2', 'apagado e em falta somem sozinhos');
update lojas set destaques = '{}' where id = i('a1');
select is(ver_loja('lanches') -> 'destaques', 'null'::jsonb, 'sem nenhum escolhido, a seção some');
update lojas set destaques_modo = 'nenhum' where id = i('a1');
select is(ver_loja('lanches') -> 'destaques', 'null'::jsonb, 'desligada, some também');
select entrar('');
select throws_ok($$ select mais_pedidos_da_loja(i('a1')) $$, '42501', null, 'visitante não consulta');
select throws_ok($$ select privado.mais_pedidos(i('a1')) $$, '42501', null, 'nem por dentro');

select * from finish();
rollback;
