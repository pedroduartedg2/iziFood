begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(37);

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

create function vender(quando timestamptz, fone text, valor int, de text default 'catalogo', st status_pedido default 'entregue', loja text default 'a1') returns uuid
language plpgsql as $$
declare
  p uuid;
  k uuid := gen_random_uuid();
begin
  insert into pedidos (status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento, origem, criado_em, atualizado_em)
  values (st, i(loja), 'x', 'x', 'x', 'x', 'Centro', 500, 'cartao', de, quando, quando) returning id into p;
  insert into pedidos_cliente (pedido_id, nome, telefone, endereco, itens, valor_centavos) values (p, 'Marina', fone, 'Av. Brasil, 1200', 'itens', valor);
  insert into pedido_links (token, pedido_id) values (k, p);
  return k;
end $$;
create function marcar(k uuid, o jsonb) returns void language sql as $$ select origem_do_meu_pedido(k, o) $$;
create function em(dias int default 30) returns jsonb language sql as $$ select privado.campanhas_em(i('a1'), dias) $$;

-- Quem visita, sem conta.
select entrar('');
select lives_ok($$ select visitar_loja('pizza-boa', '{"fonte":"instagram","meio":"stories","campanha":"Promoção de Natal","anuncio":"post 1"}') $$, 'visita sem conta');
select visitar_loja('pizza-boa', '{"fonte":"instagram","meio":"stories","campanha":"promocao-de-natal","anuncio":"post 1"}');
select visitar_loja('pizza-boa', '{"fonte":"Instagram","meio":"CPC","campanha":"promocao_de_natal"}');
select visitar_loja('pizza-boa', '{"fonte":"whatsapp"}');
select visitar_loja('pizza-boa', '{}');
select lives_ok($$ select visitar_loja('nao-existe', '{"fonte":"google"}') $$, 'loja que não existe não dá erro');
select throws_ok($$ select campanhas_da_loja(i('a1'), 30) $$, '42501', null, 'sem conta não vê as campanhas');
reset role;

select is((select count(*)::int from privado.campanhas), 1, 'o mesmo nome escrito de três jeitos é uma campanha só');
select is((select chave from privado.campanhas), 'promocao-de-natal', 'o nome do link não tem acento');
select is((select nome from privado.campanhas), 'Promoção de Natal', 'guarda como veio primeiro');
select is((select visitas from privado.visitas_da_loja where anuncio = 'post 1'), 2, 'soma na mesma linha');
select is((em() -> 'visitas')::int, 5, 'todas as visitas');
select is((select count(*)::int from privado.visitas_da_loja where fonte = 'direto'), 1, 'sem nada é link direto');

-- A equipe da loja não conta como visita.
select entrar('0a');
select visitar_loja('pizza-boa', '{"fonte":"instagram"}');
reset role;
select is((em() -> 'visitas')::int, 5, 'quem trabalha na loja não conta');
update lojas set demonstracao = true where slug = 'outra';
select visitar_loja('outra', '{"fonte":"instagram"}');
select is((select count(*)::int from privado.visitas_da_loja where loja_id = i('b1')), 0, 'loja de demonstração não conta');
update lojas set demonstracao = false where slug = 'outra';

-- Pedidos.
select vender(now() - interval '60 days', '11911110001', 1000);
create temp table k as select vender(now() - interval '10 minutes', '11911110001', 5000) as velho, vender(now() - interval '5 minutes', '11911110002', 3000) as novo,
  vender(now() - interval '4 minutes', '11911110003', 2000) as zap, vender(now() - interval '3 minutes', '11911110004', 9000, 'balcao') as balcao,
  vender(now() - interval '2 minutes', '11911110005', 7000, 'catalogo', 'cancelado') as cancelado, vender(now() - interval '3 hours', '11911110006', 400) as antigo;
grant select on k to anon;
select entrar('');
select origem_do_meu_pedido(velho, '{"fonte":"instagram","meio":"stories","campanha":"promocao-de-natal","anuncio":"post 1"}') from k;
select origem_do_meu_pedido(novo, '{"fonte":"instagram","meio":"cpc","campanha":"promocao-de-natal","termo":"pizza perto"}') from k;
select origem_do_meu_pedido(novo, '{"fonte":"google"}') from k;
select origem_do_meu_pedido(zap, '{"fonte":"whatsapp"}') from k;
select origem_do_meu_pedido(balcao, '{"fonte":"google"}') from k;
select origem_do_meu_pedido(cancelado, '{"fonte":"google","campanha":"promocao-de-natal"}') from k;
select origem_do_meu_pedido(antigo, '{"fonte":"google"}') from k;
select lives_ok($$ select origem_do_meu_pedido(gen_random_uuid(), '{"fonte":"google"}') $$, 'pedido que não existe não dá erro');
reset role;

