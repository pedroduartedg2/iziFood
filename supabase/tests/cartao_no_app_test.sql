begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(51);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when id = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text end, true),
    set_config('role', case when id = '' then 'anon' else 'authenticated' end, true);
$$;
create function i(id text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, i to anon, authenticated, service_role;
insert into auth.users (id, email) select i(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c']) x;
insert into perfis (id, tipo, situacao, nome, telefone, cidade, uf, endereco) values
  (i('a1'), 'empresa', 'aprovado', 'Burger do Zé', '11999990000', 'São Paulo', 'SP', 'Rua Augusta, 100'),
  (i('b1'), 'empresa', 'aprovado', 'Outra', '11999990009', 'São Paulo', 'SP', 'Rua B, 200');
insert into equipe values (i('a1'), i('0a'), 'dono', 'Zé'), (i('a1'), i('0b'), 'atendente', 'Bia'), (i('b1'), i('0c'), 'dono', 'Rui');
insert into lojas (id, slug, categoria, taxa_centavos, aberta, chave_pix) values
  (i('a1'), 'burger', 'Lanches', 0, true, 'ze@teste.dev'), (i('b1'), 'outra', 'Pizza', 0, true, null);
insert into produtos (id, loja_id, nome, categoria, preco_centavos) values (i('c1'), i('a1'), 'X-Burger', 'Lanches', 2500);

-- Atalhos. O token do pedido do catálogo e o id do pedido do balcão são sempre o mesmo código curto.
create function pede(id text) returns void language sql as $$
  select pedir(i(id), 'burger', jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1)), 2500,
    'Maria', '119888877' || id, 'Rua X, 10', 'Centro', 'credito')
$$;
create function ped(id text) returns pedidos language sql security definer as $$
  select p.* from pedidos p where p.id = coalesce((select pedido_id from pedido_links where token = i($1)), i($1))
$$;
create function cob(id text) returns privado.cobrancas_pix language sql security definer as $$
  select c.* from privado.cobrancas_pix c where c.pedido_id = (ped($1)).id order by c.situacao in ('criando', 'esperando') desc, c.situacao in ('vencida', 'recusada', 'cancelada') limit 1
$$;
create function resultado(id text, situacao text, codigo text default null, motivo text default null) returns void language sql security definer as $$
  select mp_resultado((cob($1)).id, $2, 'ORD' || (cob($1)).id, $3, null, $4)
$$;
create function liga(usuario text, chave text default null) returns boolean language sql security definer as $$
  select mp_guardar_conta(i('a1'), usuario, jsonb_build_object('access_token', 'A-' || usuario, 'refresh_token', 'R-' || usuario), now() + interval '180 days', chave)
$$;
create function passa(tempo interval) returns void language sql security definer as $$
  update privado.cobrancas_pix set conferida_em = conferida_em - $1
$$;
create function aceito(id text) returns void language sql as $$
  select entrar(''); select pede(id); select entrar('0a'); select confirmar_pedido((ped(id)).id); select entrar('');
$$;
grant execute on function pede, ped, cob, resultado, liga, passa, aceito to anon, authenticated;

-- Ligar o cartão
select entrar('0b');
select throws_ok($$ select ligar_credito(i('a1'), true) $$, '42501', null, 'atendente não liga');
select entrar('0a');
select throws_ok($$ select ligar_credito(i('a1'), true) $$, 'P0001', null, 'sem Mercado Pago não liga');
select ok(liga('77'), 'conta ligada antes de existir cartão');
select throws_ok($$ select ligar_credito(i('a1'), true) $$, 'P0001', null, 'sem a chave pública também não');
select ok(liga('77', 'APP_USR-publica'), 'a renovação traz a chave');
select is(ver_loja('burger') ->> 'aceita_credito', 'false', 'vem desligado');
select entrar('');
select throws_ok($$ select pede('10') $$, 'P0001', null, 'e ninguém pede com cartão no app');
select throws_ok($$ select privado.aceita_credito(i('a1')) $$, '42501', null, 'regra interna não abre para fora');
select throws_ok($$ select mp_contestada(i('a1')) $$, '42501', null, 'nem a de contestação');
select throws_ok($$ select mp_resultado(i('a1'), 'paga') $$, '42501', null, 'nem a de resultado');
select entrar('0a');
select lives_ok($$ select ligar_credito(i('a1'), true) $$, 'dono liga');
select is(mercado_pago(i('a1')) ->> 'credito', 'true', 'e vê que está ligado');
select is(ver_loja('burger') ->> 'aceita_credito', 'true', 'o cliente também');
select ok(liga('77'), 'renovar o acesso sem chave');
select is(ver_loja('burger') ->> 'aceita_credito', 'true', 'não desliga o cartão');

