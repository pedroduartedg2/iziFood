begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(46);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', i(id), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function sair() returns void language sql as $$ select set_config('request.jwt.claims', '', true), set_config('role', 'postgres', true) $$;
grant execute on function entrar, i, sair to anon, authenticated;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Pizza Boa', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'gerente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta) values (i('a1'), 'pizza-boa', 'Pizza', 500, true), (i('b1'), 'outra', 'Pizza', 500, true);

select vault.create_secret('https://x.co/functions/v1/enviar-push', 'push_url') where not exists (select 1 from vault.decrypted_secrets where name = 'push_url');
select vault.create_secret('s3', 'push_segredo') where not exists (select 1 from vault.decrypted_secrets where name = 'push_segredo');

create function pedido(id text, loja text) returns void language sql as $$
  insert into pedidos (id, status, cidade_chave, empresa_id, loja_nome, loja_endereco, loja_telefone, destino_bairro, taxa_centavos, pagamento, confirmado_em, origem)
  values (i(id), 'recebido', 'x', i(loja), 'Pizza Boa', 'x', '11999990000', 'Centro', 500, 'dinheiro', null, 'catalogo');
  insert into pedidos_cliente (pedido_id, nome, telefone, endereco, itens, valor_centavos) values (i(id), 'Ana', '11977776666', 'Av. Brasil, 1200', '1x X', 5000);
  insert into pedido_links values (i(id), i(id));
$$;
select pedido('d1', 'a1'), pedido('d2', 'a1'), pedido('d3', 'b1');
create function n(qual text) returns text language sql as $$ select 'nº ' || numero from pedidos where id = i(qual) $$;

