begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(24);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, conta to anon, authenticated;
insert into auth.users (id, email) select conta(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', '01']) x;
-- 0a dono, 0b atendente, 0c dono de outra loja, 01 entregador fixo de 0a.
create temp table u (n int, id uuid);
grant all on u to authenticated;

set local role authenticated;
select entrar('0a');
insert into u select 1, id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
select is(minha_conta() ->> 'email', '0a@teste.dev', 'mostra o e-mail de quem entrou');
select is(minha_conta() ->> 'nome', null, 'loja nova não inventa o nome da pessoa');
select lives_ok($$ select salvar_conta(null, conta('0a') || '/a.jpg') $$, 'põe a foto antes do nome');
select is(minha_conta() ->> 'foto', conta('0a') || '/a.jpg', 'a foto fica guardada');
select lives_ok($$ select salvar_conta('  Paula Dias ', conta('0a') || '/a.jpg') $$, 'salva o nome');
select is(minha_conta() ->> 'nome', 'Paula Dias', 'nome sem espaço sobrando');
select is((select nome from equipe where usuario_id = conta('0a')), 'Paula Dias', 'o nome vai para a equipe');
insert into u select 2, id from criar_empresa('Pizza Dois', '11999990000', 'Rua Augusta, 200', 'São Paulo', 'SP');
select is((select nome from equipe where empresa_id = (select id from u where n = 2)), 'Paula Dias', 'unidade nova já nasce com o nome');
select lives_ok($$ select salvar_conta(null, null) $$, 'tira a foto');
select is(minha_conta() - 'id' - 'email', '{"nome": "Paula Dias", "foto": null}', 'tirar a foto não apaga o nome');
select throws_ok($$ select salvar_conta('Paula', conta('0b') || '/a.jpg') $$, '23514', null, 'não usa foto da pasta de outra pessoa');
select throws_ok($$ select salvar_conta('P', null) $$, '23514', null, 'nome curto demais');
select throws_ok($$ insert into contas values (conta('0b'), 'Outra', null) $$, '42501', null, 'não escreve direto na tabela');

select entrar('0c');
insert into u select 3, id from criar_empresa('Outra', '11999990000', 'Rua B, 100', 'São Paulo', 'SP');
select salvar_conta('Caio', null);
select is((select count(*)::int from contas), 1, 'quem não trabalha junto não aparece');

select entrar('01');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Ana Souza', '11999990001', 'São Paulo', 'SP', 'bicicleta');
select is(minha_conta() ->> 'nome', 'Ana Souza', 'entregador já tem nome');
reset role;
insert into equipe values ((select id from u where n = 1), conta('0b'), 'atendente', 'Bia');
insert into entregadores_fixos values ((select id from u where n = 1), conta('01'));
insert into avisos (usuario_id, empresa_id, tipo, titulo, corpo) values
  (conta('0a'), (select id from u where n = 1), 'equipe', 'Novo', 'Ana Souza aceitou seu convite.'),
  (conta('0a'), (select id from u where n = 1), 'equipe', 'Novo', 'Bia entrou como atendente.');
set local role authenticated;
select salvar_conta('Ana S.', conta('01') || '/b.jpg');
select is((select nome from perfis where id = conta('01')), 'Ana S.', 'o nome vai para o perfil de entregador');
select is((select count(*)::int from contas), 1, 'entregador não vê a conta da loja');

select entrar('0b');
select is(minha_conta() ->> 'nome', 'Bia', 'quem entrou por convite já tem nome');
select salvar_conta('Bia Reis', null);
select is((select string_agg(nome, ', ' order by nome) from contas), 'Ana S., Bia Reis, Paula Dias', 'a equipe se vê, com o entregador fixo');
reset role;
select is((select string_agg(corpo, ' ' order by corpo) from avisos where usuario_id = conta('0a')),
  'Ana S. aceitou seu convite. Bia Reis entrou como atendente.', 'o aviso acompanha o nome');

-- fotos
set local role authenticated;
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('pessoas', conta('0b') || '/c.jpg') $$, 'envia na própria pasta');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('pessoas', conta('0a') || '/c.jpg') $$, '42501', null, 'não envia na de outra pessoa');

select excluir_minha_conta();
reset role;
select is((select count(*)::int from contas where id = conta('0b')), 0, 'excluir a conta apaga nome e foto');
set local role anon;
select throws_ok('select minha_conta()', '42501', null, 'sem login não lê');

select * from finish();
rollback;
