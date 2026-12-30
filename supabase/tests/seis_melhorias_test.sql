begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(65);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', '0d', '01']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco, veiculo, placa) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100', null, null),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200', null, null),
  (i('01'), 'entregador', 'aprovado', 'Ana Souza', '11999990001', 'São Paulo', 'SP', null, 'bicicleta', null);
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, bairros, chave_pix) values
  (i('a1'), 'burger', 'Lanches', 700, true, '[{"nome": "Centro", "preco_centavos": 700}]', '52998224725'),
  (i('b1'), 'outra', 'Pizza', 500, true, '[]', null);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values
  (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2505), (i('c2'), i('b1'), 'Pizza', 'Pizzas', 4000);
insert into privado.contratos (empresa_id, cobrar_desde) values (i('a1'), '2020-01-01') on conflict (empresa_id) do update set cobrar_desde = excluded.cobrar_desde;
insert into privado.precos (empresa_id, mensalidade_centavos, comissao_bps) values (i('a1'), 0, 1000);

-- Aqui todo pedido do cardápio veio da lista do iziFood, que é o que paga comissão.
create function veio_da_lista() returns trigger language plpgsql security definer as $$
begin
  insert into privado.origem_do_pedido (pedido_id, loja_id, fonte) values (new.id, new.empresa_id, 'izifood');
  return null;
end $$;
create trigger veio_da_lista after insert on pedidos for each row when (new.origem = 'catalogo') execute function veio_da_lista();

create function pede(token text, total int, cupom text default null, retirada boolean default false, fone text default '11988887777',
  pagar forma_pagamento default 'cartao', qtd int default 2) returns void language sql as $$
  select pedir(p_token => i(token), p_slug => 'burger', p_itens => jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', qtd)),
    p_total_centavos => total, p_nome => 'Maria', p_telefone => fone,
    p_endereco => case when not retirada then 'Rua das Flores, 10' end, p_bairro => case when not retirada then 'Centro' end,
    p_pagamento => pagar, p_retirada => retirada, p_cupom => cupom)
$$;
create function ped(qual text) returns uuid language sql security definer as $$ select pedido_id from pedido_links where token = i(qual) $$;
grant execute on function pede, ped to anon, authenticated;

-- retirada
select entrar('');
select is(ver_loja('burger') -> 'endereco', 'null'::jsonb, 'sem retirada, o endereço da loja não aparece');
select throws_ok($$ select pede('11', 5010, retirada => true) $$, 'Esta loja não está com retirada no balcão agora.', 'retirada desligada não aceita');
select entrar('0b');
select throws_ok($$ update lojas set retirada = true $$, null, null, 'atendente não liga a retirada');
select entrar('0a');
select lives_ok($$ update lojas set retirada = true $$, 'dono liga');
select entrar('');
select is(ver_loja('burger') ->> 'endereco', 'Rua Augusta, 100', 'agora quem pede vê onde buscar');
select throws_ok($$ select pede('11', 5710, retirada => true) $$, 'O cardápio mudou. Confira sua sacola e envie de novo.', 'não cobra taxa na retirada');
select lives_ok($$ select pede('11', 5010, retirada => true, pagar => 'pix') $$, 'pede para retirar');
select is(acompanhar(i('11')) ->> 'loja_endereco', 'Rua Augusta, 100, São Paulo - SP', 'e acompanha com o endereço da loja');
select entrar('0b');
select is((select row(p.destino_bairro, p.taxa_centavos, c.endereco)::text from pedidos p join pedidos_cliente c on c.pedido_id = p.id where p.id = ped('11')),
  '(Retirada,0,)', 'sem endereço e sem taxa');
select throws_ok($$ select entregar_no_balcao(ped('11')) $$, 'Este pedido já foi atualizado.', 'antes de aceitar não entrega');
select confirmar_pedido(ped('11'));
select throws_ok($$ select entregar_no_balcao(ped('11')) $$, 'Confirme que o Pix caiu antes de entregar.', 'nem antes do Pix');
select confirmar_pix(ped('11'));
select throws_ok($$ select chamar_entregador(ped('11')) $$, '23514', null, 'retirada não chama entregador');
select lives_ok($$ select marcar_pronto(ped('11')) $$, 'avisa que está pronto');
select entrar('0c');
select throws_ok($$ select entregar_no_balcao(ped('11')) $$, 'Este pedido já foi atualizado.', 'outra loja não mexe');
select entrar('0b');
select lives_ok($$ select entregar_no_balcao(ped('11')) $$, 'entrega no balcão');
select throws_ok($$ select entregar_no_balcao(ped('11')) $$, 'Este pedido já foi atualizado.', 'uma vez só');
reset role;
select is((select row(base_centavos, valor_centavos)::text from privado.comissoes where pedido_id = ped('11')), '(5010,501)', 'a comissão vale na retirada');
select is(privado.novidade_do_pedido(jsonb_populate_record(p, '{"pronto": false}'), p) ->> 'titulo', 'Pedido pronto', 'quem vai buscar recebe o aviso')
  from pedidos p where id = ped('11');
