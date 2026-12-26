begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(26);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', i(id), 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Pizza Boa', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos) values (i('a1'), 'pizza-boa', 'Pizza', 500), (i('b1'), 'outra', 'Pizza', 500);
insert into produtos (id, loja_id, nome, categoria, preco_centavos, disponivel, criado_em) values
  (i('c1'), i('a1'), 'Calabresa', 'Pizzas', 4000, true, '2026-01-01'), (i('c2'), i('a1'), 'Mussarela', 'Pizzas', 4000, true, '2026-01-01'),
  (i('c3'), i('a1'), 'Atum', 'Pizzas', 4000, true, '2026-01-01'), (i('c4'), i('a1'), 'Suco', 'Bebidas', 800, true, '2026-01-01'),
  (i('c5'), i('a1'), 'Fora do cardápio', 'Pizzas', 4000, false, '2026-01-01'), (i('c6'), i('a1'), 'Novidade', 'Pizzas', 4000, true, now());

create function vender(loja text, hora timestamptz, fone text, produto text default 'Calabresa', nome text default null, opcoes text default null,
  st status_pedido default 'entregue', quem text default 'Marina') returns uuid language plpgsql as $$
declare p uuid;
begin
  insert into pedidos (status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento, criado_em, atualizado_em)
  values (st, i(loja), 'x', 'x', 'x', 'x', 'Centro', 500, 'cartao', hora, hora + interval '40 minutes') returning id into p;
  insert into pedidos_cliente (pedido_id, nome, telefone, endereco, itens, valor_centavos) values (p, quem, fone, 'Av. Brasil, 1200', 'itens', 4500);
  insert into pedido_itens (pedido_id, produto_id, nome, opcoes, preco_centavos, quantidade)
  values (p, (select id from produtos x where x.nome = produto), coalesce(vender.nome, produto), vender.opcoes, 4000, 1);
  return p;
end $$;

-- Hoje é quarta, 16 de dezembro de 2026, 18h. A janela vai de 18 de novembro a 15 de dezembro.
create function rel() returns jsonb language sql as $$ select privado.relatorio(i('a1'), '2026-12-16 18:00-03') $$;
select is(rel() -> 'pedidos', '0'::jsonb, 'loja sem venda');
select is(jsonb_array_length(rel() -> 'dias'), 7, 'os sete dias aparecem sempre');
select vender('a1', '2026-10-01 20:00-03', '11911110001');                                             -- antes: já era cliente
select vender('a1', '2026-11-18 00:10-03', '11911110001');                                             -- primeiro dia da janela, quarta
select vender('a1', '2026-12-12 20:15-03', '11911110002', null, 'Meio a meio: Atum + Calabresa');       -- sábado
select vender('a1', '2026-12-12 20:40-03', '11911110002', null, 'Combo', 'Calabresa Grande, Suco');     -- a mesma pessoa
select vender('a1', '2026-12-13 20:00-03', null);                                                      -- balcão, sem celular
select vender('a1', '2026-12-16 12:00-03', '11911110003');                                             -- hoje ainda não conta
select vender('a1', '2026-12-13 21:00-03', '11911110004', st => 'cancelado');
select vender('b1', '2026-12-13 21:00-03', '11911110005');
select is(rel() -> 'pedidos', '4'::jsonb, 'conta as 4 semanas até ontem, só o entregue desta loja');
select is(rel() -> 'horas', '[{"hora": 0, "pedidos": 1}, {"hora": 20, "pedidos": 3}]'::jsonb, 'na hora da loja');
select is(rel() -> 'dias' -> 6, '{"dia": 6, "total": 9000, "pedidos": 2}'::jsonb, 'sábado');
select is(rel() -> 'parados', '["Mussarela"]'::jsonb, 'dentro de combo e de meio a meio também saiu, e item novo ou em falta não conta');
select is((rel() ->> 'clientes') || ' ' || (rel() ->> 'novos'), '2 1', 'quem já tinha pedido antes não é novo');

