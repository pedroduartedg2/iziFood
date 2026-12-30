begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(32);

create function entrar(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id, 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || id, true);
$$;
grant execute on function entrar to authenticated;
create function cnh() returns text language sql as $$
  insert into storage.objects (bucket_id, name) values ('cnh', auth.uid() || '/' || gen_random_uuid() || '.pdf') returning name $$;
grant execute on function cnh to authenticated;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || x)::uuid, x || '@teste.dev'
  from unnest(array['0a', '0b', '01', 'ad']) x;
insert into privado.administradores values ('00000000-0000-0000-0000-0000000000ad');
create temp table u (id uuid);
grant all on u to authenticated;

-- Um pedido do catálogo de R$ 50,00 mais R$ 7,00 de entrega, já na rua.
create function na_rua(p_origem text, p_fonte text default null, p_campanha text default '') returns uuid language plpgsql security definer as $$
declare novo uuid;
begin
  insert into pedidos (origem, status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave, destino_bairro,
    taxa_centavos, pagamento, entregador_id, entregador_nome)
  values (p_origem, 'coletado', (select id from u), 'x', 'x', 'x', 'x', 'Centro', 700, 'pago', '00000000-0000-0000-0000-000000000001', 'Ana')
  returning id into novo;
  insert into pedidos_cliente (pedido_id, nome, telefone, endereco, itens, valor_centavos)
  values (novo, 'Maria', '11988887777', 'Rua X, 10', 'Pizza', 5700);
  if p_fonte is not null then
    insert into privado.origem_do_pedido (pedido_id, loja_id, fonte, campanha) values (novo, (select id from u), p_fonte, p_campanha);
  end if;
  return novo;
end $$;
grant execute on function na_rua to authenticated;

set local role authenticated;
select entrar('01');
insert into perfis (id, tipo, nome, telefone, cidade, uf, veiculo) values
  (auth.uid(), 'entregador', 'Ana', '11999990001', 'São Paulo', 'SP', 'moto');
select salvar_documentos('Mãe', '11955554444', 'v1', cnh(), 'AB', '2099-01-01');
select entrar('0a');
insert into u select id from criar_empresa('Pizza Boa', '11999990000', 'Rua Augusta, 100', 'São Paulo', 'SP');
insert into lojas (id, slug, categoria, taxa_centavos) select id, 'pizza-boa', 'Pizza', 700 from u;
insert into produtos (loja_id, nome, categoria, preco_centavos) select id, 'Calabresa', 'Pizzas', 5000 from u;
update lojas set aberta = true;
select throws_ok($$ select admin_cobranca() $$, '42501', null, 'loja não vê a cobrança geral');
select throws_ok($$ select admin_salvar_cobranca(0, 0, 0, 1, 0, null, null, null) $$, '42501', null, 'nem muda preços');
select throws_ok($$ insert into faturas (empresa_id, mes) values ((select id from u), '2020-01-01') $$, '42501', null, 'nem mexe em fatura');
select entrar('0b');
select throws_ok($$ select cobranca_da_loja((select id from u)) $$, '42501', null, 'outra loja não vê o plano');

select entrar('ad');
select is((select precos() ->> 'comissao_bps'), '0', 'começa sem cobrar nada');
select admin_decidir(id, 'aprovado') from u;
select admin_decidir('00000000-0000-0000-0000-000000000001', 'aprovado');
select admin_salvar_cobranca(4900, 800, 30, 10, 5, 'izi@teste.dev', 'iziFood', 'São Paulo');
select is((select precos()), '{"mensalidade_centavos": 4900, "comissao_bps": 800, "dias_gratis": 30}'::jsonb, 'preço novo vale');
reset role;
set local role anon;
select is((select precos() ->> 'mensalidade_centavos'), '4900', 'e aparece para quem ainda não tem conta');
reset role;
select entrar('0a');
select is((select count(*)::int from avisos where tipo = 'preco'), 1, 'loja é avisada da mudança');
select ok((select cobranca_da_loja((select id from u)) ->> 'gratis_ate') is not null, 'aprovada começa no período grátis');
select entrar('01');
select avancar_entrega(na_rua('catalogo', 'izifood'), 'entregue', p_sem_codigo => true);
reset role;
select is((select count(*)::int from privado.comissoes), 0, 'período grátis não gera comissão');