select is((select count(*)::int from privado.origem_do_pedido), 4, 'balcão e pedido de horas atrás ficam de fora');
select is((select o.fonte from privado.origem_do_pedido o join pedido_links l using (pedido_id) join k on k.novo = l.token), 'instagram', 'só vale a primeira vez');
select is((em() -> 'total')::int, 10400, 'soma só o que foi entregue pelo cardápio');
select is((em() -> 'pedidos')::int, 4, 'quatro pedidos');
select is((em() -> 'sem_origem')::int, 1, 'o que não foi anotado aparece à parte');
select is(em() -> 'de_campanha', '{"total": 8000, "pedidos": 2, "novos": 1}'::jsonb, 'o que veio de campanha, com cliente novo');
select is(em() #> '{campanhas,0}' ->> 'visitas', '3', 'visitas da campanha');
select is((em() #>> '{campanhas,0,pedidos}')::int, 2, 'pedidos da campanha');
select is(em() #> '{campanhas,0,fontes}', '["instagram"]'::jsonb, 'onde a campanha apareceu');
select is((select x from jsonb_array_elements(em() -> 'origens') x where x ->> 'fonte' = 'instagram' and (x ->> 'pago')::boolean),
  '{"fonte": "instagram", "pago": true, "visitas": 1, "pedidos": 1, "total": 3000, "novos": 1}'::jsonb, 'anúncio fica separado do que é de graça');
select is((privado.campanhas_em(i('a1'), 90) -> 'total')::int, 11400, 'em 90 dias entra o de dois meses atrás');
select throws_ok($$ select em(15) $$, 'Período inválido.', 'período que não existe');

-- A loja cuida das campanhas.
select entrar('0a');
select is(criar_campanha(i('a1'), ' Dia  das Mães! '), 'dia-das-maes', 'cria e devolve o nome do link');
select throws_ok($$ select criar_campanha(i('a1'), 'dia das maes') $$, 'Você já tem uma campanha com esse nome.', 'não repete');
select throws_ok($$ select criar_campanha(i('a1'), ' ! ') $$, 'Dê um nome para a campanha, com pelo menos 2 letras.', 'pede um nome');
select is(jsonb_array_length(campanhas_da_loja(i('a1'), 7) -> 'campanhas'), 2, 'a que ainda não teve visita aparece');
select ajustar_campanha(i('a1'), 'promocao-de-natal', 'Natal 2026', 2000);
select is((select jsonb_build_object('nome', x -> 'nome', 'gasto', x -> 'gasto', 'pedidos', x -> 'pedidos', 'visitas', x -> 'visitas', 'dias', jsonb_array_length(x -> 'dias'),
    'anuncios', x -> 'anuncios', 'termos', x -> 'termos') from ver_campanha(i('a1'), 'promocao-de-natal') x),
  '{"nome": "Natal 2026", "gasto": 2000, "pedidos": 2, "visitas": 3, "dias": 14,
    "anuncios": [{"nome": "post 1", "visitas": 2, "pedidos": 1, "total": 5000}], "termos": [{"nome": "pizza perto", "pedidos": 1, "total": 3000}]}'::jsonb, 'a campanha por dentro');
select tirar_campanha(i('a1'), 'dia-das-maes');
select tirar_campanha(i('a1'), 'promocao-de-natal');
select is(jsonb_array_length(campanhas_da_loja(i('a1'), 7) -> 'campanhas'), 0, 'tira da lista');
select is((campanhas_da_loja(i('a1'), 7) #>> '{de_campanha,total}')::int, 8000, 'a venda continua na conta');
select entrar('0b');
select throws_ok($$ select campanhas_da_loja(i('a1'), 7) $$, '42501', null, 'atendente não vê');
select entrar('0c');
select throws_ok($$ select ver_campanha(i('a1'), 'promocao-de-natal') $$, '42501', null, 'dono de outra loja não vê');
select throws_ok($$ select ajustar_campanha(i('a1'), 'promocao-de-natal', 'Minha', 1) $$, '42501', null, 'nem muda');
select throws_ok($$ select tirar_campanha(i('a1'), 'promocao-de-natal') $$, '42501', null, 'nem tira');
select entrar('');
reset role;

-- Freios.
insert into privado.campanhas (loja_id, chave, nome) select i('b1'), 'c' || n, 'c' from generate_series(1, 300) n;
select visitar_loja('outra', '{"fonte":"instagram","campanha":"mais uma"}');
select is((select campanha from privado.visitas_da_loja where loja_id = i('b1')), '', 'depois de 300 nomes, conta só a fonte');
insert into privado.visitas_da_loja (loja_id, dia, fonte) select i('b1'), dia, 'x' || n from privado.visitas_da_loja v, generate_series(1, 300) n where v.loja_id = i('b1');
select visitar_loja('outra', '{"fonte":"inventada"}');
select is((select count(*)::int from privado.visitas_da_loja where loja_id = i('b1') and fonte = 'outros'), 1, 'depois de 300 linhas no dia, junta em outros');

select * from finish();
rollback;