-- quem quer receber
create temp table k (n text, token uuid);
grant all on k to anon, authenticated;
do $$ declare p uuid; begin
  delete from pedidos;
  for n in 1..3 loop perform vender('a1', now() - n * interval '30 days', '11911110001', case when n = 1 then 'Suco' else 'Calabresa' end); end loop;
  p := vender('a1', now() - interval '25 days', '11911110001');
  insert into pedido_links (pedido_id, token) values (p, gen_random_uuid()) on conflict do nothing;
  insert into k select 'some', token from pedido_links where pedido_id = p;
  for n in 1..2 loop perform vender('a1', now() - n * interval '40 days', '11911110002'); end loop; -- não disse que quer
  for n in 0..2 loop perform vender('a1', now() - n * interval '15 days', '11911110003'); end loop; -- segue pedindo
  perform vender('a1', now() - interval '40 days', '11911110004'); -- pediu uma vez só
  for n in 1..2 loop perform vender('a1', now() - interval '200 days' - n * interval '1 day', '11911110005'); end loop; -- faz tempo demais
  for n in 1..2 loop perform vender('a1', now() - n * interval '40 days', '11911110006'); end loop; -- voltou agora
  perform vender('a1', now(), '11911110006', st => 'recebido');
end $$;
select is((select string_agg(telefone, ',' order by telefone) from privado.sumidos(i('a1'))), '11911110001,11911110002', 'só quem pedia e parou');
select is((select preferido || ' ' || pedidos from privado.sumidos(i('a1')) where telefone = '11911110001'), 'Calabresa 4', 'com o que a pessoa mais pede');
select entrar('');
select is(acompanhar((select token from k)) -> 'novidades', 'false'::jsonb, 'começa desligado');
select throws_ok($$ select querer_novidades(gen_random_uuid(), true) $$, 'P0001', null, 'link que não existe');
select lives_ok($$ select querer_novidades((select token from k), true) $$, 'quem pediu liga, sem conta');
select lives_ok($$ select querer_novidades((select token from k), true) $$, 'ligar de novo não dá erro');
select is(acompanhar((select token from k)) -> 'novidades', 'true'::jsonb, 'fica ligado');
select throws_ok($$ select relatorio_da_loja(i('a1')) $$, '42501', null, 'visitante não vê relatório');

select entrar('0b');
select throws_ok($$ select relatorio_da_loja(i('a1')) $$, '42501', null, 'atendente não vê');
select entrar('0c');
select throws_ok($$ select relatorio_da_loja(i('a1')) $$, '42501', null, 'nem outra loja');
select throws_ok($$ select chamei_cliente(i('a1'), '11911110001', true) $$, '42501', null, 'nem mexe na lista');
select entrar('0a');
select is((relatorio_da_loja(i('a1')) -> 'sumidos') - 'lista', '{"total": 2, "aceitaram": 1}'::jsonb, 'conta os dois');
select is(relatorio_da_loja(i('a1')) #>> '{sumidos,lista,0,telefone}', '11911110001', 'mas só mostra o contato de quem aceitou');
select is(jsonb_array_length(relatorio_da_loja(i('a1')) #> '{sumidos,lista}'), 1, 'e mais ninguém');
select chamei_cliente(i('a1'), '11911110001');
select is(relatorio_da_loja(i('a1')) #> '{sumidos,lista}', '[]'::jsonb, 'chamou, sai da lista por um mês');
reset role;
update privado.novidades set chamado_em = now() - interval '31 days';
select entrar('0a');
select is(jsonb_array_length(relatorio_da_loja(i('a1')) #> '{sumidos,lista}'), 1, 'depois volta');
select chamei_cliente(i('a1'), '11911110001', true);
reset role;
select is((select count(*)::int from privado.novidades), 0, 'pediu para parar: sai de vez');
select querer_novidades((select token from k), true);
update pedidos_cliente set telefone = null where pedido_id = (select pedido_id from pedido_links where token = (select token from k));
select is((select count(*)::int from privado.novidades), 0, 'apagou os dados: sai também');
select is(acompanhar((select token from k)) -> 'novidades', 'null'::jsonb, 'sem celular, nem pergunta');

select * from finish();
rollback;
