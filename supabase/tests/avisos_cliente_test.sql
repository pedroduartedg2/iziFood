begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(20);

create function tk(n int) returns uuid language sql immutable as $$
  select ('10000000-0000-0000-0000-00000000000' || n)::uuid $$;
create function ap(n int) returns text language sql immutable as $$ select 'https://fcm.googleapis.com/' || n $$;
create function eu(id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when id is null then '' else json_build_object('sub', id)::text end, true) $$;
grant execute on function tk, ap, eu to anon, authenticated;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'a@teste.dev');
select eu('00000000-0000-0000-0000-00000000000a');
create temp table loja as select id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
update perfis set situacao = 'aprovado';
insert into pedidos (id, origem, status, confirmado_em, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento)
  select tk(n), 'catalogo', 'recebido', null, loja.id, 'Pizza Boa', '11999990000', 'Rua', 'x', 'Centro', 500, 'cartao'
  from loja, generate_series(1, 3) n;
insert into pedido_links select id, id from pedidos;

select eu(null);
set local role anon;
select lives_ok('select avisar_meu_pedido(tk(1), ap(1), $$k$$, $$a$$)', 'quem tem o link liga o aparelho sem conta');
select lives_ok('select avisar_meu_pedido(tk(1), ap(1), $$k2$$, $$a$$)', 'ligar de novo não é erro');
select throws_ok('select avisar_meu_pedido(tk(1), $$https://exemplo.com/x$$, $$k$$, $$a$$)', '23514', null, 'só serviço de push de navegador');
select lives_ok('select avisar_meu_pedido(gen_random_uuid(), ap(1), $$k$$, $$a$$)', 'link que não existe não faz nada');
select avisar_meu_pedido(tk(1), ap(n), 'k', 'a') from generate_series(2, 5) n;
select throws_ok('select avisar_meu_pedido(tk(1), ap(6), $$k$$, $$a$$)', 'P0001', null, 'no máximo 5 aparelhos por pedido');
select throws_ok('select * from pedido_aparelhos', '42501', null, 'ninguém lê os aparelhos');
select lives_ok('select chave_push()', 'o navegador do cliente lê a chave pública');
select avisar_meu_pedido(tk(2), ap(1), 'k', 'a');
select cancelar_meu_pedido(tk(2));
reset role;
select results_eq('select count(*)::int, max(p256dh) from pedido_aparelhos where token = tk(1) and endpoint = ap(1)',
  $$ values (1, 'k2') $$, 'o aparelho fica uma vez só, com a chave nova');
select is((select count(*)::int from pedido_aparelhos where token = tk(2)), 0, 'quem cancela o próprio pedido não é avisado');
set local role anon;
select avisar_meu_pedido(tk(2), ap(1), 'k', 'a');
reset role;
select is((select count(*)::int from pedido_aparelhos where token = tk(2)), 0, 'pedido encerrado não aceita aparelho');

-- textos
create function novo(mudanca jsonb, base jsonb default '{}') returns text language plpgsql as $$
declare
  antes public.pedidos;
  agora public.pedidos;
  r jsonb;
begin
  select * into antes from pedidos where id = tk(3);
  antes := jsonb_populate_record(antes, base);
  agora := jsonb_populate_record(antes, mudanca);
  r := privado.novidade_do_pedido(antes, agora);
  return (r ->> 'titulo') || ' | ' || (r ->> 'corpo') || ' | ' || (r ->> 'fim');
end $$;
select is(novo('{"confirmado_em": "2026-01-01"}'), 'Pedido aceito | Pizza Boa está preparando. | false', 'aceito');
select is(novo('{"confirmado_em": "2026-01-01"}', '{"pagamento": "pix"}'),
  'Pedido aceito, falta o Pix | Toque para pagar e Pizza Boa começar a preparar. | false', 'aceito com Pix');
select is(novo('{"pix_confirmado_em": "2026-01-01"}', '{"pagamento": "pix", "confirmado_em": "2026-01-01"}'),
  'Pix recebido | Pizza Boa está preparando seu pedido. | false', 'Pix recebido');
select is(novo('{"status": "aceito"}', '{"confirmado_em": "2026-01-01", "status": "buscando"}'), null, 'entregador a caminho da loja não avisa');
select is(novo('{"status": "coletado"}', '{"status": "na_loja", "entregador_nome": "Caio Reis"}'),
  'Saiu para entrega | Caio está indo até você. | false', 'saiu para entrega');
select is(novo('{"status": "entregue"}', '{"status": "coletado"}'), 'Pedido entregue | Bom apetite! | true', 'entregue');
select is(novo('{"status": "nao_entregue"}', '{"status": "coletado"}'),
  'Não conseguimos entregar | Fale com Pizza Boa para resolver. | true', 'não entregue');
select is(novo('{"status": "cancelado"}'), 'Pedido cancelado | Pizza Boa não pôde aceitar. Nada será cobrado. | true', 'recusado');
select is(novo('{"status": "cancelado"}', '{"confirmado_em": "2026-01-01", "pix_informado_em": "2026-01-01"}'),
  'Pedido cancelado | Fale com Pizza Boa para receber o Pix de volta. | true', 'cancelado depois do Pix');

delete from pedido_links where token = tk(1);
select is((select count(*)::int from pedido_aparelhos), 0, 'apagar o link apaga os aparelhos');

select * from finish();
rollback;