-- ligar
select entrar('0a');
select throws_ok($$ select pode_ligar_zap(i('a1')) $$, 'P0001', 'Salve suas escolhas antes de conectar.');
select salvar_whatsapp(i('a1'), '11988887777', '{aceito,saiu,entregue,cancelado}', false);
select lives_ok($$ select pode_ligar_zap(i('a1')) $$, 'depois de escolher, pode');
select throws_ok($$ select zap_guardar(i('a1'), 'c', 'n', '11988887777', 'a') $$, '42501', null, 'guardar é só do servidor');
select throws_ok($$ select zap_acesso(i('a1')) $$, '42501', null, 'ler o acesso também');
select throws_ok($$ select zap_reservar(i('d1')) $$, '42501', null, 'e enviar');
select throws_ok($$ select zap_ouvir('n1', 'x', false, null) $$, '42501', null, 'e receber');
select throws_ok($$ select zap_desligar(i('a1'), null, false) $$, '42501', null, 'e desligar');
select entrar('0b');
select throws_ok($$ select pode_ligar_zap(i('a1')) $$, '42501', null, 'gerente não liga');
select sair();
select is(acompanhar(i('d1')) ->> 'zap', null, 'sem conexão, a página do pedido não convida');
select ok(zap_guardar(i('a1'), 'conta1', 'n1', '1133334444', 'acesso-1'), 'liga');
select is(zap_acesso(i('a1')), '{"conta": "conta1", "acesso": "acesso-1"}'::jsonb, 'o acesso volta do Vault');
insert into privado.whatsapp_lojas (loja_id, numero, avisos) values (i('b1'), '11911112222', '{aceito}');
select ok(not zap_guardar(i('b1'), 'conta1', 'n1', '1133334444', 'x'), 'o mesmo número não serve a duas lojas');
select entrar('0a');
select is(whatsapp_da_loja(i('a1')) #>> '{pedido,numero}', '1133334444', 'vale o número que a Meta confirmou');
select is(whatsapp_da_loja(i('a1')) -> 'conectado', jsonb_build_object('teste_ate', (now() at time zone 'America/Sao_Paulo')::date + 29, 'usadas', 0), 'com 30 dias de teste');
select salvar_whatsapp(i('a1'), '11900000000', '{aceito,saiu,entregue,cancelado}', true);
select is(whatsapp_da_loja(i('a1')) #>> '{pedido,numero}', '1133334444', 'conectado, salvar não troca o número');

-- a conversa
select sair();
select is(acompanhar(i('d1')) #>> '{zap,numero}', '1133334444', 'a página do pedido convida');
select is(zap_reservar(i('d1')), null, 'quem não escreveu não recebe');
select is(zap_ouvir('n1', '5511977776666', false, 'AAAAAAAA'), null, 'código errado não liga a nada');
select is(zap_ouvir('n1', '5511977776666', false, privado.codigo_zap(i('d3'))), null, 'nem o código do pedido de outra loja');
select is(zap_ouvir('n9', '5511977776666', false, privado.codigo_zap(i('d1'))), null, 'nem um número desconhecido');
select is(zap_ouvir('n1', '5511977776666', false, privado.codigo_zap(i('d1'))), i('d1'), 'o código certo abre a conversa');
select is(zap_ouvir('n1', '5511900000000', false, privado.codigo_zap(i('d1'))), null, 'e outra pessoa não toma o lugar');
select is(acompanhar(i('d1')) ->> 'zap', null, 'o convite some');
select is(zap_reservar(i('d1')) - 'numero', '{"loja": "00000000-0000-0000-0000-0000000000a1", "numero_id": "n1", "acesso": "acesso-1", "para": "5511977776666", "por_id": false}'::jsonb, 'pronto para enviar');
select is((select total from privado.envios_zap where loja_id = i('a1')), 1, 'e contado');
update privado.conversas_zap set aberta_ate = now();
select is(zap_reservar(i('d1')), null, 'passadas 24 horas, não envia');
select zap_ouvir('n1', '5511977776666', false, null);
select ok(zap_reservar(i('d1')) is not null, 'a pessoa escreveu de novo, volta');

-- os textos
create function texto(muda text) returns text language plpgsql as $$
declare a pedidos; b pedidos; t record;
begin
  select * into a from pedidos where id = i('d1');
  execute 'select (jsonb_populate_record(p, $1)).* from pedidos p where id = i(''d1'')' into b using muda::jsonb;
  select * into t from privado.texto_do_zap(a, b);
  return t.aviso || ': ' || replace(t.texto, n('d1'), 'N');
end $$;
select is(texto('{"confirmado_em": "2026-12-27T12:00:00Z"}'), 'aceito: Pedido N aceito! Pizza Boa está cuidando dele.', 'aceito');
select is(texto('{"confirmado_em": "2026-12-27T12:00:00Z", "pagamento": "pix"}'), 'aceito: Pedido N aceito! Falta pagar: abra a página do pedido para Pizza Boa começar a preparar.', 'aceito, falta pagar');
select is(texto('{"pix_confirmado_em": "2026-12-27T12:00:00Z"}'), 'pago: Pagamento confirmado. Pizza Boa já recebeu seu pedido e responde em instantes.', 'pago antes do aceite');
select is(texto('{"status": "coletado", "entregador_nome": "Beto Lima"}'), 'saiu: Saiu para entrega! Beto está indo até você com o pedido N.', 'saiu, com a loja levando');
select is(texto('{"retirada": true, "pronto": true}'), 'pronto: Seu pedido N está pronto. Pode buscar em Pizza Boa.', 'pronto');
select is(texto('{"status": "entregue"}'), 'entregue: Pedido N entregue. Bom apetite!', 'entregue');
select is(texto('{"status": "cancelado", "motivo": "em_falta", "pix_automatico": true}'), 'cancelado: Seu pedido N foi cancelado. Faltou um produto do seu pedido. O Pix volta sozinho para a sua conta. Se tiver dúvida, é só responder aqui.', 'cancelado');
select is(texto('{"taxa_centavos": 1}'), null, 'outra mudança não avisa');

-- o fim apaga o telefone
update pedidos set status = 'cancelado', confirmado_em = now() where id = i('d1');
select is((select count(*)::int from privado.conversas_zap), 1, 'o último aviso ainda vai');
select ok(zap_reservar(i('d1')) is not null, 'e depois dele');
select is((select count(*)::int from privado.conversas_zap), 0, 'o telefone é apagado');

-- o limite
select zap_ouvir('n1', 'BR.123', true, privado.codigo_zap(i('d2')));
select is(zap_reservar(i('d2')) ->> 'por_id', 'true', 'quem esconde o telefone também recebe');
update privado.envios_zap set total = 950;
select is(zap_reservar(i('d2')), null, 'no teste para no fim das grátis, mesmo com a escolha de continuar');
update privado.whatsapp_lojas set ligada_em = now() - interval '31 days' where loja_id = i('a1');
select ok(zap_reservar(i('d2')) is not null, 'depois do teste, continua se a loja quis');
update privado.whatsapp_lojas set passa_das_gratis = false where loja_id = i('a1');
select is(zap_reservar(i('d2')), null, 'e pausa se não quis');

-- a fatura
delete from privado.contratos where empresa_id in (i('a1'), i('b1'));
insert into privado.contratos (empresa_id, cobrar_desde) values (i('a1'), date_trunc('month', privado.hoje())::date - interval '2 months');
update privado.whatsapp_lojas set ligada_em = date_trunc('month', privado.hoje()) - interval '65 days' where loja_id = i('a1');
select privado.fechar_faturas(i('a1'));
select results_eq($$ select whatsapp_centavos, (total_centavos = comissao_centavos + mensalidade_centavos + whatsapp_centavos) from faturas where empresa_id = i('a1') order by mes $$,
  $$ values (2990, true) $$, 'cobra só o mês que começou depois do teste');

-- cair
select zap_desligar(null, 'conta1', true);
select is((select count(*)::int from privado.contas_zap) + (select count(*)::int from privado.conversas_zap), 0, 'a Meta avisou que caiu: desliga e esquece as conversas');
select is((select count(*)::int from avisos where empresa_id = i('a1') and tipo = 'whatsapp'), 1, 'e avisa quem é dono');
select zap_guardar(i('a1'), 'conta1', 'n1', '1133334444', 'acesso-2');
select ok((select ligada_em < now() - interval '40 days' and desligada_em is null from privado.whatsapp_lojas where loja_id = i('a1')), 'ligar de novo não recomeça o teste');

select * from finish();
rollback;
