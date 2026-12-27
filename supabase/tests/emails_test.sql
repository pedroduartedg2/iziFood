begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(31);

create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
insert into auth.users (id, email, email_confirmed_at) select i(x), x || '@teste.dev', case when x <> '0d' then now() end
  from unnest(array['0a', '0b', '0c', '0d', '0e']) x;
insert into privado.administradores values (i('0e'));
insert into perfis (id, tipo, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'Pizza Boa', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'Demo', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
update perfis set situacao = 'aprovado' where id = i('b1');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values (i('0c'), 'entregador', 'Rui', '11999990001', 'São Paulo', 'SP', 'bicicleta');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, demonstracao) values
  (i('a1'), 'pizza-boa', 'Pizza', 500, true, false), (i('b1'), 'demo-x', 'Pizza', 500, true, true);

create function fila(quem text, t text) returns setof privado.emails language sql as $$
  select * from privado.emails where usuario_id = i(quem) and tipo = t order by id desc $$;
create function quantos(quem text, t text) returns int language sql as $$ select count(*)::int from fila(quem, t) $$;

-- cadastro
select is((select botao from fila('0e', 'novo_cadastro') limit 1), 'Ver o cadastro', 'quem opera sabe do cadastro novo');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé');
select is((select titulo from fila('0a', 'recebido')), 'Recebemos o seu cadastro', 'a loja sabe que o cadastro chegou');
select matches((select corpo from fila('0a', 'recebido')), '^Pizza Boa está em análise', 'com o nome dela');
insert into equipe values (i('a1'), i('0b'), 'gerente', 'Bia'), (i('b1'), i('0d'), 'dono', 'Demo');
select is(quantos('0b', 'recebido'), 0, 'quem entra na equipe não recebe');
select is(quantos('0d', 'recebido'), 0, 'nem loja que já nasce aprovada');
insert into privado.entregador_documentos (entregador_id, contato_nome, contato_telefone, aceite_versao) values (i('0c'), 'Mãe', '11999990002', 'x');
select is((select app from fila('0c', 'recebido')), 'entregador', 'o entregador também, no app dele');

