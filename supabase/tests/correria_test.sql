begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(76);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono@c.dev'), ('00000000-0000-0000-0000-0000000000a2', 'atende@c.dev'), ('00000000-0000-0000-0000-0000000000a3', 'outra@c.dev'),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@c.dev'), ('00000000-0000-0000-0000-0000000000b2', 'beto@c.dev'), ('00000000-0000-0000-0000-0000000000c1', 'cliente@c.dev');
insert into public.perfis (id, tipo, nome, telefone, endereco, cidade, uf, situacao) values
  ('00000000-0000-0000-0000-0000000000f1', 'empresa', 'Loja Um', '32999990001', 'Rua A, 1', 'Tombos', 'MG', 'aprovado'),
  ('00000000-0000-0000-0000-0000000000f2', 'empresa', 'Loja Dois', '32999990002', 'Rua B, 2', 'Tombos', 'MG', 'aprovado');
insert into public.perfis (id, tipo, nome, telefone, cidade, uf, veiculo, situacao) values
  ('00000000-0000-0000-0000-0000000000b1', 'entregador', 'Ana', '32999990003', 'Tombos', 'MG', 'bicicleta', 'aprovado'),
  ('00000000-0000-0000-0000-0000000000b2', 'entregador', 'Beto', '32999990004', 'Tombos', 'MG', 'bicicleta', 'aprovado');
insert into privado.entregador_documentos (entregador_id, contato_nome, contato_telefone, aceite_versao)
select id, 'Contato', '32988887777', 1 from public.perfis where tipo = 'entregador' and nome in ('Ana', 'Beto') and cidade = 'Tombos'
on conflict do nothing;
update public.perfis set online = true where id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');
insert into public.equipe (empresa_id, usuario_id, papel, nome) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1', 'dono', 'Dona'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a2', 'atendente', 'Atende'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a3', 'dono', 'Outra');
insert into public.lojas (id, slug, categoria, taxa_centavos, aberta, chave_pix, retirada) values
  ('00000000-0000-0000-0000-0000000000f1', 'loja-um-correria', 'Lanches', 500, true, 'loja@c.dev', true),
  ('00000000-0000-0000-0000-0000000000f2', 'loja-dois-correria', 'Pizza', 500, true, 'outra@c.dev', true);
insert into public.produtos (id, loja_id, nome, categoria, preco_centavos) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', 'Lanche', 'Lanches', 2000),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000f2', 'Pizza', 'Pizzas', 2000);

create temp table nomes (nome text primary key, token uuid default gen_random_uuid(), id uuid);
grant all on nomes to anon, authenticated;
create function pg_temp.sou(quem text, aal text default 'aal1') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', case when quem is null then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000000' || quem, 'aal', aal)::text end, true);
end $$;
create function pg_temp.pede(p_nome text, p_pagamento text default 'dinheiro', p_telefone text default '32988880000', p_loja text default 'um', p_retirada boolean default false) returns uuid language plpgsql as $$
declare t uuid;
begin
  insert into nomes (nome) values (p_nome) returning token into t;
  perform public.pedir(t, 'loja-' || p_loja || '-correria', jsonb_build_array(jsonb_build_object('produto_id', '00000000-0000-0000-0000-0000000000d' || case p_loja when 'um' then 1 else 2 end, 'quantidade', 1, 'adicionais', '[]'::jsonb)),
    case when p_retirada then 2000 else 2500 end, 'Cliente ' || p_nome, p_telefone, 'Rua C, 3', 'Centro', p_pagamento::public.forma_pagamento, null,
    case when p_pagamento = 'dinheiro' then 5000 end, null, p_retirada);
  update nomes set id = (select pedido_id from public.pedido_links where token = t) where nome = p_nome;
  return (select id from nomes where nome = p_nome);
end $$;
create function pg_temp.ped(p_nome text) returns uuid language sql stable as $$ select id from nomes where nome = p_nome $$;
create function pg_temp.o(p_nome text) returns public.pedidos language sql stable security definer as $$ select p from public.pedidos p join nomes n on n.id = p.id where n.nome = p_nome $$;
create function pg_temp.codigo(p_nome text) returns text language sql stable security definer as $$ select codigo from privado.codigos_entrega where pedido_id = (select id from nomes where nome = p_nome) $$;
create function pg_temp.avisos(p_nome text, p_tipo text) returns integer language sql stable security definer as $$
  select count(*)::int from public.avisos where pedido_id = (select id from nomes where nome = p_nome) and tipo = p_tipo $$;