select is(privado.novidade_do_pedido(jsonb_populate_record(p, '{"pronto": false}'), jsonb_populate_record(p, '{"retirada": false}')), null, 'na entrega o pronto não interessa ao cliente')
  from pedidos p where id = ped('11');
select entrar('0b');
create temp table m (id uuid); grant all on m to authenticated;
insert into m select criar_pedido(i('a1'), 'João', null, null, null, '1x Suco', 900, 500, 'dinheiro', p_retirada => true);
select is((select row(status, taxa_centavos, retirada)::text from pedidos where id = (select id from m)), '(recebido,0,t)', 'pedido de balcão anotado à mão');

-- cupom
select throws_ok($$ insert into cupons (loja_id, codigo, tipo, valor) values (i('a1'), 'BIA10', 'porcento', 10) $$, '42501', null, 'atendente não cria cupom');
select entrar('0a');
select throws_ok($$ insert into cupons (loja_id, codigo, tipo, valor) values (i('b1'), 'XYZ', 'porcento', 10) $$, '42501', null, 'nem em outra loja');
select throws_ok($$ insert into cupons (loja_id, codigo, tipo, valor) values (i('a1'), 'TUDO', 'porcento', 100) $$, '23514', null, 'cupom não zera o pedido');
select throws_ok($$ insert into cupons (loja_id, codigo, tipo, valor, minimo_centavos) values (i('a1'), 'DEZ', 'valor', 1000, 1000) $$, '23514', null, 'nem o de valor fixo');
insert into cupons (loja_id, codigo, tipo, valor) values (i('a1'), 'INSTA15', 'porcento', 15);
insert into cupons (loja_id, codigo, tipo, valor, minimo_centavos, um_por_cliente, limite) values (i('a1'), 'MENOS5', 'valor', 500, 6000, false, 2);
insert into cupons (loja_id, codigo, tipo, valor, valido_ate) values (i('a1'), 'VELHO', 'porcento', 10, current_date - 3);
select throws_ok($$ update cupons set valor = 50 $$, '42501', null, 'não muda a regra depois de divulgar');
select entrar('');
select throws_ok($$ select * from cupons $$, '42501', null, 'cliente não lê a lista de cupons');
select is(ver_loja('burger') -> 'tem_cupom', 'true', 'a loja mostra o campo de cupom');
select is(ver_loja('outra') -> 'tem_cupom', 'false', 'só quem tem cupom');
select is(ver_cupom('burger', ' insta15 '), '{"codigo": "INSTA15", "tipo": "porcento", "valor": 15, "minimo_centavos": 0}'::jsonb, 'confere o cupom em qualquer caixa');
select throws_ok($$ select ver_cupom('outra', 'INSTA15') $$, 'Este cupom não existe ou não vale mais.', 'cupom é de uma loja só');
select throws_ok($$ select ver_cupom('burger', 'VELHO') $$, 'Este cupom não existe ou não vale mais.', 'vencido não vale');
select throws_ok($$ select pede('21', 5710, 'INSTA15') $$, 'O cardápio mudou. Confira sua sacola e envie de novo.', 'o banco confere o desconto');
-- 50,10 menos 15% (7,51, sem o meio centavo) mais 7,00 de entrega
select lives_ok($$ select pede('21', 4959, 'insta15') $$, 'pede com 15% nos produtos, sem mexer na entrega');
select is(acompanhar(i('21')) -> 'desconto_centavos', '751', 'e vê o desconto');
select throws_ok($$ select pede('22', 4959, 'INSTA15') $$, 'Você já usou este cupom. Tire o cupom para continuar.', 'um por cliente');
select lives_ok($$ select cancelar_meu_pedido(i('21')) $$, 'cancelar');
select lives_ok($$ select pede('22', 4959, 'INSTA15') $$, 'devolve o cupom');
select throws_ok($$ select pede('23', 5210, 'MENOS5') $$, 'O pedido não chegou ao valor mínimo do cupom.', 'respeita o mínimo');
select lives_ok($$ select pede('23', 7015, 'MENOS5', true, qtd => 3) $$, 'desconto em reais, junto com retirada');
select lives_ok($$ select pede('24', 7015, 'MENOS5', true, qtd => 3) $$, 'mais de um por cliente quando a loja deixa');
select throws_ok($$ select pede('25', 7015, 'MENOS5', true, '11977776666', qtd => 3) $$, 'Este cupom não vale mais. Tire o cupom para continuar.', 'até o limite');
select entrar('0a');
select is((select jsonb_object_agg(x ->> 'codigo', jsonb_build_array(x -> 'usos', x -> 'vale')) from jsonb_array_elements(cupons_da_loja(i('a1'))) x),
  '{"INSTA15": [1, true], "MENOS5": [2, false], "VELHO": [0, false]}'::jsonb, 'a loja vê os usos e o que ainda vale');
select throws_ok($$ select cupons_da_loja(i('b1')) $$, '42501', null, 'só os dela');
update cupons set ativo = false where codigo = 'INSTA15';
select throws_ok($$ select ver_cupom('burger', 'INSTA15') $$, 'Este cupom não existe ou não vale mais.', 'desligado não vale');
delete from cupons where codigo = 'MENOS5';
select is((select cupom from pedidos_cliente where pedido_id = ped('23')), 'MENOS5', 'excluir não apaga dos pedidos');

