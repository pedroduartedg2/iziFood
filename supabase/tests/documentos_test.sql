begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(35);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
grant execute on function entrar to authenticated;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || x)::uuid, x || '@teste.dev'
  from unnest(array['01', '02', '0a', 'ad']) x;
insert into privado.administradores values ('00000000-0000-0000-0000-0000000000ad');
create function cnh() returns text language sql as $$
  insert into storage.objects (bucket_id, name) values ('cnh', auth.uid() || '/' || gen_random_uuid() || '.pdf') returning name $$;
grant execute on function cnh to authenticated;
create function salvar(arquivo text, categoria text, validade date, aceite text default 'v1') returns void language sql as $$
  select salvar_documentos('Rosa', '11955554444', aceite, arquivo, categoria, validade) $$;
grant execute on function salvar to authenticated;

set local role authenticated;
select entrar('01');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Ana', '11999990001', 'São Paulo', 'SP', 'moto');
select is(meus_documentos() ->> 'pendencia', 'Complete seu cadastro para fazer entregas.', 'começa com pendência');
select throws_ok($$ update perfis set online = true where id = auth.uid() $$, 'P0001',
  'Complete seu cadastro para fazer entregas.', 'sem documentos não fica online');
select entrar('ad');
select is((select count(*)::int from avisos), 0, 'admin não é chamado antes dos documentos');
select throws_ok($$ select admin_decidir('00000000-0000-0000-0000-000000000001', 'aprovado') $$, 'P0001',
  'Este entregador ainda não completou o cadastro.', 'nem consegue aprovar');

select entrar('01');
select throws_ok($$ select salvar(null, null, null) $$, 'P0001', 'Envie sua CNH digital para entregar de moto.', 'moto pede CNH');
select throws_ok($$ select salvar(cnh(), 'B', '2099-01-01') $$, 'P0001', null, 'moto pede categoria A');
select throws_ok($$ select salvar(cnh(), 'A', '2020-01-01') $$, 'P0001', null, 'CNH vencida não serve');
select throws_ok($$ select salvar(auth.uid() || '/nao-enviei.pdf', 'A', '2099-01-01') $$, 'P0001', 'O arquivo da CNH não chegou. Envie de novo.', 'o arquivo precisa ter chegado');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('cnh', '00000000-0000-0000-0000-000000000002/x.pdf') $$, '42501', null, 'não envia na pasta de outra pessoa');
select throws_ok($$ select salvar(cnh(), 'A', null) $$, '23514', null, 'CNH vem completa');
select throws_ok($$ select salvar(cnh(), 'A', '2099-01-01', ' ') $$, 'P0001', null, 'sem aceite não salva');
select is(meus_documentos() -> 'documentos', 'null'::jsonb, 'nada ficou salvo pela metade');
select lives_ok($$ select salvar(cnh(), 'A', '2099-01-01') $$, 'cadastro completo');
select is(meus_documentos() ->> 'pendencia', null, 'sem pendência');
select is(meus_documentos() -> 'documentos' ->> 'aceite_versao', 'v1', 'guarda a versão aceita');
select lives_ok($$ update perfis set online = true where id = auth.uid() $$, 'agora fica online');
select throws_ok('select * from privado.entregador_documentos', '42501', null, 'ninguém lê a tabela');
select throws_ok($$ select admin_documentos(auth.uid()) $$, '42501', null, 'só admin vê documentos de outra pessoa');

select entrar('ad');
select is((select count(*)::int from avisos where tipo = 'novo_cadastro'), 1, 'admin é chamado');
select is(admin_documentos('00000000-0000-0000-0000-000000000001') -> 'documentos' ->> 'cnh_arquivo', (select name from storage.objects where bucket_id = 'cnh'), 'e abre a CNH enviada');
select lives_ok($$ select admin_decidir('00000000-0000-0000-0000-000000000001', 'aprovado') $$, 'e aprova');

select entrar('01');
update perfis set veiculo = 'carro' where id = auth.uid();
select is((select online from perfis), false, 'trocou para carro sem categoria B, sai do ar');
select lives_ok($$ select salvar_documentos('Rosa', '11955554444', 'v2', cnh(), 'AB', '2099-01-01', '12ABC34501DE35', 'Seguradora X', '2027-01-01') $$,
  'atualiza com MEI e seguro');
select is(meus_documentos() -> 'documentos' ->> 'aceite_versao', 'v2', 'vale o aceite novo');
select entrar('ad');
select is((select array_agg(titulo order by id) from avisos where tipo = 'novo_cadastro'), array['Novo cadastro para aprovar', 'CNH nova para conferir'], 'CNH trocada chama o admin de novo');

-- Trocar a CNH leva o cadastro para a conferência. Mudar só o contato, não.
select entrar('01');
select is((select situacao from perfis where id = auth.uid()), 'pendente', 'CNH trocada volta para a análise');
select entrar('ad');
select admin_decidir('00000000-0000-0000-0000-000000000001', 'aprovado');
select entrar('01');
select salvar_documentos('Rita', '11955554444', 'v2', meus_documentos() -> 'documentos' ->> 'cnh_arquivo', 'AB', '2099-01-01');
select is((select situacao from perfis where id = auth.uid()), 'aprovado', 'mudar o contato não tira a aprovação');
select entrar('ad');
select is((select count(*)::int from avisos where tipo = 'novo_cadastro'), 2, 'nem avisa de novo');

-- CNH que vence com a pessoa online
select entrar('01');
update perfis set online = true where id = auth.uid();
reset role;
update privado.entregador_documentos set cnh_validade = '2020-01-01';
select is(privado.pendencia_entregador('00000000-0000-0000-0000-000000000001'),
  'Sua CNH venceu. Envie a nova para voltar a entregar.', 'CNH vencida vira pendência');

set local role authenticated;
select entrar('02');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Beto', '11999990002', 'São Paulo', 'SP', 'bicicleta');
select lives_ok($$ select salvar(null, null, null) $$, 'bicicleta não pede CNH');
select is((select count(*)::int from storage.objects where bucket_id = 'cnh'), 0, 'não vê a CNH de outra pessoa');
select entrar('0a');
select throws_ok($$ select salvar(null, null, null) $$, '42501', null, 'só entregador manda documentos');
select throws_ok('select cnh()', '42501', null, 'nem envia CNH');
select entrar('02');
select excluir_minha_conta();
reset role;
select is((select count(*)::int from privado.entregador_documentos), 1, 'excluir a conta apaga os documentos');
set local role anon;
select throws_ok('select meus_documentos()', '42501', null, 'sem login não lê');

select * from finish();
rollback;