/** Do pedido novo até sair com Ana. */
create function pg_temp.leva(p_nome text, ate text default 'coletado') returns void language plpgsql as $$
begin
  perform pg_temp.pede(p_nome);
  perform pg_temp.sou('a1'); perform public.confirmar_pedido(pg_temp.ped(p_nome)); perform public.chamar_entregador(pg_temp.ped(p_nome));
  perform pg_temp.sou('b1'); perform public.aceitar_pedido(pg_temp.ped(p_nome));
  if ate = 'coletado' then
    perform public.avancar_entrega(pg_temp.ped(p_nome), 'na_loja'); perform public.avancar_entrega(pg_temp.ped(p_nome), 'coletado', true);
  end if;
end $$;

-- ---------------------------------------------------------------- pedido sem resposta
select pg_temp.sou(null);
select pg_temp.pede('calado');
select is((pg_temp.o('calado')).total_centavos, 2500, 'o total fica no pedido, sem dizer de quem é');
select ok((public.acompanhar((select token from nomes where nome = 'calado')) ->> 'resta_segundos')::int between 890 and 900, 'a pessoa sabe quanto falta para a loja responder');
select privado.cuidar_dos_parados(now() + interval '3 minutes');
select is(pg_temp.avisos('calado', 'esperando'), 0, 'com 3 minutos, ainda não lembra');
select privado.cuidar_dos_parados(now() + interval '4 minutes');
select privado.cuidar_dos_parados(now() + interval '5 minutes');
select is(pg_temp.avisos('calado', 'esperando'), 2, 'com 4 minutos, lembra as duas pessoas da equipe uma vez só');
select privado.cuidar_dos_parados(now() + interval '9 minutes');
select is(pg_temp.avisos('calado', 'ultima_chamada'), 2, 'com 9, faz a última chamada');
select is((select corpo from public.avisos where pedido_id = pg_temp.ped('calado') and tipo = 'ultima_chamada' limit 1), 'Sem resposta, ele é cancelado em 6 minutos.', 'e diz quanto falta');
select is((pg_temp.o('calado')).status::text, 'recebido', 'mas o pedido continua lá');
select privado.cuidar_dos_parados(now() + interval '15 minutes');
select is((pg_temp.o('calado')).status::text, 'cancelado', 'com 15, cancela sozinho');
select is((pg_temp.o('calado')).fim_automatico, 'sem_resposta', 'e guarda o motivo');
select is(pg_temp.avisos('calado', 'cancelado'), 2, 'a loja fica sabendo');
select is(privado.novidade_do_pedido(jsonb_populate_record(pg_temp.o('calado'), '{"status": "recebido"}'), pg_temp.o('calado')) ->> 'titulo', 'A loja não respondeu', 'e quem pediu também');
select is(public.acompanhar((select token from nomes where nome = 'calado')) ->> 'fim_automatico', 'sem_resposta', 'a página do pedido explica');

select pg_temp.pede('aceito');
select pg_temp.sou('a2');
select public.confirmar_pedido(pg_temp.ped('aceito'));
select pg_temp.sou(null);
select privado.cuidar_dos_parados(now() + interval '3 hours');
select is((pg_temp.o('aceito')).status::text, 'recebido', 'pedido aceito para pagar na entrega nunca é cancelado sozinho');

select pg_temp.pede('marcado');
update public.pedidos set agendado_para = now() + interval '5 hours' where id = pg_temp.ped('marcado');
select privado.cuidar_dos_parados(now() + interval '4 hours');
select is((pg_temp.o('marcado')).status::text, 'recebido', 'com hora marcada, a loja tem mais tempo');
select privado.cuidar_dos_parados(now() + interval '4 hours 46 minutes');
select is((pg_temp.o('marcado')).status::text, 'cancelado', 'mas não passa de 15 minutos antes da hora');

