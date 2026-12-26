begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(36);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'loja@teste.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'outraloja@teste.dev'),
  ('00000000-0000-0000-0000-000000000001', 'ana@teste.dev');

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || id, true);
$$;
grant execute on function entrar to authenticated;
create function cnh() returns text language sql as $$
  insert into storage.objects (bucket_id, name) values ('cnh', auth.uid() || '/' || gen_random_uuid() || '.pdf') returning name $$;
grant execute on function cnh to authenticated;
-- Empresa com o mesmo id da conta, para os testes ficarem curtos.
create function empresa(nome text, telefone text, cidade text, uf text, endereco text) returns void
language sql security definer as $$
  insert into perfis (id, tipo, nome, telefone, cidade, uf, endereco)
  values (auth.uid(), 'empresa', nome, telefone, cidade, uf, endereco);
  insert into equipe (empresa_id, usuario_id, papel, nome) values (auth.uid(), auth.uid(), 'dono', 'Dono');
$$;
grant execute on function empresa to authenticated;

-- Atalho: pede X-Burger (25,00) pela quantidade e mostra o total informado.
create function pede(token int, total int, quantidade int default 2, produto text default 'c1') returns void
language sql as $$
  select pedir(('00000000-0000-0000-0000-0000000000' || token)::uuid, 'burger-do-ze',
    jsonb_build_array(jsonb_build_object('produto_id', '00000000-0000-0000-0000-0000000000' || produto,
      'quantidade', quantidade, 'observacao', 'sem cebola')),
    total, 'Maria', '11988887777', 'Rua das Flores, 10', 'Pinheiros', 'dinheiro', p_troco_centavos => 10000)
$$;
grant execute on function pede to anon, authenticated;

set local role authenticated;
select entrar('01');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Ana Souza', '11999990001', 'São Paulo', 'SP', 'moto');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
update perfis set online = true where id = auth.uid();
select throws_ok($$ insert into lojas (id, slug, categoria, taxa_centavos) values (auth.uid(), 'loja-da-ana', 'Lanches', 0) $$,
  '42501', null, 'entregador não abre loja');

