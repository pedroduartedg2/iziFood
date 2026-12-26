begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(61);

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
    'Maria', '119888877' || id, 'Rua X, 10', 'Centro', 'pix')
$$;
create function ped(id text) returns pedidos language sql security definer as $$
  select p.* from pedidos p where p.id = coalesce((select pedido_id from pedido_links where token = i($1)), i($1))
$$;
create function cob(id text) returns privado.cobrancas_pix language sql security definer as $$
  select c.* from privado.cobrancas_pix c where c.pedido_id = (ped($1)).id order by c.situacao in ('criando', 'esperando') desc, c.situacao = 'vencida' limit 1
$$;
create function resultado(id text, situacao text) returns void language sql security definer as $$
  select mp_resultado((cob($1)).id, $2, 'ORD' || $1 || coalesce((select count(*) from privado.cobrancas_pix where pedido_id = (ped($1)).id)::text, ''),
    case when $2 = 'esperando' then 'codigo-' || $1 end, now() + interval '1 hour')
$$;
create function liga(usuario text) returns boolean language sql security definer as $$
  select mp_guardar_conta(i('a1'), usuario, jsonb_build_object('access_token', 'A-' || usuario, 'refresh_token', 'R-' || usuario), now() + interval '180 days')
$$;
create function passa(tempo interval) returns void language sql security definer as $$
  update privado.cobrancas_pix set conferida_em = conferida_em - $1
$$;
grant execute on function pede, ped, cob, resultado, liga, passa to anon, authenticated;

-- Ligar a conta
select entrar('0b');
select throws_ok($$ select ligar_mercado_pago(i('a1')) $$, '42501', null, 'atendente não liga');
select entrar('0c');
select throws_ok($$ select ligar_mercado_pago(i('a1')) $$, '42501', null, 'outra loja não liga');
select throws_ok($$ select ligar_mercado_pago(i('b1')) $$, 'P0001', null, 'primeiro vem a chave Pix');
select entrar('0a');
create temp table l as select ligar_mercado_pago(i('a1')) as estado;
select isnt((select estado from l), null, 'dono começa a ligação');
select throws_ok($$ select mp_abrir_ligacao((select estado from l)) $$, '42501', null, 'ninguém de fora lê o verificador');
select throws_ok($$ select mp_conta(i('a1')) $$, '42501', null, 'nem os códigos de acesso');
select throws_ok($$ select mp_resultado(i('a1'), 'paga') $$, '42501', null, 'nem dá um Pix por pago');
reset role;
select ok(length(mp_abrir_ligacao((select estado from l)) ->> 'verificador') between 43 and 128, 'verificador no tamanho que a regra pede');
select is(mp_abrir_ligacao((select estado from l), true) ->> 'loja', i('a1')::text, 'a volta sabe de qual loja é');
select is(mp_abrir_ligacao((select estado from l), true), null, 'e serve uma vez só');

-- Sem conta ligada, tudo como antes
select entrar('');
select pede('11');
select is(pedir_cobranca(i('11')) ->> 'situacao', 'fechada', 'não cobra antes de a loja aceitar');
select entrar('0a');
select confirmar_pedido((ped('11')).id);
select entrar('');
select is(pedir_cobranca(i('11')) ->> 'situacao', 'manual', 'sem conta, vale a chave da loja');
select is(acompanhar(i('11')) -> 'pix' ->> 'automatico', 'false', 'e o cliente vê o Pix de sempre');

select ok(liga('77'), 'guarda a conta');
select is(acompanhar(i('11')) -> 'pix' ->> 'automatico', 'true', 'o cliente passa a ter o Pix automático');
reset role;
select is(mp_conta(i('a1')) -> 'acesso' ->> 'access_token', 'A-77', 'o acesso volta do Vault');
select entrar('0b');
select is(mercado_pago(i('a1')) ->> 'conta', '77', 'a equipe vê que está ligada');
select is((mercado_pago(i('a1')) ? 'acesso'), false, 'sem ver o acesso');

-- Cobrança
select entrar('');
select throws_ok($$ select pedir_cobranca(i('99')) $$, 'P0001', null, 'token errado não cobra');
select throws_ok($$ select pedir_cobranca(null, (ped('11')).id) $$, 'P0001', null, 'o número interno não serve para quem é de fora');
select is(pedir_cobranca(i('11')) ->> 'criar', 'true', 'o primeiro cria');
select is(pedir_cobranca(i('11')) ->> 'criar', 'false', 'o segundo espera');
select is((cob('11')).centavos, 2500, 'com o total do pedido');
select passa('31 seconds');
select is(pedir_cobranca(i('11')) ->> 'criar', 'true', 'se o primeiro caiu no meio, outro assume');
select resultado('11', 'esperando');
select is(pedir_cobranca(i('11')) ->> 'codigo', 'codigo-11', 'devolve o código');
select is(pedir_cobranca(i('11')) ->> 'conferir', 'false', 'sem perguntar ao Mercado Pago a cada toque');
select passa('6 seconds');
select is(pedir_cobranca(i('11')) ->> 'conferir', 'true', 'pergunta de tempos em tempos');
select entrar('0a');
select throws_ok($$ select desligar_mercado_pago(i('a1')) $$, 'P0001', null, 'não desliga com cliente pagando');
select is(liga('88'), false, 'nem troca de conta');