-- ---------------------------------------------------------------- aceito e não pago
select pg_temp.pede('pix-a-mao', 'pix');
select pg_temp.sou('a1');
select public.confirmar_pedido(pg_temp.ped('pix-a-mao'));
select pg_temp.sou(null);
select privado.cuidar_dos_parados(now() + interval '3 hours');
select is((pg_temp.o('pix-a-mao')).status::text, 'recebido', 'sem Pix automático, o dinheiro pode ter caído: não cancela');
select ok(public.acompanhar((select token from nomes where nome = 'pix-a-mao')) ->> 'resta_segundos' is null, 'e não mostra contagem');
select pg_temp.sou('a2');
set local role authenticated;
select lives_ok($$ select public.confirmar_pix(pg_temp.ped('pix-a-mao')) $$, 'sem Pix automático, quem atende confirma');
select pg_temp.sou(null);

insert into privado.contas_mp (loja_id, mp_usuario, segredo_id, vence_em) select '00000000-0000-0000-0000-0000000000f1', '123', gen_random_uuid(), now() + interval '90 days';
select pg_temp.pede('nao-pagou', 'pix');
select pg_temp.pede('avisou', 'pix');
select pg_temp.pede('por-fora', 'pix', '32988880001');
select pg_temp.sou('a1');
select public.confirmar_pedido(pg_temp.ped(n)) from unnest(array['nao-pagou', 'avisou', 'por-fora']) n;
select pg_temp.sou('a2');
set local role authenticated;
select throws_ok($$ select public.confirmar_pix(pg_temp.ped('por-fora')) $$, '42501', null, 'com Pix automático, quem atende não confirma à mão');
select pg_temp.sou('a1');
set local role authenticated;
select lives_ok($$ select public.confirmar_pix(pg_temp.ped('por-fora')) $$, 'só quem é dono ou gerente');
select pg_temp.sou(null);
update public.pedidos set pix_informado_em = now() where id = pg_temp.ped('avisou');
select privado.cuidar_dos_parados(now() + interval '29 minutes');
select is((pg_temp.o('nao-pagou')).status::text, 'recebido', 'a pessoa tem meia hora para pagar');
select privado.cuidar_dos_parados(now() + interval '30 minutes');
select is((pg_temp.o('nao-pagou')).fim_automatico, 'sem_pagamento', 'depois disso, cancela sozinho');
select is((pg_temp.o('avisou')).status::text, 'recebido', 'quem disse que pagou espera a loja conferir');

-- ---------------------------------------------------------------- limite de entregas
select pg_temp.leva('um'); select pg_temp.leva('dois'); select pg_temp.leva('tres', 'aceito');
select pg_temp.sou(null);
select pg_temp.pede('quatro');
select pg_temp.sou('a1');
select public.confirmar_pedido(pg_temp.ped('quatro')); select public.chamar_entregador(pg_temp.ped('quatro'));
select pg_temp.sou('b1');
set local role authenticated;
select throws_ok($$ select public.aceitar_pedido(pg_temp.ped('quatro')) $$, 'Você já está com 3 entregas. Termine uma para pegar outra.', 'três por vez');
select pg_temp.sou(null);
insert into public.entregadores_fixos (empresa_id, entregador_id) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b1');
select pg_temp.sou('b1');
set local role authenticated;
select lives_ok($$ select public.aceitar_pedido(pg_temp.ped('quatro')) $$, 'quem é da casa junta mais');

-- ---------------------------------------------------------------- código de entrega
select ok(pg_temp.codigo('um') ~ '^\d{4}$', 'quatro números');
select is(public.acompanhar((select token from nomes where nome = 'um')) ->> 'codigo', pg_temp.codigo('um'), 'quem pediu vê o código');
select throws_ok($$ select * from privado.codigos_entrega $$, '42501', null, 'quem entrega não lê a tabela');
select throws_ok($$ select public.avancar_entrega(pg_temp.ped('um'), 'entregue') $$, 'Peça os 4 números do código para quem recebeu. Se não tiver onde digitar, feche e abra o app.', 'sem o código, não encerra');
select is(public.avancar_entrega(pg_temp.ped('um'), 'entregue', null, lpad(((pg_temp.codigo('um')::int + 1) % 10000)::text, 4, '0')),
  'Este não é o código. Confira os números com quem recebeu.', 'código errado também não');
