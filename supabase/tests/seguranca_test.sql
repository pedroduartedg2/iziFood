begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(12);

-- ---------------------------------------------------------------- o que está aberto
-- Mudou de propósito? Atualize a lista. Mudou sem querer? O teste pegou uma porta aberta.
select set_eq($$
  select p.proname::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
$$, array[
  'aceitar_mudanca', 'acompanhar', 'apagar_meus_dados', 'avaliar_pedido', 'avisar_meu_pedido', 'buscar_produtos', 'cancelar_meu_pedido', 'chave_push',
  'combo_valido', 'horarios_para_marcar', 'informar_pix', 'listar_lojas', 'marcar_local', 'marcar_parada', 'meus_pedidos', 'origem_do_meu_pedido', 'pedir', 'pedir_cobranca', 'pedir_cobranca_cartao',
  'precos', 'querer_novidades', 'trocar_pagamento', 'ver_convite', 'ver_cupom', 'ver_loja', 'ver_rota', 'visitar_loja'
], 'visitante só chama estas funções');
select is_empty($$
  select c.relname from pg_class c where c.relnamespace in ('public'::regnamespace, 'privado'::regnamespace) and c.relkind in ('r', 'v', 'm', 'p')
    and has_table_privilege('anon', c.oid, 'select, insert, update, delete')
$$, 'visitante não toca em nenhuma tabela');
select is_empty($$
  select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity
$$, 'toda tabela aberta para a API filtra as linhas');
select ok(not has_schema_privilege('anon', 'privado', 'usage') and not has_schema_privilege('authenticated', 'privado', 'usage'),
  'a área privada não abre para ninguém');
select is_empty($$
  select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'privado'::regnamespace) and p.prosecdef
    and not exists (select 1 from unnest(p.proconfig) x where x like 'search_path=%')
$$, 'função com mais poder tem o caminho fixo');
create table public.nova_de_teste (id int);
select ok(not has_table_privilege('anon', 'public.nova_de_teste', 'select, insert, update, delete')
  and not has_table_privilege('authenticated', 'public.nova_de_teste', 'select, insert, update, delete'), 'tabela nova nasce fechada');

-- ---------------------------------------------------------------- enxurrada de pedidos
insert into public.perfis (id, tipo, nome, telefone, endereco, cidade, uf, situacao)
values ('00000000-0000-0000-0000-0000000000f0', 'empresa', 'Loja Freio', '32999990000', 'Rua A, 1', 'Tombos', 'MG', 'aprovado');

create function pg_temp.pedido(ip text, origem text default 'catalogo') returns uuid language plpgsql as $$
declare novo uuid;
begin
  perform set_config('request.headers', case when ip is null then '' else json_build_object('cf-connecting-ip', ip)::text end, true);
  insert into public.pedidos (origem, status, confirmado_em, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro, taxa_centavos, pagamento)
  values (origem, 'recebido', null, '00000000-0000-0000-0000-0000000000f0', 'Loja Freio', '32999990000', 'Rua A, 1', 'tombos-mg', 'Centro', 0, 'dinheiro')
  returning id into novo;
  return novo;
end $$;

select lives_ok($$ select pg_temp.pedido('200.1.2.3') from generate_series(1, 10) $$, 'dez pedidos da mesma rede entram');
select throws_like($$ select pg_temp.pedido('200.1.2.3') $$, 'Muitos pedidos%', 'o décimo primeiro espera');
select lives_ok($$ select pg_temp.pedido('200.1.2.4'), pg_temp.pedido(null), pg_temp.pedido('isto não é um endereço') $$,
  'outra rede, sem endereço ou com endereço estranho seguem');
update public.pedidos set confirmado_em = now() where id = (select pedido_id from privado.pedido_redes where rede = '200.1.2.3' limit 1);
select lives_ok($$ select pg_temp.pedido('200.1.2.3') $$, 'a loja confirmou um: abre lugar para outro');
select pg_temp.pedido('2804:14d:1:2::' || x) from generate_series(1, 10) x;
select throws_like($$ select pg_temp.pedido('2804:14d:1:2:ffff::1') $$, 'Muitos pedidos%', 'no IPv6, trocar o final do endereço não adianta');
select lives_ok($$ select pg_temp.pedido('200.1.2.3', 'manual') $$, 'pedido lançado pela loja não conta');

select * from finish();
rollback;