-- Acaba o período grátis
update privado.contratos set cobrar_desde = (date_trunc('month', privado.hoje()) - interval '2 months' + interval '9 days')::date;
set local role authenticated;
select avancar_entrega(na_rua('catalogo', 'izifood'), 'entregue', p_sem_codigo => true);
select avancar_entrega(na_rua('manual'), 'entregue', p_sem_codigo => true);
select avancar_entrega(na_rua('catalogo', 'izifood'), 'nao_entregue');
reset role;
select is((select array[count(*), sum(base_centavos), sum(valor_centavos)]::int[] from privado.comissoes), array[1, 5000, 400],
  'comissão só do que veio da lista, e só sobre os produtos');
set local role authenticated;
select avancar_entrega(na_rua('catalogo', 'direto'), 'entregue', p_sem_codigo => true);
select avancar_entrega(na_rua('catalogo', 'instagram', 'natal'), 'entregue', p_sem_codigo => true);
select avancar_entrega(na_rua('catalogo', 'mesa'), 'entregue', p_sem_codigo => true);
select avancar_entrega(na_rua('catalogo'), 'entregue', p_sem_codigo => true);
reset role;
select is((select count(*)::int from privado.comissoes), 1, 'link da loja, campanha, mesa e pedido sem origem não pagam');
set local role authenticated;
select avancar_entrega(na_rua('catalogo', 'izifood', 'natal'), 'entregue', p_sem_codigo => true);
reset role;
select is((select count(*)::int from privado.comissoes), 1, 'campanha da loja com o nome izifood no link também não');
set local role authenticated;
select throws_ok($$ select privado.veio_da_lista(gen_random_uuid()) $$, '42501', null, 'ninguém de fora consulta a origem');
reset role;

-- Mês passado inteiro no preço antigo e o pedido dentro dele
update privado.precos set criado_em = now() - interval '3 months';
update privado.comissoes set mes = (mes - interval '1 month')::date;
set local role authenticated;
select entrar('0a');
select is((select jsonb_array_length(cobranca_da_loja((select id from u)) -> 'faturas')), 1, 'fecha a fatura do mês passado');
select is((select array[pedidos, comissao_centavos, mensalidade_centavos, total_centavos]::int[] from faturas), array[1, 400, 4900, 5300],
  'com comissão e mensalidade');
select is((select extract(day from mes)::int from faturas), 1, 'o mês que começou grátis não gera fatura');
select ok((select vence_em >= (now() at time zone 'America/Sao_Paulo')::date + 5 from faturas), 'nunca nasce vencida');
select cobranca_da_loja((select id from u));
select is((select count(*)::int from faturas), 1, 'abrir de novo não duplica');
select is((select count(*)::int from avisos where tipo = 'fatura'), 1, 'e avisa uma vez');
select is((select cobranca_da_loja((select id from u)) -> 'pix' ->> 'chave'), 'izi@teste.dev', 'mostra para onde pagar');
select entrar('0b');
select is((select count(*)::int from faturas), 0, 'outra loja não vê a fatura');
select throws_ok($$ select informar_fatura((select id from faturas)) $$, 'P0001', null, 'nem mexe nela');

-- Atraso
reset role;
select is((ver_loja('pizza-boa') ->> 'aberta')::boolean, true, 'dentro do prazo a loja fica aberta');
update faturas set vence_em = privado.hoje() - 5;
select is((ver_loja('pizza-boa') ->> 'aberta')::boolean, true, 'na tolerância também');
update faturas set vence_em = privado.hoje() - 6;
select is((ver_loja('pizza-boa') ->> 'aberta')::boolean, false, 'depois dela o catálogo fecha');
set local role authenticated;
select entrar('0a');
select informar_fatura(id) from faturas;
select is((ver_loja('pizza-boa') ->> 'aberta')::boolean, true, 'avisar que pagou reabre');
select entrar('ad');
select admin_decidir_fatura((admin_cobranca() -> 'faturas' -> 0 ->> 'id')::uuid, false);
select is((ver_loja('pizza-boa') ->> 'aberta')::boolean, false, 'se o Pix não caiu, fecha de novo');
select admin_decidir_fatura((admin_cobranca() -> 'faturas' -> 0 ->> 'id')::uuid, true);
select is((ver_loja('pizza-boa') ->> 'aberta')::boolean, true, 'paga, volta ao normal');
select is((admin_cobranca() ->> 'recebido_centavos')::int, 5300, 'e entra no recebido');

-- Preço combinado
select admin_preco_loja((select id from u), 0, 500);
select is((select array[mensalidade_centavos, comissao_bps] from admin_perfis() where tipo = 'empresa'), array[0, 500], 'loja com preço próprio');
select admin_preco_loja((select id from u), null, null);
select is((select array[mensalidade_centavos, comissao_bps] from admin_perfis() where tipo = 'empresa'), array[4900, 800], 'e volta ao padrão');

select * from finish();
rollback;