select is((pg_temp.o('um')).status::text, 'coletado', 'o pedido segue na rua');
select is(public.avancar_entrega(pg_temp.ped('um'), 'entregue', null, pg_temp.codigo('um')), null, 'código certo encerra');
select is((pg_temp.o('um')).status::text, 'entregue', 'entregue');
select is((pg_temp.o('um')).devolver_centavos, 4500, 'e o acerto do dinheiro continua certo');
select ok(not (pg_temp.o('um')).sem_codigo, 'com o código');
select is(public.acompanhar((select token from nomes where nome = 'um')) ->> 'codigo', null, 'depois de entregue, o código some');
select public.avancar_entrega(pg_temp.ped('dois'), 'entregue', null, 'xxxx') from generate_series(1, 5);
select is(public.avancar_entrega(pg_temp.ped('dois'), 'entregue', null, pg_temp.codigo('dois')),
  'O código foi errado muitas vezes. Use a opção de entregar sem o código.', 'depois de cinco erros, chutar não adianta');
select is(public.avancar_entrega(pg_temp.ped('dois'), 'entregue', null, null, true), null, 'sem o código, dá para encerrar');
select ok((pg_temp.o('dois')).sem_codigo, 'e fica anotado');
select is((select count(*)::int from public.avisos where pedido_id = pg_temp.ped('dois') and titulo = 'Pedido entregue sem o código'), 0, 'quem entrega não vê o aviso da loja');
select pg_temp.sou(null);
select is((select count(*)::int from public.avisos where pedido_id = pg_temp.ped('dois') and titulo = 'Pedido entregue sem o código'), 2, 'a loja é avisada');
select pg_temp.pede('balcao', 'dinheiro', '32988880002', 'um', true);
select is(pg_temp.codigo('balcao'), null, 'quem busca na loja não tem código');

-- ---------------------------------------------------------------- quem entrega sumiu
select pg_temp.sou(null);
select privado.cuidar_dos_parados(now() + interval '20 minutes');
select is(pg_temp.avisos('tres', 'entregador_parado'), 2, 'aceitou e não chegou: a loja é avisada');
select pg_temp.sou('a3');
set local role authenticated;
select throws_ok($$ select public.trocar_entregador(pg_temp.ped('tres')) $$, 'Este pedido já foi atualizado.', 'outra loja não troca');
select pg_temp.sou('a2');
set local role authenticated;
select lives_ok($$ select public.trocar_entregador(pg_temp.ped('tres')) $$, 'a loja troca quem leva');
select is((pg_temp.o('tres')).status::text, 'buscando', 'o pedido volta a procurar');
select is((pg_temp.o('tres')).entregador_nome, null, 'sem o nome de quem saiu');
select pg_temp.sou('b1');
set local role authenticated;
select is((select count(*)::int from public.pedidos where status = 'buscando' and trocado_de = '00000000-0000-0000-0000-0000000000b1'), 0, 'quem saiu não vê o pedido de novo');
select throws_ok($$ select public.aceitar_pedido(pg_temp.ped('tres')) $$, 'Essa entrega não está mais disponível.', 'nem pega de novo');
select pg_temp.sou('b2');
set local role authenticated;
select is((select count(*)::int from public.pedidos where status = 'buscando' and trocado_de = '00000000-0000-0000-0000-0000000000b1'), 1, 'os outros veem');
select pg_temp.sou(null);
select is((select titulo from public.avisos where pedido_id = pg_temp.ped('tres') and usuario_id = '00000000-0000-0000-0000-0000000000b1' order by id desc limit 1), 'A loja chamou outra pessoa', 'quem saiu fica sabendo');
select is((select count(*)::int from public.avisos where pedido_id = pg_temp.ped('tres') and tipo = 'nova_entrega' and usuario_id = '00000000-0000-0000-0000-0000000000b2'), 2, 'e os outros são chamados de novo');
select is(pg_temp.avisos('tres', 'entregador_parado'), 0, 'o aviso com o nome antigo sai');
update public.pedidos set cobrado_em = null where id = pg_temp.ped('tres'); -- aqui o relógio andou só de mentira
select privado.cuidar_dos_parados(now() + interval '6 minutes');
select is(pg_temp.avisos('tres', 'entrega_esperando'), 1, 'ninguém pegou em 5 minutos: chama de novo, menos quem saiu');
select is(pg_temp.avisos('tres', 'sem_entregador'), 2, 'e avisa a loja');

