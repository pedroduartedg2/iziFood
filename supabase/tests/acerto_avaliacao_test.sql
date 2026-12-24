begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

create function i(x text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || x)::uuid $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims', case when id = '' then '' else json_build_object('sub', i(id), 'role', 'authenticated')::text end, true);
  select set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create temp table t (nome text primary key, id uuid);
grant all on t to anon, authenticated;
create function ped(x text) returns uuid language sql stable as $$ select id from t where nome = x $$;
grant execute on function i, entrar, ped to anon, authenticated;

insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '01', '02', 'ad']) x;
insert into privado.administradores values (i('ad'));
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra Loja', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe (empresa_id, usuario_id, papel, nome) values (i('a1'), i('0a'), 'dono', 'Zé'), (i('b1'), i('0b'), 'dono', 'Bia');
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, veiculo) values
  (i('01'), 'entregador', 'aprovado', 'Ana', '11999990001', 'São Paulo', 'SP', 'bicicleta'),
  (i('02'), 'entregador', 'aprovado', 'Beto', '11999990002', 'São Paulo', 'SP', 'bicicleta');
insert into privado.entregador_documentos (entregador_id, contato_nome, contato_telefone, aceite_versao)
  select i(x), 'Mãe', '11955554444', 'v1' from unnest(array['01', '02']) x;

-- Pedido de R$ 42,00 (R$ 2,00 de entrega) que a Ana leva até a etapa pedida.
create function leva(p_nome text, dono text, pagar forma_pagamento, troco int default null, valor int default 4200, taxa int default 200)
returns void language plpgsql as $$
begin
  perform entrar(dono);
  insert into t select p_nome, criar_pedido(i(case dono when '0a' then 'a1' else 'b1' end), 'Maria', '11988887777', 'Rua das Flores, 10',
    'Pinheiros', '1x Lanche', valor, taxa, pagar, null, troco);
  perform entrar('01');
  perform aceitar_pedido(ped(p_nome));
  perform avancar_entrega(ped(p_nome), 'na_loja');
end $$;
grant execute on function leva to authenticated;
create function acerto(x text) returns text language sql stable as $$
  select row(troco_da_loja, devolver_centavos, devolvido_em is not null, contestado_em is not null, acertado_em is not null)::text
  from pedidos where id = ped(x) $$;
grant execute on function acerto to authenticated;

-- a conta: lanche de 40, entrega de 2, nota de 50
select leva('loja', '0a', 'dinheiro', 5000);
select avancar_entrega(ped('loja'), 'coletado', true);
select avancar_entrega(ped('loja'), 'entregue');
select is(acerto('loja'), '(t,4800,f,f,f)', 'troco da loja: devolve 48');
select is(resumo_ganhos('hoje') - 'dias', '{"total": 0, "pedidos": 0}'::jsonb, 'a taxa espera o acerto');
select entrar('0a');
select is((select corpo from avisos where tipo = 'coletado'), 'Pedido nº ' || (select numero from pedidos where id = ped('loja')) || ': Ana está indo até o cliente. Levou R$ 8,00 de troco da loja.', 'a loja sabe quem deu o troco');
select ok((select corpo like '%Vai voltar com R$ 48,00.' from avisos where tipo = 'entregue'), 'e quanto volta');

select leva('dele', '0a', 'dinheiro', 5000);
select avancar_entrega(ped('dele'), 'coletado', false);
select avancar_entrega(ped('dele'), 'entregue');
select is(acerto('dele'), '(f,4000,f,f,f)', 'troco do entregador: devolve 40');
select leva('certo', '0a', 'dinheiro');
select avancar_entrega(ped('certo'), 'coletado', true);
select avancar_entrega(ped('certo'), 'entregue');
select is(acerto('certo'), '(,4000,f,f,f)', 'sem troco também devolve');
select leva('voltou', '0a', 'dinheiro', 5000);
select avancar_entrega(ped('voltou'), 'coletado');
select avancar_entrega(ped('voltou'), 'nao_entregue');
select is(acerto('voltou'), '(t,800,f,f,f)', 'não entregou: volta só o troco');
select leva('pago', '0a', 'pago');
select avancar_entrega(ped('pago'), 'coletado');
select avancar_entrega(ped('pago'), 'entregue');
select is(acerto('pago'), '(,,f,f,f)', 'pago antes não tem acerto');
select leva('cartao', '0a', 'cartao');
select avancar_entrega(ped('cartao'), 'coletado');
select avancar_entrega(ped('cartao'), 'entregue');
select is(acerto('cartao'), '(,,f,f,f)', 'nem cartão');
select leva('barato', '0a', 'dinheiro', null, 200, 200);
select avancar_entrega(ped('barato'), 'coletado');
select avancar_entrega(ped('barato'), 'entregue');
select is(acerto('barato'), '(,,f,f,f)', 'nem quando a taxa cobre tudo');
select is(resumo_ganhos('hoje') - 'dias', '{"total": 600, "pedidos": 3}'::jsonb, 'essas taxas contam na hora');