-- aprovação
select set_config('request.jwt.claims', json_build_object('sub', i('0e'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select admin_decidir(i('a1'), 'aprovado');
select is((select titulo from fila('0a', 'cadastro')), 'Sua loja foi aprovada', 'a loja recebe a aprovação');
select matches((select corpo from fila('0a', 'cadastro')), '^Pizza Boa já pode receber pedidos', 'e o que fazer agora');
select admin_decidir(i('0c'), 'aprovado');
select is((select titulo || ' ' || app from fila('0c', 'cadastro')), 'Seu cadastro foi aprovado entregador', 'o entregador também');
select admin_decidir(i('a1'), 'bloqueado');
select matches((select corpo from fila('0a', 'cadastro') limit 1), 'Seu cadastro foi suspenso', 'e a suspensão');
select set_config('request.jwt.claims', '', true);
update perfis set situacao = 'aprovado' where id = i('a1');

-- o resto
select privado.avisar_equipe(i('a1'), 'fatura', 'Fatura do iziFood', 'R$ 119,90, vence em 10/01.', null, 'dono');
select is((select botao from fila('0a', 'fatura')), 'Ver a fatura', 'fatura vai por e-mail');
select is(quantos('0b', 'fatura'), 0, 'só para quem é dono');
select privado.avisar_equipe(i('a1'), 'preco', 'O preço do iziFood mudou', 'x', null, 'dono');
select privado.avisar_equipe(i('a1'), 'preco', 'O preço do iziFood mudou', 'y', null, 'dono');
select is((select string_agg(corpo, ',') from fila('0a', 'preco')), 'y', 'preço corrigido em seguida manda só o último');
select ok((select proxima_em > now() from fila('0a', 'preco')), 'e espera um pouco');
select privado.avisar_equipe(i('b1'), 'fatura', 'x', 'x');
select is(quantos('0d', 'fatura'), 0, 'loja de demonstração não manda e-mail');

-- pedido novo
create function pedido(id text) returns void language sql as $$
  insert into pedidos (id, origem, status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento)
  values (i(id), 'balcao', 'recebido', i('a1'), 'Pizza Boa', '11999990000', 'Rua', 'x', 'Centro', 500, 'cartao') $$;
select pedido('d1'), pedido('d2');
delete from privado.emails;
insert into dispositivos (endpoint, usuario_id, p256dh, auth, app) values ('https://fcm.googleapis.com/b', i('0b'), 'x', 'x', 'loja');
select privado.avisar_equipe(i('a1'), 'novo_pedido', 'Novo pedido: R$ 50,00', 'Pedido nº 1: Ana, Centro.', i('d1'));
select is(quantos('0a', 'novo_pedido'), 0, 'com um celular avisando, pedido não vai por e-mail');
update dispositivos set app = 'entregador' where usuario_id = i('0b');
select privado.avisar_equipe(i('a1'), 'novo_pedido', 'Novo pedido: R$ 50,00', 'Pedido nº 1: Ana, Centro.', i('d1'));
select is(quantos('0a', 'novo_pedido'), 1, 'sem nenhum, vai para quem é dono');
select is(quantos('0b', 'novo_pedido'), 0, 'e só para quem é dono');
select unalike((select titulo || corpo from fila('0a', 'novo_pedido')), '%Ana%', 'sem o nome de quem pediu');
select privado.avisar_equipe(i('a1'), 'novo_pedido', 'Novo pedido: R$ 60,00', 'x', i('d2'));
select is(quantos('0a', 'novo_pedido'), 1, 'no máximo um por hora');
select privado.avisar_equipe(i('a1'), 'cancelado', 'x', 'x', i('d1'));
select is((select count(*)::int from privado.emails), 1, 'outros avisos de pedido ficam no app');

-- enviar
select privado.avisar_equipe(i('a1'), 'fatura', 'Fatura', 'x', null, 'dono');
insert into privado.emails (usuario_id, app, tipo, titulo, corpo, botao) values (i('0d'), 'loja', 'fatura', 'x', 'x', 'x');
insert into privado.emails (usuario_id, app, tipo, titulo, corpo, botao, vence_em) values (i('0a'), 'loja', 'velho', 'x', 'x', 'x', now());
set local role authenticated;
select throws_ok('select * from emails_da_vez()', '42501', null, 'ninguém de fora lê a fila');
select throws_ok('select email_enviado(1)', '42501', null, 'nem mexe nela');
set local role service_role;
create temp table vez as select * from emails_da_vez();
select is((select string_agg(tipo || ' ' || para, ', ' order by tipo) from vez), 'fatura 0a@teste.dev, novo_pedido 0a@teste.dev',
  'sai quem tem e-mail confirmado e não venceu');
select is((select count(*)::int from emails_da_vez()), 0, 'e não sai de novo em seguida');
select email_enviado((select id from vez where tipo = 'fatura'));
reset role;
update privado.emails set proxima_em = now();
set local role service_role;
select is((select string_agg(tipo, ',') from emails_da_vez()), 'novo_pedido', 'o que falhou tenta de novo, o enviado não');
reset role;
select ok((select proxima_em = now() + interval '6 minutes' from fila('0a', 'novo_pedido')), 'cada vez mais longe');

-- chamar a função
select lives_ok('select privado.mandar_emails()', 'a rotina roda');
select is((select count(*)::int from cron.job where jobname in ('mandar-emails', 'limpar-emails')), 2, 'e está marcada');
delete from auth.users where id = i('0c');
select is((select count(*)::int from privado.emails where usuario_id = i('0c')), 0, 'conta apagada leva os e-mails junto');
select ok(not has_table_privilege('service_role', 'privado.emails', 'select'), 'a tabela não abre por fora');

select * from finish();
rollback;