select entrar('0b');
select empresa('Outra Loja', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into lojas (id, slug, categoria, taxa_centavos) values (auth.uid(), 'outra-loja', 'Pizza', 500);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values
  ('00000000-0000-0000-0000-0000000000c9', auth.uid(), 'Pizza', 'Pizzas', 2500);

select entrar('0a');
select empresa('Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100');
insert into lojas (id, slug, categoria, taxa_centavos, minimo_centavos) values
  (auth.uid(), 'burger-do-ze', 'Lanches', 700, 3000);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values
  ('00000000-0000-0000-0000-0000000000c1', auth.uid(), 'X-Burger', 'Lanches', 2500),
  ('00000000-0000-0000-0000-0000000000c2', auth.uid(), 'Guaraná', 'Bebidas', 800);
update produtos set disponivel = false where nome = 'Guaraná';

select is((select count(*)::int from produtos), 2, 'loja só vê os próprios produtos');
select throws_ok($$ insert into produtos (loja_id, nome, categoria, preco_centavos)
  values ('00000000-0000-0000-0000-00000000000b', 'Intruso', 'X1', 100) $$, '42501', null, 'não cria produto em outra loja');
select throws_ok($$ insert into produtos (loja_id, nome, categoria, preco_centavos, foto)
  values (auth.uid(), 'Foto', 'X1', 100, '00000000-0000-0000-0000-00000000000b/a.webp') $$, '23514', null,
  'não usa foto de outra loja');
select lives_ok($$ insert into produtos (loja_id, nome, categoria, preco_centavos, foto)
  values (auth.uid(), 'Da galeria', 'Pizzas', 1000, '/galeria/pizza-atum.webp') $$, 'usa foto pronta da galeria');
select throws_ok($$ update produtos set foto = '/galeria/../x.webp' where nome = 'Da galeria' $$, '23514', null, 'mas não outro endereço do site');
select throws_ok($$ update produtos set foto = 'https://outro.site/galeria/x.webp' where nome = 'Da galeria' $$, '23514', null, 'nem de fora');
delete from produtos where nome = 'Da galeria';

select lives_ok($$ insert into storage.objects (bucket_id, name) values ('produtos', auth.uid() || '/x.jpg') $$, 'envia foto na própria pasta');
select throws_ok($$ insert into storage.objects (bucket_id, name)
  values ('produtos', '00000000-0000-0000-0000-00000000000b/x.jpg') $$, '42501', null, 'e não na de outra loja');

-- Cliente sem login
reset role;
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role anon;
select throws_ok($$ select * from produtos $$, '42501', null, 'cliente não lê tabelas');
select throws_ok($$ select * from pedido_links $$, '42501', null, 'nem os links dos pedidos');
select throws_ok($$ select confirmar_pedido(gen_random_uuid()) $$, '42501', null, 'nem confirma pedido');
select is((select count(*)::int from listar_lojas()), 0, 'loja em análise não aparece na lista');
select is(jsonb_array_length(ver_loja('burger-do-ze') -> 'produtos'), 1, 'produto indisponível não aparece');
select is(ver_loja('nao-existe'), null, 'loja inexistente devolve nulo');
select throws_ok($$ select pede(21, 5700) $$, 'P0001', 'A loja está fechada agora.', 'loja fechada não recebe');

reset role;
update lojas set aberta = true;
update perfis set situacao = 'aprovado';
set local role anon;
select throws_ok($$ select pede(21, 5000) $$, 'P0001', null, 'total diferente do real é recusado');
select throws_ok($$ select pede(21, 3200, 1) $$, 'P0001', 'O pedido não chegou ao valor mínimo da loja.', 'respeita o mínimo');
select throws_ok($$ select pede(21, 5700, 2, 'c9') $$, 'P0001', null, 'produto de outra loja é recusado');
select throws_ok($$ select pede(21, 5700, 2, 'c2') $$, 'P0001', null, 'produto indisponível é recusado');
select throws_ok($$ select pede(21, -4300, -2) $$, 'P0001', null, 'quantidade negativa é recusada');
select lives_ok($$ select pede(21, 5700) $$, 'pedido certo entra');
select lives_ok($$ select pede(21, 5700) $$, 'reenviar o mesmo pedido não dá erro');
select is(acompanhar('00000000-0000-0000-0000-000000000021') ->> 'confirmado', 'false', 'cliente acompanha pelo link');
select ok(acompanhar('00000000-0000-0000-0000-000000000021')::text !~ 'Flores|11988887777', 'link não expõe endereço nem telefone');
select is(acompanhar(gen_random_uuid()), null, 'link errado não mostra nada');

set local role authenticated;
select entrar('0a');
select is((select count(*)::int from pedidos), 1, 'e não duplica');
select is((select itens || ' = ' || valor_centavos from pedidos_cliente), '2x X-Burger (sem cebola) = 5700', 'loja vê itens e total');
select is((select titulo from avisos), 'Novo pedido: R$ 57,00', 'loja é avisada');
select confirmar_pedido((select id from pedidos));
select throws_ok($$ select cancelar_meu_pedido('00000000-0000-0000-0000-000000000021') $$, 'P0001', null,
  'cliente não cancela depois da confirmação');
select chamar_entregador((select id from pedidos));
select entrar('01');
select aceitar_pedido((select id from pedidos));
select is(acompanhar('00000000-0000-0000-0000-000000000021') ->> 'entregador_nome', 'Ana', 'cliente vê o primeiro nome do entregador');
select throws_ok($$ select * from pedido_links $$, '42501', null, 'entregador não vê o link do cliente');

-- Cancelamento pelo cliente e limite de pedidos sem confirmação
select pede(22, 5700), pede(23, 5700), pede(24, 5700);
select throws_ok($$ select pede(25, 5700) $$, 'P0001', 'Você já tem pedidos esperando a confirmação desta loja.', 'freia pedidos em série');
select lives_ok($$ select cancelar_meu_pedido('00000000-0000-0000-0000-000000000022') $$, 'cliente cancela antes da confirmação');
select entrar('0a');
select is((select titulo from avisos order by id desc limit 1), 'Cliente cancelou o pedido', 'e a loja é avisada');
select throws_ok($$ select confirmar_pedido((select id from pedidos where status = 'cancelado')) $$, 'P0001', null,
  'loja não confirma pedido cancelado');

reset role;
select * from finish();
rollback;
