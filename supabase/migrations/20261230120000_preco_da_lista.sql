-- A comissão passa a ser só do pedido que veio da lista de lojas do iziFood. Link próprio, mesa, campanha da loja,
-- balcão e pedido anotado ficam só na mensalidade. Sem origem anotada, não cobra.

create function privado.veio_da_lista(p_pedido uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  -- Campanha é sempre link da loja, mesmo que alguém escreva "izifood" nele.
  select exists (select 1 from privado.origem_do_pedido o where o.pedido_id = p_pedido and o.fonte = 'izifood' and o.campanha = '')
$$;
revoke execute on function privado.veio_da_lista from public, anon, authenticated;

create or replace function privado.registrar_comissao() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  base integer;
  bps integer;
begin
  if not privado.veio_da_lista(new.id) or not exists (
    select 1 from privado.contratos where empresa_id = new.empresa_id and cobrar_desde <= privado.hoje()
  ) then
    return null;
  end if;
  select c.valor_centavos - new.taxa_centavos into base from public.pedidos_cliente c where c.pedido_id = new.id;
  bps := (privado.preco(new.empresa_id, now())).comissao;
  insert into privado.comissoes (pedido_id, empresa_id, mes, base_centavos, valor_centavos)
  values (new.id, new.empresa_id, date_trunc('month', privado.hoje())::date, base, round(base::numeric * bps / 10000))
  on conflict do nothing;
  return null;
end $$;

-- A planilha diz quais vieram da lista, para a loja conferir a comissão.
create or replace function public.planilha_vendas(p_empresa_id uuid, p_mes date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = p_empresa_id);
  inicio timestamp := date_trunc('month', p_mes::timestamp);
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'numero', p.numero, 'quando', to_char(p.atualizado_em at time zone tz, 'YYYY-MM-DD"T"HH24:MI'),
      'origem', p.origem, 'da_lista', privado.veio_da_lista(p.id), 'retirada', p.retirada, 'no_local', p.no_local, 'pagamento', p.pagamento,
      'total', c.valor_centavos, 'taxa', p.taxa_centavos, 'desconto', c.desconto_centavos, 'comissao', coalesce(k.valor_centavos, 0)
    ) order by p.atualizado_em, p.numero), '[]')
    from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    left join privado.comissoes k on k.pedido_id = p.id
    where p.empresa_id = p_empresa_id and p.status = 'entregue'
      and p.atualizado_em >= inicio at time zone tz and p.atualizado_em < (inicio + interval '1 month') at time zone tz
  );
end $$;

-- O preço padrão novo, só onde o antigo está valendo. Loja com preço combinado continua com o dela.
do $$
begin
  if (select mensalidade = 11990 and comissao = 800 from privado.preco(null, now())) then
    insert into privado.precos (mensalidade_centavos, comissao_bps) values (14990, 800);
    perform privado.avisar_equipe(c.empresa_id, 'preco', 'O preço do iziFood mudou',
      'A mensalidade passa a ser R$ 149,90, e os 8% ficam só nos pedidos que vêm da lista do iziFood. Pelo seu link, sem comissão.', null, 'dono')
    from privado.contratos c join public.lojas l on l.id = c.empresa_id
    where not l.demonstracao
      and coalesce((select x.mensalidade_centavos is null and x.comissao_bps is null from privado.precos x where x.empresa_id = c.empresa_id order by x.id desc limit 1), true);
  end if;
end $$;
