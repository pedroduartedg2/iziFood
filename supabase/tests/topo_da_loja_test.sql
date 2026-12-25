begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

create function i(x text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || x)::uuid $$;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Loja Exemplo', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe (empresa_id, usuario_id, papel, nome) values (i('a1'), i('0a'), 'dono', 'Zé'), (i('b1'), i('0b'), 'dono', 'Bia');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, demonstracao) values
  (i('a1'), 'burger', 'Lanches', 700, true, false), (i('b1'), 'exemplo', 'Lanches', 700, true, true);

-- Um pedido do catálogo já entregue, que demorou tantos minutos.
create function feito(minutos int, nota int default null, retirada boolean default false, dias int default 1) returns void language plpgsql as $$
declare novo uuid := gen_random_uuid();
begin
  insert into pedidos (id, origem, status, pronto, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro,
    taxa_centavos, pagamento, entrega_propria, retirada, criado_em, atualizado_em, confirmado_em)
  values (novo, 'catalogo', 'entregue', true, i('a1'), 'Burger do Zé', '11999990000', 'Rua Augusta, 100', 'sao-paulo-sp', case when retirada then 'Retirada' else 'Centro' end,
    case when retirada then 0 else 700 end, 'dinheiro', not retirada, retirada, now() - make_interval(days => dias, mins => minutos), now() - make_interval(days => dias), now());
  insert into pedidos_cliente (pedido_id, nome, telefone, endereco, itens, valor_centavos, nota)
  values (novo, 'Maria', '11988887777', 'Rua das Flores, 10', '1x Lanche', 4000, nota);
end $$;

select feito(m, n) from (values (32, 5), (38, 5), (41, 4), (47, 5)) x(m, n);
select is(ver_loja('burger') -> 'tempo', 'null'::jsonb, 'com 4 entregas ainda não dá para dizer o tempo');
select is(ver_loja('burger') -> 'notas', 'null'::jsonb, 'nem mostra as notas');
select feito(53, 2);
select is(ver_loja('burger') -> 'tempo', '{"de": 40, "ate": 50}'::jsonb, 'com 5, a faixa do meio, de 5 em 5 minutos');
select is(ver_loja('burger') -> 'notas', '[3, 1, 0, 1, 0]'::jsonb, 'quantas de cada estrela');
select feito(5, null, true), feito(5, null, true), feito(5, null, true);
select feito(170, null, false, 100), feito(600), feito(600);
select is(ver_loja('burger') -> 'tempo', '{"de": 40, "ate": 50}'::jsonb, 'não conta retirada, pedido antigo nem finalizado horas depois');
select feito(35) from generate_series(1, 30);
select is(ver_loja('burger') -> 'tempo', '{"de": 35, "ate": 45}'::jsonb, 'todas iguais ainda viram uma faixa');
select is(jsonb_typeof(ver_loja('exemplo') -> 'tempo'), 'null', 'loja sem pedido');

-- a loja de exemplo não paga mensalidade
insert into privado.precos (empresa_id, mensalidade_centavos, comissao_bps, criado_em) values (null, 4900, 800, now() - interval '100 days');
delete from privado.contratos where empresa_id in (i('a1'), i('b1'));
insert into privado.contratos (empresa_id, cobrar_desde) select i(x), privado.hoje() - 70 from unnest(array['a1', 'b1']) x;
select privado.fechar_faturas();
select ok(exists (select 1 from faturas where empresa_id = i('a1')), 'a loja de verdade recebe fatura');
select ok(not exists (select 1 from faturas where empresa_id = i('b1')), 'a de demonstração não');

select * from finish();
rollback;
