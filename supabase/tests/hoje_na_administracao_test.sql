begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(20);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
$$;
create function conta(id text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || id)::uuid $$;
grant execute on function entrar, conta to anon, authenticated;
-- 0a dono das lojas, 0b entregador, 0f opera o iziFood.
insert into auth.users (id, email) select conta(x), x || '@teste.dev' from unnest(array['0a', '0b', '0f']) x;
insert into privado.administradores values (conta('0f'));

select entrar('0a');
create temp table u as select 1 as n, id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
insert into u select 2, id from criar_empresa('Loja Modelo', '11999990000', 'Rua Augusta, 200', 'São Paulo', 'SP');
insert into u select 3, id from criar_empresa('Loja Fechada', '11999990000', 'Rua Augusta, 300', 'São Paulo', 'SP');
insert into lojas (id, slug, categoria, taxa_centavos, aberta) select id, 'loja-' || n, 'Lanches', 500, n < 3 from u;
select set_config('request.jwt.claims', '', true);
update perfis set situacao = 'aprovado';
update lojas set demonstracao = true where slug = 'loja-2';

-- nome, loja, situação, aceito, há quantos minutos mudou, valor
create temp table feitos (nome text, id uuid default gen_random_uuid(), numero bigint);
create function pg_temp.faz(p_nome text, p_loja int, p_status status_pedido, p_aceito boolean, p_ha int, p_origem text default 'catalogo', p_agenda timestamptz default null)
returns void language plpgsql as $$
declare
  novo uuid;
  n bigint;
begin
  insert into pedidos (origem, status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento, pronto,
    entregador_id, entregador_nome, entregador_telefone, criado_em, atualizado_em, confirmado_em, agendado_para)
  select p_origem, p_status, f.id, f.nome, f.telefone, 'Rua Augusta', f.cidade_chave, 'Centro', 500, 'cartao', p_status not in ('recebido', 'cancelado'),
    case when p_status in ('aceito', 'coletado', 'entregue') then f.id end, case when p_status in ('aceito', 'coletado', 'entregue') then 'Ana' end,
    case when p_status in ('aceito', 'coletado', 'entregue') then '11988880000' end,
    now() - make_interval(mins => p_ha), now() - make_interval(mins => p_ha), case when p_aceito then now() end, p_agenda
  from perfis f where f.id = (select u.id from u where u.n = p_loja)
  returning id, numero into novo, n;
  insert into pedidos_cliente (pedido_id, nome, telefone, endereco, itens, valor_centavos) values (novo, 'Cliente Secreto', '11977770000', 'Rua Escondida, 9', '1x Pizza', 4000);
  insert into feitos values (p_nome, novo, n);
end $$;

select pg_temp.faz('calado', 1, 'recebido', false, 6);
select pg_temp.faz('recente', 1, 'recebido', false, 1);
select pg_temp.faz('cozinha', 1, 'recebido', true, 40);
select pg_temp.faz('marcado', 1, 'recebido', false, 40, 'catalogo', now() + interval '5 hours');
select pg_temp.faz('sem ninguem', 1, 'buscando', true, 20);
select pg_temp.faz('na rua', 1, 'coletado', true, 70);
select pg_temp.faz('entregue', 1, 'entregue', true, 1);
select pg_temp.faz('cancelado', 1, 'cancelado', false, 1);
select pg_temp.faz('balcao', 1, 'recebido', false, 50, 'balcao');
select pg_temp.faz('de exemplo', 2, 'recebido', false, 30);
-- O teste pode rodar logo depois da meia-noite: o que é de hoje fica em hoje.
update pedidos set criado_em = now() where origem <> 'balcao' and status in ('entregue', 'cancelado', 'coletado');
create temp table esperado as select count(*) filter (where p.status <> 'cancelado')::int as pedidos
  from pedidos p where p.empresa_id = (select id from u where n = 1)
    and p.criado_em >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
grant select on feitos, u, esperado to anon, authenticated;

set local role authenticated;
select entrar('0a');
select throws_ok($$ select admin_hoje() $$, '42501', null, 'a loja não vê o dia do iziFood');
select throws_ok($$ select admin_pedido(1) $$, '42501', null, 'nem abre pedido dos outros');
reset role;
set local role anon;
select throws_ok($$ select admin_hoje() $$, '42501', null, 'sem login também não');
select throws_ok($$ select admin_pedido(1) $$, '42501', null, 'nem pelo número');
reset role;
set local role authenticated;
select entrar('0f');
create temp table d as select admin_hoje() as r;
select is((select (r ->> 'pedidos')::int from d), (select pedidos from esperado), 'conta os pedidos do dia, sem os cancelados e sem a demonstração');
select is((select (r ->> 'cancelados')::int from d), 1, 'os cancelados ficam à parte');
select is((select (r ->> 'vendas_centavos')::int from d), (select pedidos * 4000 from esperado), 'soma as vendas');
select is((select (r ->> 'lojas_abertas')::int from d), 1, 'loja aberta, sem a demonstração');
select is((select (r ->> 'lojas')::int from d), 2, 'de quantas');
select is((select (r ->> 'entregadores_online')::int from d), 0, 'ninguém online');
create temp table parados as select x ->> 'situacao' as situacao, (x ->> 'numero')::bigint as numero, x from d, jsonb_array_elements(r -> 'parados') x;
select is((select situacao from parados where numero = (select numero from feitos where nome = 'calado')), 'sem_resposta', 'a loja não respondeu em 5 minutos');
select is((select situacao from parados where numero = (select numero from feitos where nome = 'sem ninguem')), 'sem_entregador', 'ninguém aceitou em 15');
select is((select situacao from parados where numero = (select numero from feitos where nome = 'na rua')), 'na_rua', 'saiu há mais de uma hora');
select is((select count(*)::int from parados), 3, 'recente, na cozinha, marcado, balcão e demonstração não entram');
select ok((select r::text from d) !~ 'Secreto|Escondida|977770000', 'nada de quem pediu');

create temp table p as select admin_pedido((select numero from feitos where nome = 'na rua')) as r;
select is((select r ->> 'loja_nome' from p), 'Pizza Boa', 'acha o pedido pelo número');
select is((select r ->> 'entregador_nome' from p), 'Ana', 'com quem está levando');
select is((select (r ->> 'valor_centavos')::int from p), 4000, 'e o valor');
select ok((select r::text from p) !~ 'Secreto|Escondida|977770000', 'também sem nada de quem pediu');
select is(admin_pedido(999999999), null, 'número que não existe volta vazio');

select * from finish();
rollback;
