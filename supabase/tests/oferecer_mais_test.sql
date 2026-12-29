begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(19);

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
create function oferta(loja text default 'lanches') returns text language sql security definer as $$
  select string_agg(right(x, 2), ' ' order by n) from jsonb_array_elements_text(ver_loja(loja) -> 'oferta' -> 'produtos') with ordinality t (x, n) $$;
grant execute on function oferta to anon, authenticated;

-- automático
select is(ver_loja('lanches') -> 'oferta', '{"titulo": "Que tal levar também?", "auto": true, "produtos": []}'::jsonb, 'já vem ligada, mesmo sem vendas');
select vender('c1', 1);
select vender('c2', 5);
select vender('c3', 2, 50);
select is(oferta(), 'c2 c3 c1', 'do que saiu em mais pedidos ao que saiu em menos');
select vender('c5', 9, 1, '61 days');
select vender('c6', 9, 1, '1 day', 'cancelado');
select is(oferta(), 'c2 c3 c1', 'venda antiga e pedido cancelado não contam');
update produtos set disponivel = false where id = i('c2');
select is(oferta(), 'c3 c1', 'item em falta sai');
update produtos set disponivel = true where id = i('c2');
select vender('d1', 9, 1, '1 day', 'entregue', 'b1');
select is(oferta('outra'), 'd1', 'cada loja conta as próprias vendas');

-- a loja escolhe
select entrar('0b');
select throws_ok($$ update lojas set oferta_modo = 'nenhum' where id = i('a1') $$, '42501', null, 'atendente não muda');
select entrar('0c');
update lojas set oferta_modo = 'nenhum' where id = i('a1');
select isnt(ver_loja('lanches') -> 'oferta', 'null'::jsonb, 'outra loja também não');
select entrar('0a');
select lives_ok($$ update lojas set oferta_modo = 'escolhidos', oferta = array[i('c8'), i('c1'), i('d1'), i('c2')], oferta_titulo = ' Vai uma bebida? ' where id = i('a1') $$, 'o dono escolhe');
select is(oferta(), 'c8 c1 c2', 'na ordem escolhida, e só o que é da loja');
select is(ver_loja('lanches') #>> '{oferta,titulo}', 'Vai uma bebida?', 'com o título que ela deu');
select is(ver_loja('lanches') #>> '{oferta,auto}', 'false', 'e o aparelho sabe que foi ela quem escolheu');
select throws_ok($$ update lojas set oferta_titulo = ' x ' where id = i('a1') $$, '23514', null, 'título curto demais');
select throws_ok($$ update lojas set oferta = array_fill(i('c1'), array[7]) where id = i('a1') $$, '23514', null, 'até seis');
select throws_ok($$ update lojas set oferta_modo = 'outro' where id = i('a1') $$, '23514', null, 'só há três jeitos');
delete from produtos where id = i('c8');
update produtos set disponivel = false where id = i('c1');
select is(oferta(), 'c2', 'apagado e em falta somem sozinhos');
update lojas set oferta_modo = 'nenhum' where id = i('a1');
select is(ver_loja('lanches') -> 'oferta', 'null'::jsonb, 'desligada, não oferece nada');
select entrar('');
select is(ver_loja('outra') #>> '{oferta,auto}', 'true', 'visitante recebe a oferta com o cardápio');
select throws_ok($$ update lojas set oferta_modo = 'nenhum' $$, '42501', null, 'e não muda nada');
select throws_ok($$ select privado.oferta(l) from lojas l $$, '42501', null, 'nem chama por dentro');

select * from finish();
rollback;
