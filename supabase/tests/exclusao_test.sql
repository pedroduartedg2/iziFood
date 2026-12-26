begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(42);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
create function tk(n int) returns uuid language sql immutable as $$
  select ('10000000-0000-0000-0000-00000000000' || n)::uuid $$;
grant execute on function entrar, conta, tk to anon, authenticated;
create function cnh() returns text language sql as $$
  insert into storage.objects (bucket_id, name) values ('cnh', auth.uid() || '/' || gen_random_uuid() || '.pdf') returning name $$;
grant execute on function cnh to authenticated;
insert into auth.users (id, email) select conta(x), x || '@teste.dev' from unnest(array['0a', '0b', '0c', '01', '02', '0f']) x;
-- 0a dono de duas lojas, 0b atendente da primeira e depois dono da segunda, 0c de fora, 01 e 02 entregadores, 0f admin.
insert into privado.administradores values (conta('0f'));
create temp table u (n int, id uuid);
create temp table t (n int, token uuid, id uuid);
grant all on u, t to anon, authenticated;

set local role authenticated;
select entrar('0a');
insert into u select 1, id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
insert into u select 2, id from criar_empresa('Pizza Dois', '11999990000', 'Rua Augusta, 200', 'São Paulo', 'SP');
insert into lojas (id, slug, categoria, taxa_centavos) select id, 'pizza-' || n, 'Pizza', 500 from u;
insert into produtos (loja_id, nome, categoria, preco_centavos) select id, 'Calabresa', 'Pizzas', 4000 from u;
select entrar('01');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo, placa) values
  (auth.uid(), 'entregador', 'Ana Souza', '11999990001', 'São Paulo', 'SP', 'moto', 'ABC1D23');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
select entrar('02');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Beto Lima', '11999990002', 'São Paulo', 'SP', 'moto');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
reset role;
update perfis set situacao = 'aprovado';
insert into equipe values ((select id from u where n = 1), conta('0b'), 'atendente', 'Bia');
insert into entregadores_fixos select id, conta('01') from u where n = 1;
update lojas set aberta = true;

create function pedir_teste(n int, loja int) returns void language sql security definer as $$
  select pedir(p_token => tk(n), p_slug => 'pizza-' || loja, p_nome => 'Marina Lopes', p_telefone => '11977776666',
    p_endereco => 'Av. Brasil, 1200', p_bairro => 'Centro', p_complemento => 'Apto 3', p_pagamento => 'cartao',
    p_troco_centavos => null, p_observacao => 'Tocar o interfone', p_total_centavos => 4500,
    p_itens => jsonb_build_array(jsonb_build_object('produto_id', (select id from produtos where loja_id = (select id from u where u.n = loja)),
      'quantidade', 1, 'observacao', 'segredo da Marina', 'tamanho', null, 'adicionais', '[]'::jsonb)));
  insert into t select n, tk(n), pedido_id from pedido_links where token = tk(n);
$$;
-- 1 entregue pela Ana, 2 cancelado, 3 em andamento com a Ana. O 4 é da segunda loja, entregue pela Ana.
select pedir_teste(n, 1) from generate_series(1, 3) n;
select pedir_teste(4, 2);

set local role anon;
select is(apagar_meus_dados(array[tk(1), tk(2)]), '{}'::uuid[], 'pedido em andamento não é apagado');
reset role;
create function entregar(n int, ate text) returns void language plpgsql as $$
declare p uuid := (select t.id from t where t.n = entregar.n);
begin
  perform entrar('0a'); perform confirmar_pedido(p); perform chamar_entregador(p);
  perform entrar('01'); perform aceitar_pedido(p);
  if ate = 'aceito' then return; end if;
  perform avancar_entrega(p, 'na_loja'); perform avancar_entrega(p, 'coletado'); perform avancar_entrega(p, 'entregue', p_sem_codigo => true);
end $$;
select entregar(1, 'entregue');
select entregar(4, 'entregue');
select entregar(3, 'aceito');
select cancelar_meu_pedido(tk(2));

-- cliente
set local role anon;
select is(apagar_meus_dados(array[tk(1), tk(3), gen_random_uuid()]), array[tk(1)], 'apaga só o pedido encerrado');
select is(acompanhar(tk(1)), null, 'o link do pedido apagado não abre mais');
select isnt(acompanhar(tk(3)), null, 'o pedido em andamento continua');
select throws_ok('select resumo_exclusao()', '42501', null, 'sem login não há conta para excluir');
reset role;
select results_eq($$ select nome, telefone, endereco, complemento, observacao, itens, valor_centavos
  from pedidos_cliente where pedido_id = (select id from t where n = 1) $$,
  $$ values ('Dados apagados', null::text, null::text, null::text, null::text, '1x Calabresa', 4500) $$,
  'a loja fica com os itens e o valor, sem a pessoa');
select is((select count(*)::int from pedido_itens where pedido_id = (select id from t where n = 1) and observacao is not null), 0,
  'a observação do item some');
select is((select count(*)::int from avisos where pedido_id = (select id from t where n = 1)), 0, 'os avisos do pedido somem');
select is((select nome from pedidos_cliente where pedido_id = (select id from t where n = 2)), 'Marina Lopes', 'os outros pedidos não mudam');