-- Venceu e pagou
select resultado('11', 'vencida');
select entrar('');
select is(pedir_cobranca(i('11')) ->> 'criar', 'true', 'código vencido dá lugar a um novo');
select resultado('11', 'esperando');
select resultado('11', 'paga');
select ok((ped('11')).pix_confirmado_em is not null and (ped('11')).pix_automatico, 'pago confirma o pedido');
select is(pedir_cobranca(i('11')) ->> 'situacao', 'paga', 'e a tela do cliente fica sabendo');
select entrar('0b');
select is((select titulo || '|' || corpo from avisos order by id desc limit 1), 'Pix recebido: R$ 25,00|Pedido nº ' || (ped('11')).numero || '. Já pode preparar.', 'a loja é avisada');
select resultado('11', 'paga');
select resultado('11', 'cancelada');
select is((select count(*)::int from avisos where tipo = 'pix'), 1, 'aviso repetido ou atrasado não muda nada');
select is((cob('11')).situacao, 'paga', 'pago continua pago');

-- Cancelar depois de pago devolve
select entrar('0a');
select cancelar_pedido((ped('11')).id);
select entrar('');
select is(acompanhar(i('11')) ->> 'pix_automatico', 'true', 'o cliente lê que o valor volta sozinho');
reset role;
select is((privado.novidade_do_pedido(jsonb_populate_record(ped('11'), '{"status": "recebido"}'), ped('11'))) ->> 'corpo',
  'O Pix volta sozinho para a sua conta.', 'e o aviso no celular também diz');
select is((mp_cobranca((cob('11')).id)) ->> 'devolver', 'true', 'a função sabe que precisa devolver');
select resultado('11', 'nao_devolvida');
select ok(not (ped('11')).pix_automatico, 'se não deu para devolver, volta a ser com a loja');
select entrar('0a');
select is((select titulo from avisos order by id desc limit 1), 'Devolva o Pix do pedido nº ' || (ped('11')).numero, 'e o dono é avisado');
select entrar('0b');
select is((select count(*)::int from avisos where titulo like 'Devolva%'), 0, 'só o dono');
select resultado('11', 'devolvida');
select is((cob('11')).situacao, 'devolvida', 'devolver à mão encerra');
select is((select count(*)::int from avisos where titulo like '%voltou inteiro'), 0, 'pedido cancelado não assusta a loja');

-- Pagou no instante em que a loja cancelou
select entrar('');
select pede('12');
select entrar('0a');
select confirmar_pedido((ped('12')).id);
select entrar('');
select is(pedir_cobranca(i('12')) ->> 'criar', 'true', 'outro pedido, outra cobrança');
select resultado('12', 'esperando');
select entrar('0a');
select cancelar_pedido((ped('12')).id);
reset role;
select is((mp_cobranca((cob('12')).id)) ->> 'fechar', 'true', 'o código aberto precisa fechar');
select resultado('12', 'paga');
select ok((ped('12')).pix_confirmado_em is null and (ped('12')).pix_automatico, 'não entra como pago, mas volta sozinho');
select is((mp_cobranca((cob('12')).id)) ->> 'devolver', 'true', 'e vai para a devolução');

-- Loja confirmou à mão antes de o aviso chegar
select entrar('');
select pede('13');
select entrar('0a');
select confirmar_pedido((ped('13')).id);
select entrar('');
select is(pedir_cobranca(i('13')) ->> 'criar', 'true', 'mais uma cobrança');
select resultado('13', 'esperando');
select entrar('0a');
select lives_ok($$ select confirmar_pix((ped('13')).id) $$, 'confirmar à mão continua valendo');
select resultado('13', 'paga');
select ok((ped('13')).pix_automatico, 'e o pagamento fica ligado ao pedido');

-- Balcão
select entrar('0b');
select vender_no_balcao(i('14'), i('a1'), jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1)), 2500);
select is(pedir_cobranca(null, i('14')) ->> 'criar', 'true', 'quem atende cobra no balcão');
select entrar('0c');
select throws_ok($$ select pedir_cobranca(null, i('14')) $$, 'P0001', null, 'outra loja não');
select entrar('0b');
select resultado('14', 'esperando');
select resultado('14', 'paga');
select ok((ped('14')).pago_em is not null and (ped('14')).pagamento = 'pix', 'cai como pago com Pix');
select lives_ok($$ select entregar_no_balcao(i('14')) $$, 'e só falta entregar');
select vender_no_balcao(i('15'), i('a1'), jsonb_build_array(jsonb_build_object('produto_id', i('c1'), 'quantidade', 1)), 2500);
select pedir_cobranca(null, i('15'));
select resultado('15', 'esperando');
select entregar_no_balcao(i('15'), 'dinheiro');
select resultado('15', 'paga');
select is((select titulo from avisos where usuario_id = i('0b') order by id desc limit 1), 'Pedido nº ' || (ped('15')).numero || ' pago duas vezes', 'pagou em dinheiro e no Pix: avisa');
select is((ped('15')).pagamento::text, 'dinheiro', 'e o caixa fica como quem atendeu registrou');

-- Voltou tudo, e ninguém cancelou
select resultado('15', 'devolvida');
reset role;
select is((select titulo from avisos where usuario_id = i('0a') order by id desc limit 1), 'O pagamento do pedido nº ' || (ped('15')).numero || ' voltou inteiro', 'o dono fica sabendo');

-- Rotinas e fim da ligação
select is((select count(*)::int from cron.job where jobname in ('conferir-pix', 'renovar-mercado-pago')), 2, 'rotinas marcadas');
select mp_conta_caiu(i('a1'), 'outra');
select isnt(mp_conta(i('a1')), null, 'recusa de uma conta antiga não derruba a atual');
select mp_conta_caiu(i('a1'), '77');
select is((select count(*)::int from vault.secrets where name like 'mp_%'), 0, 'ao desligar, o acesso sai do Vault');
select entrar('0a');
select is((select titulo from avisos order by id desc limit 1), 'Pix automático desligado', 'e o dono é avisado');

select * from finish();
rollback;
