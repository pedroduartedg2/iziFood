begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'dono@p.dev'), ('00000000-0000-0000-0000-00000000000b', 'moto@p.dev'), ('00000000-0000-0000-0000-00000000000c', 'outro@p.dev');
insert into public.perfis (id, tipo, nome, telefone, endereco, cidade, uf, situacao) values
  ('00000000-0000-0000-0000-0000000000f1', 'empresa', 'Loja Um', '32999990001', 'Rua A, 1', 'Tombos', 'MG', 'aprovado'),
  ('00000000-0000-0000-0000-0000000000f2', 'empresa', 'Loja Dois', '32999990002', 'Rua B, 2', 'Carangola', 'MG', 'aprovado');
insert into public.perfis (id, tipo, nome, telefone, cidade, uf, veiculo, situacao) values
  ('00000000-0000-0000-0000-00000000000b', 'entregador', 'Moto Boy', '32999990003', 'Tombos', 'MG', 'bicicleta', 'aprovado');
insert into public.equipe (empresa_id, usuario_id, papel, nome) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'dono', 'Dona'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-00000000000c', 'dono', 'Outra');
insert into public.lojas (id, slug, categoria, taxa_centavos, aberta) values
  ('00000000-0000-0000-0000-0000000000f1', 'loja-um-picos', 'Lanches', 500, true),
  ('00000000-0000-0000-0000-0000000000f2', 'loja-dois-picos', 'Pizza', 500, false);
insert into public.produtos (loja_id, nome, categoria, preco_centavos, descricao) values
  ('00000000-0000-0000-0000-0000000000f1', 'Açaí Zumbizado', 'Doces', 1500, null),
  ('00000000-0000-0000-0000-0000000000f2', 'Tigela', 'Doces', 1800, 'Com açaí zumbizado e banana');

create function pg_temp.pedido(n int, loja text) returns uuid language plpgsql as $$
declare novo uuid;
begin
  insert into public.pedidos (origem, status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento, entregador_id)
  values ('catalogo', 'entregue', loja::uuid, 'Loja', '32999990001', 'Rua A, 1', 'tombos-mg', 'Centro', 0, 'dinheiro', '00000000-0000-0000-0000-00000000000b')
  returning id into novo;
  insert into public.pedidos_cliente (pedido_id, nome, telefone, itens, valor_centavos) values (novo, 'Cliente ' || n, '32988880000', '1x', 1000);
  return novo;
end $$;
set local session_replication_role = replica; -- só para montar pedidos já entregues
create temp table feitos as select n, pg_temp.pedido(n, '00000000-0000-0000-0000-0000000000f1') as id from generate_series(1, 6) n;
set local session_replication_role = origin;

-- ---------------------------------------------------------------- notas
select is((select total from privado.nota_da_loja('00000000-0000-0000-0000-0000000000f1')), 0, 'sem nota ainda');
update public.pedidos_cliente set nota = 5, nota_entrega = 4 where pedido_id in (select id from feitos where n <= 5);
update public.pedidos_cliente set nota = 2 where pedido_id = (select id from feitos where n = 6);
select results_eq($$ select * from privado.nota_da_loja('00000000-0000-0000-0000-0000000000f1') $$, $$ values (4.5, 6) $$, 'a média da loja sai do placar');
select results_eq($$ select * from privado.nota_do_entregador('00000000-0000-0000-0000-00000000000b') $$, $$ values (4.0, 5) $$, 'e a do entregador também');
select is(privado.notas_da_loja('00000000-0000-0000-0000-0000000000f1'), '[5, 0, 0, 1, 0]'::jsonb, 'quantas de cada nota');
update public.pedidos_cliente set nota = 5 where pedido_id = (select id from feitos where n = 6);
select results_eq($$ select * from privado.nota_da_loja('00000000-0000-0000-0000-0000000000f1') $$, $$ values (5.0, 6) $$, 'quem muda a nota não conta duas vezes');
delete from public.pedidos_cliente where pedido_id = (select id from feitos where n = 1);
select results_eq($$ select * from privado.nota_da_loja('00000000-0000-0000-0000-0000000000f1') $$, $$ values (5.0, 5) $$, 'nota apagada sai da conta');
select is((select avaliacao from public.listar_lojas() where slug = 'loja-um-picos'), '{"media": 5.0, "total": 5}'::jsonb, 'a lista mostra a mesma nota');
delete from public.pedidos_cliente where pedido_id = (select id from feitos where n = 2);
select is((select avaliacao from public.listar_lojas() where slug = 'loja-um-picos'), null, 'com menos de 5 notas, a lista não mostra');
select ok(not has_table_privilege('authenticated', 'privado.placares', 'select, insert, update'), 'ninguém mexe no placar');

-- ---------------------------------------------------------------- busca
select results_eq($$ select nome from public.buscar_produtos('ACAI zumbizados') $$, $$ values ('Açaí Zumbizado'), ('Tigela') $$,
  'acha sem acento e no plural, com a loja aberta primeiro');
select results_eq($$ select nome from public.buscar_produtos('zumbizado', 'carangola-mg') $$, $$ values ('Tigela') $$, 'só na cidade escolhida');
select is_empty($$ select 1 from public.buscar_produtos('zumbizado pizza') $$, 'precisa ter todas as palavras');
select lives_ok($$ update public.produtos set descricao = 'Com granola crocante' where nome = 'Açaí Zumbizado' $$, 'mudar o produto');
select results_eq($$ select nome from public.buscar_produtos('granola crocante') $$, $$ values ('Açaí Zumbizado') $$, 'muda também a busca');

-- ---------------------------------------------------------------- marca do painel
create function pg_temp.marca(quem text, perfil text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', quem, 'role', 'authenticated')::text, true);
  set local role authenticated;
  m := public.marca_do_painel(perfil::uuid);
  reset role;
  return m;
end $$;
create temp table antes as select
  pg_temp.marca('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000f1') as dona,
  pg_temp.marca('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000f2') as outra;
select is(pg_temp.marca('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000f1'), (select dona from antes), 'nada mudou, marca igual');
update public.pedidos_cliente set nota = 3 where pedido_id = (select id from feitos where n = 3);
select isnt(pg_temp.marca('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000f1'), (select dona from antes), 'mudou um pedido, muda a marca');
select is(pg_temp.marca('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000f2'), (select outra from antes), 'outra loja não percebe nada');
select is(pg_temp.marca('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000000f1'), (select outra from antes), 'nem perguntando pela loja alheia');
select ok(not has_function_privilege('anon', 'public.marca_do_painel(uuid)', 'execute'), 'visitante não pergunta');

select * from finish();
rollback;