select pg_temp.leva('sumido');
select pg_temp.sou('b1');
set local role authenticated;
select throws_ok($$ select public.trocar_entregador(pg_temp.ped('sumido')) $$, 'Este pedido já foi atualizado.', 'quem entrega não se troca sozinho');
select pg_temp.sou('a3');
set local role authenticated;
select throws_ok($$ select public.encerrar_entrega(pg_temp.ped('sumido'), true) $$, 'Este pedido já foi atualizado.', 'outra loja não encerra');
select pg_temp.sou('a2');
set local role authenticated;
select throws_ok($$ select public.trocar_entregador(pg_temp.ped('sumido')) $$, 'Este pedido já foi atualizado.', 'com o pacote na mão, não dá mais para trocar');
select lives_ok($$ select public.encerrar_entrega(pg_temp.ped('sumido'), true) $$, 'mas a loja encerra');
select is((pg_temp.o('sumido')).devolver_centavos, 4500, 'e o dinheiro continua a acertar');
select pg_temp.sou(null);
select ok((select corpo like '%Falta devolver R$ 45,00.' from public.avisos where pedido_id = pg_temp.ped('sumido') and usuario_id = '00000000-0000-0000-0000-0000000000b1' order by id desc limit 1), 'quem entregou recebe o aviso com o valor');

-- ---------------------------------------------------------------- bloqueio de cliente
select pg_temp.sou('c1');
select pg_temp.pede('chato', 'dinheiro', '32988889999');
select pg_temp.sou('a2');
set local role authenticated;
select throws_ok($$ select public.bloquear_cliente(pg_temp.ped('chato')) $$, '42501', null, 'quem atende não bloqueia');
select pg_temp.sou('a3');
set local role authenticated;
select throws_ok($$ select public.bloquear_cliente(pg_temp.ped('chato')) $$, '42501', null, 'outra loja também não');
select pg_temp.sou('a1');
set local role authenticated;
select lives_ok($$ select public.bloquear_cliente(pg_temp.ped('chato')) $$, 'quem é dono bloqueia');
select results_eq($$ select telefone, nome from public.clientes_bloqueados('00000000-0000-0000-0000-0000000000f1') $$, $$ values ('32988889999', 'Cliente chato') $$, 'e vê a lista');
select pg_temp.sou(null);
select throws_ok($$ select pg_temp.pede('de-novo', 'dinheiro', '32988889999') $$, 'Esta loja não está aceitando seus pedidos pelo app. Fale direto com ela.', 'o telefone não pede mais');
select pg_temp.sou('c1');
select throws_ok($$ select pg_temp.pede('outro-numero', 'dinheiro', '32988887777') $$, 'Esta loja não está aceitando seus pedidos pelo app. Fale direto com ela.', 'nem a mesma conta com outro telefone');
select lives_ok($$ select pg_temp.pede('outra-loja', 'dinheiro', '32988889999', 'dois') $$, 'em outra loja, pede');
select pg_temp.sou('a1');
set local role authenticated;
select public.desbloquear_cliente('00000000-0000-0000-0000-0000000000f1', '32988889999');
select pg_temp.sou('c1');
select lives_ok($$ select pg_temp.pede('perdoado', 'dinheiro', '32988889999') $$, 'desbloqueado, volta a pedir');

-- ---------------------------------------------------------------- segundo passo de quem administra
select pg_temp.sou(null);
insert into privado.administradores (id) values ('00000000-0000-0000-0000-0000000000a1');
select pg_temp.sou('a2');
select is(public.entrada_do_admin(), null, 'quem não administra não vê nada');
select pg_temp.sou('a1');
select is(public.entrada_do_admin(), 'senha', 'sem o segundo passo, entra só com a senha');
select ok(public.sou_admin(), 'e administra');
select pg_temp.sou(null);
insert into auth.mfa_factors (id, user_id, status, factor_type, created_at, updated_at) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', 'verified', 'totp', now(), now());
select pg_temp.sou('a1');
select is(public.entrada_do_admin(), 'codigo', 'com ele ligado, pede o código');
select ok(not public.sou_admin(), 'e até lá não administra');
select throws_ok($$ select public.admin_perfis() $$, '42501', null, 'nem chamando direto');
select pg_temp.sou('a1', 'aal2');
select ok(public.sou_admin() and public.entrada_do_admin() = 'completo', 'com o código, entra');

select * from finish();
rollback;