-- foto, ganhos e nota
select entrar('01');
select salvar_documentos('Mãe', '11955554444', 'v1');
reset role;
insert into contas (id, nome, foto) values (i('01'), 'Ana Souza', i('01') || '/rosto.jpg') on conflict (id) do update set foto = excluded.foto;
update pedidos set status = 'coletado', confirmado_em = now(), entregador_id = i('01'), entregador_nome = 'Ana Souza' where id = ped('22');
select entrar('');
select is(acompanhar(i('22')) ->> 'entregador_foto', i('01') || '/rosto.jpg', 'quem pediu vê a foto de quem está levando');
select throws_ok($$ select avaliar_pedido(i('22'), 5) $$, 'Este pedido não pode mais ser avaliado.', 'só avalia depois da entrega');
select entrar('01');
select is(resumo_ganhos('hoje') - 'dias', '{"total": 0, "pedidos": 0}'::jsonb, 'entrega em andamento não conta');
select avancar_entrega(ped('22'), 'entregue', p_sem_codigo => true);
select is(resumo_ganhos('hoje') - 'dias', '{"total": 700, "pedidos": 1}'::jsonb, 'entregue conta a taxa inteira, sem o desconto da loja');
select throws_ok($$ select avaliacoes_da_loja(i('a1')) $$, '42501', null, 'entregador não vê as notas');
select entrar('0a');
select throws_ok($$ select resumo_ganhos('hoje') $$, '42501', null, 'loja não tem ganhos de entrega');
select entrar('');
select is(acompanhar(i('22')) ->> 'entregador_foto', null, 'depois da entrega a foto some');
select throws_ok($$ select avaliar_pedido(i('22'), 6) $$, 'Escolha de 1 a 5 estrelas.', 'nota de 1 a 5');
select throws_ok($$ select avaliar_pedido(i('99'), 5) $$, 'Este pedido não pode mais ser avaliado.', 'precisa do link do pedido');
select avaliar_pedido(i('22'), 2, 'Chegou frio');
select avaliar_pedido(i('22'), 4, ' Chegou morno ');
select avaliar_pedido(i('11'), 5);
select is(acompanhar(i('22')) ->> 'comentario', 'Chegou morno', 'dá para corrigir');
select entrar('0a');
select is(avaliacoes_da_loja(i('a1')) - 'ultimas', '{"media": 4.5, "total": 2}'::jsonb, 'a loja vê a média');
select is(jsonb_array_length(avaliacoes_da_loja(i('a1')) -> 'ultimas'), 2, 'e as últimas');
select entrar('0b');
select throws_ok($$ select avaliacoes_da_loja(i('a1')) $$, '42501', null, 'atendente não');
select entrar('');
select apagar_meus_dados(array[i('22')]);
reset role;
select is((select row(nota, comentario)::text from pedidos_cliente c join pedidos p on p.id = c.pedido_id where p.entregador_id = i('01')), '(4,)', 'apagar os dados leva o comentário e deixa a nota');
select is((select row(base_centavos, valor_centavos)::text from privado.comissoes c join pedidos p on p.id = c.pedido_id where p.entregador_id = i('01')),
  '(4259,426)', 'a comissão é sobre o valor com desconto');

-- ganhos por período, com data fixa: quarta, 16 de dezembro de 2026, 18h em São Paulo
delete from pedidos where entregador_id = i('01');
create function levou(hora text, taxa int, st status_pedido default 'entregue') returns void language sql as $$
  insert into pedidos (status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento, entregador_id, atualizado_em)
  values (st, i('a1'), 'x', 'x', 'x', 'x', 'Centro', taxa, 'pago', i('01'), hora::timestamptz) $$;
select levou('2026-12-16 00:05-03', 800), levou('2026-12-15 23:55-03', 700), levou('2026-12-16 10:00-03', 9900, 'nao_entregue'),
  levou('2026-12-10 09:00-03', 600), levou('2026-12-09 23:00-03', 500), levou('2026-12-01 00:00-03', 400), levou('2026-11-30 23:59-03', 300);
create function g(periodo text) returns jsonb language sql as $$ select privado.ganhos(i('01'), periodo, '2026-12-16 18:00-03') $$;
select is(g('hoje') - 'dias', '{"total": 800, "pedidos": 1}'::jsonb, 'ganhos de hoje');
select is(g('semana') - 'dias', '{"total": 2100, "pedidos": 3}'::jsonb, 'sete dias');
select is(g('semana') -> 'dias' -> 5, '{"dia": "2026-12-15", "total": 700, "pedidos": 1}'::jsonb, 'cada entrega no seu dia');
select is(g('mes') - 'dias', '{"total": 3000, "pedidos": 5}'::jsonb, 'e o mês');
select throws_ok($$ select g('ano') $$, 'Período inválido.', 'só os três períodos');

select * from finish();
rollback;