-- o que impede
set local role authenticated;
select entrar('0f');
select throws_like('select excluir_minha_conta()', 'Só a sua conta administra%', 'o último admin não sai');
select entrar('01');
select is(resumo_exclusao() ->> 'entregador', 'true', 'o resumo diz que é entregador');
select throws_like('select excluir_minha_conta()', 'Você tem uma entrega em andamento%', 'entregador termina a entrega antes');
select entrar('0a');
select throws_like('select excluir_minha_conta()', 'A loja Pizza Boa tem pedido em andamento%', 'loja termina os pedidos antes');
select is(resumo_exclusao() ->> 'impede', 'A loja Pizza Boa tem pedido em andamento. Termine ou cancele antes de excluir a conta.',
  'e o resumo avisa antes');
select throws_ok('select privado.encerrar_loja(gen_random_uuid(), gen_random_uuid())', '42501', null, 'as funções internas são fechadas');

-- entregador
select entrar('01');
select desistir_entrega((select id from t where n = 3));
select lives_ok('select excluir_minha_conta()', 'sem entrega aberta, o entregador exclui a conta');
reset role;
select is((select count(*)::int from auth.users where id = conta('01')), 0, 'o login some');
select is((select count(*)::int from perfis where id = conta('01')), 0, 'e o perfil também');
select is((select count(*)::int from pedidos where entregador_nome is not null or entregador_telefone is not null
  or entregador_placa is not null), 0, 'os pedidos ficam sem os dados dele');
select is((select status::text from pedidos where id = (select id from t where n = 4)), 'entregue', 'e continuam entregues');
select is((select count(*)::int from avisos where titulo like '%Ana%' or corpo like '%Ana%'), 0, 'nenhum aviso cita o nome');
select is((select count(*)::int from pedido_eventos where autor_id = conta('01')), 0, 'nem o registro de eventos aponta para ele');
select is((select count(*)::int from entregadores_fixos), 0, 'sai dos fixos da loja');
select is((select count(*)::int from pedidos_cliente where nome = 'Marina Lopes'), 3, 'os dados do cliente nos outros pedidos ficam');

-- entrega do Beto, para a loja encerrada ter quem dependa dela
do $$ declare p uuid := (select id from t where n = 3); begin
  perform entrar('02'); perform aceitar_pedido(p); perform avancar_entrega(p, 'na_loja');
  perform avancar_entrega(p, 'coletado'); perform avancar_entrega(p, 'entregue', p_sem_codigo => true);
end $$;

-- dono: a loja 1 fecha com ele, a loja 2 tem outro dono
insert into equipe values ((select id from u where n = 2), conta('0b'), 'dono', 'Bia');
set local role authenticated;
select entrar('0a');
select is(resumo_exclusao() -> 'fecham' -> 0 ->> 'nome', 'Pizza Boa', 'o resumo mostra a loja que fecha');
select is((resumo_exclusao() -> 'fecham' -> 0 ->> 'equipe')::int, 1, 'com quantas pessoas perdem o acesso');
select is(resumo_exclusao() -> 'continuam', '["Pizza Dois"]'::jsonb, 'e a que continua com outro dono');
select lives_ok('select excluir_minha_conta()', 'o dono exclui a conta');
reset role;
select is((select count(*)::int from auth.users where id = conta('0a')), 0, 'o login some');
set local role anon;
select is((select array_agg(slug) from listar_lojas()), array['pizza-2'], 'só a loja com outro dono continua no catálogo');
reset role;
select is((select count(*)::int from pedidos_cliente c join pedidos p on p.id = c.pedido_id
  where p.empresa_id = (select id from u where n = 1)), 0, 'os dados dos clientes da loja encerrada somem');
select results_eq($$ select loja_nome, loja_telefone, loja_endereco from pedidos where empresa_id = (select id from u where n = 1) $$,
  $$ values ('Pizza Boa', '', '') $$, 'fica só a entrega feita por outro entregador');
select results_eq($$ select situacao, telefone, endereco from perfis where id = (select id from u where n = 1) $$,
  $$ values ('encerrado', '0000000000', 'Apagado') $$, 'sem cobrança, o contato da loja some');
select is((select count(*)::int from avisos where usuario_id = conta('0b') and titulo = 'Pizza Boa saiu do iziFood'), 1,
  'a equipe fica sabendo');
select is((select papel from equipe where usuario_id = conta('0b')), 'dono', 'e perde só o acesso àquela loja');
set local role authenticated;
select entrar('02');
select is((select count(*)::int from pedidos where entregador_id = auth.uid()), 1, 'o entregador mantém o histórico');
select entrar('0f');
select is((select count(*)::int from admin_perfis() where nome = 'Pizza Boa'), 0, 'o admin não vê mais a loja');
reset role;
select is((select count(*)::int from perfis where id = (select id from u where n = 1)), 1, 'o cadastro vazio ainda sustenta a entrega');
set local role authenticated;
select entrar('02');
select excluir_minha_conta();
reset role;
select is((select count(*)::int from perfis where id = (select id from u where n = 1)), 0, 'e some quando ninguém mais depende dele');

-- loja com cobrança
insert into faturas (empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em)
  select id, date '2026-11-01', 0, 0, 0, 5000, date '2026-12-10' from u where n = 2;
set local role authenticated;
select entrar('0b');
select is(resumo_exclusao() -> 'fecham' -> 0 ->> 'deve', 'true', 'o resumo avisa da fatura aberta');
select excluir_minha_conta();
select entrar('0f');
select is(admin_cobranca() -> 'faturas' -> 0 ->> 'telefone', '11999990000', 'a fatura continua com o contato da loja');
reset role;
select is((select count(*)::int from lojas) + (select count(*)::int from produtos) + (select count(*)::int from pedidos), 0,
  'e o resto da loja some');

select * from finish();
rollback;