-- com dinheiro na mão, só a mesma loja
select throws_ok($$ select leva('outra', '0b', 'pago') $$,
  'Antes de pegar entrega de outra loja, devolva R$ 136,00 na Burger do Zé.', 'não pega entrega de outra loja');
select entrar('02');
select throws_ok($$ select devolvi_dinheiro(array[ped('loja')]) $$, 'Este acerto já foi atualizado.', 'outro entregador não mexe');
select entrar('0b');
select throws_ok($$ select recebi_dinheiro(array[ped('loja')]) $$, 'Este acerto já foi atualizado.', 'outra loja não confirma');
select entrar('01');
select throws_ok($$ select recebi_dinheiro(array[ped('loja')]) $$, 'Este acerto já foi atualizado.', 'nem quem entregou');
select throws_ok($$ update pedidos set acertado_em = now() $$, '42501', null, 'nem direto na tabela');

select devolvi_dinheiro(array[ped('loja'), ped('dele'), ped('certo'), ped('voltou'), ped('pago')]);
select throws_ok($$ select devolvi_dinheiro(array[ped('loja')]) $$, 'Este acerto já foi atualizado.', 'avisa uma vez');
select lives_ok($$ select leva('outra', '0b', 'pago') $$, 'quem disse que devolveu já pode trabalhar');
select entrar('0a');
select is((select titulo from avisos where tipo = 'acerto'), 'Ana devolveu R$ 136,00?', 'um aviso só, com o total');
select recebi_dinheiro(array[ped('dele'), ped('certo')]);
select throws_ok($$ select recebi_dinheiro(array[ped('dele')]) $$, 'Este acerto já foi atualizado.', 'recebe uma vez');
select nao_recebi_dinheiro(array[ped('loja'), ped('voltou'), ped('certo')]);
select is(acerto('certo'), '(,4000,t,f,t)', 'não contesta o que já recebeu');
select entrar('01');
select is(resumo_ganhos('hoje') - 'dias', '{"total": 1000, "pedidos": 5}'::jsonb, 'as taxas acertadas entram nos ganhos');
select is((select array_agg(titulo order by id) from avisos where tipo = 'acerto'),
  array['Acerto fechado', 'Burger do Zé não recebeu R$ 56,00'], 'e a pessoa fica sabendo');
select throws_ok($$ select leva('outra2', '0b', 'pago') $$,
  'Antes de pegar entrega de outra loja, devolva R$ 56,00 na Burger do Zé.', 'contestado volta a travar');
select throws_ok($$ select devolvi_dinheiro(array[ped('loja')]) $$, 'Este acerto já foi atualizado.', 'e ela não destrava sozinha');
select throws_ok($$ select excluir_minha_conta() $$, 'Você tem uma entrega em andamento. Termine antes de excluir a conta.', 'entrega em andamento');
select avancar_entrega(ped('outra'), 'coletado');
select avancar_entrega(ped('outra'), 'entregue');
select throws_ok($$ select excluir_minha_conta() $$, 'Você tem dinheiro para acertar com uma loja. Resolva antes de excluir a conta.', 'não sai devendo');
select throws_ok('select * from admin_acertos()', '42501', null, 'só admin vê a lista');
select entrar('0a');
select throws_ok($$ select excluir_minha_conta() $$, 'Sua loja tem dinheiro para receber de entregador. Feche o acerto antes de excluir a conta.', 'nem a loja some com o acerto aberto');