-- Pedir e pagar
select entrar('');
select pede('11');
select is(pedir_cobranca_cartao(i('11'), true) ->> 'situacao', 'fechada', 'não cobra antes de a loja aceitar');
select is(acompanhar(i('11')) -> 'cartao', 'null'::jsonb, 'nem mostra o formulário');
select entrar('0a');
select confirmar_pedido((ped('11')).id);
select throws_ok($$ select chamar_entregador((ped('11')).id) $$, 'P0001', 'O cartão ainda não foi aprovado. Espere o pagamento antes de chamar o entregador.', 'a loja espera o pagamento');
select throws_ok($$ select confirmar_pix((ped('11')).id) $$, 'P0001', null, 'e não confirma à mão');
select entrar('');
select is(acompanhar(i('11')) -> 'cartao', '{"chave": "APP_USR-publica", "tem_pix": true}'::jsonb, 'agora sim');
select is(pedir_cobranca(i('11')) ->> 'situacao', 'fechada', 'não nasce Pix para quem escolheu cartão');
select is(pedir_cobranca_cartao(i('11')) ->> 'situacao', 'pronto', 'olhar não cria cobrança');
select is(pedir_cobranca_cartao(i('11'), true) ->> 'criar', 'true', 'pagar cria');
select is(pedir_cobranca_cartao(i('11'), true) ->> 'criar', 'false', 'dois toques, uma cobrança');
select is(pedir_cobranca_cartao(i('11')) ->> 'situacao', 'analise', 'sem resposta, está em análise');
select throws_ok($$ select trocar_pagamento(i('11'), 'pix') $$, 'P0001', null, 'em análise não troca a forma de pagar');
select resultado('11', 'recusada', null, 'insufficient_amount');
select is(pedir_cobranca_cartao(i('11')) ->> 'motivo', 'insufficient_amount', 'recusado conta o motivo');
select is(pedir_cobranca_cartao(i('11'), true) ->> 'criar', 'true', 'e aceita outro cartão');
select resultado('11', 'esperando', 'https://banco');
select is(pedir_cobranca_cartao(i('11')) ->> 'codigo', 'https://banco', 'o banco pede confirmação');
select resultado('11', 'esperando');
select is(pedir_cobranca_cartao(i('11')) ->> 'situacao', 'analise', 'confirmou, voltou para análise');
select resultado('11', 'paga');
select ok((ped('11')).pix_confirmado_em is not null and (ped('11')).pix_automatico and (ped('11')).pagamento = 'credito', 'aprovado confirma o pedido');
select is(pedir_cobranca_cartao(i('11'), true) ->> 'situacao', 'paga', 'e não cobra de novo');
select entrar('0a');
select is((select titulo || '|' || corpo from avisos order by id desc limit 1), 'Cartão aprovado: R$ 25,00|Pedido nº ' || (ped('11')).numero || '. Já pode preparar.', 'a loja é avisada');

-- Contestação e cancelamento
reset role;
select mp_contestada((cob('11')).id);
select mp_contestada((cob('11')).id);
select is((select string_agg(usuario_id::text, ',') from avisos where titulo like 'Compra contestada%'), i('0a')::text, 'contestação avisa só o dono, uma vez');
select entrar('0a');
select cancelar_pedido((ped('11')).id);
reset role;
select is((mp_cobranca((cob('11')).id)) ->> 'devolver', 'true', 'cancelado devolve');
select is(privado.novidade_do_pedido(jsonb_populate_record(ped('11'), '{"status": "recebido"}'), ped('11')) ->> 'corpo',
  'O valor volta sozinho para o seu cartão. O banco pode levar até duas faturas para mostrar.', 'e o cliente fica sabendo');
select resultado('11', 'nao_devolvida');
select ok(exists (select 1 from avisos where titulo = 'Devolva o cartão do pedido nº ' || (ped('11')).numero), 'se não der, o dono é avisado');

-- Trocar a forma de pagar
select aceito('12');
select pedir_cobranca_cartao(i('12'), true);
select resultado('12', 'esperando', 'https://banco');
select lives_ok($$ select trocar_pagamento(i('12'), 'pix') $$, 'desistiu na confirmação do banco');
select is(pedir_cobranca(i('12')) ->> 'conferir', 'true', 'o cartão fecha antes de nascer o Pix');
reset role;
select is((mp_cobranca((cob('12')).id)) ->> 'fechar', 'true', 'a função sabe que precisa fechar');
select resultado('12', 'cancelada');
select is(pedir_cobranca(i('12')) ->> 'criar', 'true', 'aí vem o Pix');
select throws_ok($$ select trocar_pagamento(i('12'), 'cartao') $$, 'P0001', null, 'de Pix não troca por aqui');

select aceito('13');
select pedir_cobranca_cartao(i('13'), true);
select resultado('13', 'esperando', 'https://banco');
select throws_ok($$ select trocar_pagamento(i('13'), 'dinheiro') $$, 'P0001', null, 'só Pix ou maquininha');
select trocar_pagamento(i('13'), 'cartao');
select entrar('0a');
select ok(exists (select 1 from avisos where titulo like 'Pedido nº ' || (ped('13')).numero || ': vai pagar na entrega'), 'a loja sabe que cobra na entrega');
select lives_ok($$ select chamar_entregador((ped('13')).id) $$, 'e pode seguir');
select resultado('13', 'paga');
select ok((ped('13')).pagamento = 'credito' and (ped('13')).pix_confirmado_em is not null, 'passou no último segundo: vira pago');
select is((select corpo from avisos where usuario_id = i('0a') and tipo = 'pix' order by id desc limit 1), 'Pedido nº ' || (ped('13')).numero || '. Já está pago: não cobre na entrega.', 'e ninguém cobra duas vezes');

-- Tentativas demais
select aceito('14');
do $$ begin for n in 1..5 loop perform pedir_cobranca_cartao(i('14'), true); perform resultado('14', 'recusada'); end loop; end $$;
select is(pedir_cobranca_cartao(i('14'), true) ->> 'situacao', 'limite', 'cinco tentativas por pedido');

-- Desligar no meio
select aceito('15');
select entrar('0a');
select ligar_credito(i('a1'), false);
select entrar('');
select is(acompanhar(i('15')) -> 'cartao' ->> 'chave', null, 'desligou: o formulário some');
select is(pedir_cobranca_cartao(i('15'), true) ->> 'situacao', 'indisponivel', 'e não cobra');
select lives_ok($$ select trocar_pagamento(i('15'), 'pix') $$, 'a pessoa paga no Pix');

select * from finish();
rollback;