-- quem opera o iziFood
select entrar('ad');
select is((select titulo from avisos where tipo = 'acerto'), 'Dinheiro não devolvido: R$ 56,00', 'admin é avisado');
select is((select count(*)::int from admin_acertos()), 2, 'e vê os dois contestados');
select admin_encerrar_acerto(ped('voltou'));
select throws_ok($$ select admin_encerrar_acerto(ped('voltou')) $$, 'Este acerto já foi atualizado.', 'encerra uma vez');
select entrar('0a');
select throws_ok($$ select admin_encerrar_acerto(ped('loja')) $$, '42501', null, 'loja não encerra');
select recebi_dinheiro(array[ped('loja')]);
select is(acerto('loja'), '(t,4800,t,f,t)', 'a loja pode voltar atrás e confirmar');
select leva('parado', '0a', 'dinheiro');
select avancar_entrega(ped('parado'), 'coletado');
select avancar_entrega(ped('parado'), 'entregue');
select entrar('ad');
select is((select count(*)::int from admin_acertos()), 0, 'acerto recente não incomoda o admin');
reset role;
update pedidos set atualizado_em = now() - interval '4 hours' where id = ped('parado');
select entrar('ad');
select is((select count(*)::int from admin_acertos()), 1, 'parado há mais de 3 horas aparece');

-- avaliação separada
reset role;
insert into lojas (id, slug, categoria, taxa_centavos, aberta) values (i('a1'), 'burger', 'Lanches', 700, true);
insert into produtos (loja_id, nome, categoria, preco_centavos) values (i('a1'), 'Lanche', 'Lanches', 4000);
insert into pedido_links (pedido_id, token) select id, id from t;
delete from pedido_links where pedido_id = ped('voltou');
create function nota(x text, loja int, entrega int default null) returns void language sql as $$ select avaliar_pedido(ped(x), loja, null, entrega) $$;
grant execute on function nota to anon;
select entrar('');
select throws_ok($$ select nota('loja', 5, 6) $$, 'Escolha de 1 a 5 estrelas.', 'nota da entrega de 1 a 5');
select nota('loja', 5, 2), nota('dele', 4, 5), nota('certo', 5, 5), nota('pago', 5, 5);
select is(ver_loja('burger') -> 'avaliacao', 'null'::jsonb, 'com 4 notas a loja ainda não mostra a média');
select nota('cartao', 4);
select is(acompanhar(ped('loja')) ->> 'nota_entrega', '2', 'quem avaliou vê a própria nota');
select is(ver_loja('burger') -> 'avaliacao', '{"media": 4.6, "total": 5}'::jsonb, 'com 5 a média aparece no cardápio');
select is((select avaliacao from listar_lojas()), '{"media": 4.6, "total": 5}'::jsonb, 'e na lista de lojas');
select throws_ok('select minha_nota()', '42501', null, 'sem login não tem nota');
select entrar('01');
select is(minha_nota(), '{"media": null, "total": 4}'::jsonb, 'quem entrega espera 5 notas');
select entrar('');
select nota('cartao', 4, 4);
select entrar('01');
select is(minha_nota(), '{"media": 4.2, "total": 5}'::jsonb, 'e aí vê a média');
select leva('novo', '0a', 'pago');
reset role;
insert into pedido_links (pedido_id, token) values (ped('novo'), ped('novo'));
select entrar('');
select is(acompanhar(ped('novo')) -> 'entregador_nota', '4.2'::jsonb, 'quem pediu vê a nota de quem está levando');
select entrar('0a');
select is(avaliacoes_da_loja(i('a1')) -> 'ultimas' -> 0 ? 'nota_entrega', true, 'a loja vê a nota da entrega');
select throws_ok('select minha_nota()', '42501', null, 'loja não tem nota de entrega');
select entrar('ad');
select is((select array_agg(row(nome, nota, avaliacoes)::text order by nome) from admin_perfis()),
  array['(Ana,4.2,5)', '(Beto,,0)', '("Burger do Zé",4.6,5)', '("Outra Loja",,0)'], 'admin vê todas');

select * from finish();
rollback;
