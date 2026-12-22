-- Resumo de vendas da loja: total, dia a dia e o que mais sai. Conta o que foi entregue, no dia da entrega.
-- O histórico do painel traz só os 100 pedidos mais recentes, por isso a soma é feita aqui.

create index pedidos_entregues on public.pedidos (empresa_id, atualizado_em) where status = 'entregue';

create function privado.vendas(p_empresa uuid, p_periodo text, momento timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = p_empresa);
  agora timestamp := momento at time zone tz;
  hoje date := agora::date;
  inicio date := case p_periodo when 'hoje' then hoje when 'semana' then hoje - 6 when 'mes' then date_trunc('month', agora)::date end;
  volta interval := case p_periodo when 'mes' then interval '1 month' else interval '7 days' end;
begin
  if inicio is null then
    raise exception 'Período inválido.';
  end if;
  return (
    with entregues as (
      select p.id, c.valor_centavos as valor, p.atualizado_em at time zone tz as quando
      from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
      where p.empresa_id = p_empresa and p.status = 'entregue'
        and p.atualizado_em >= (inicio - volta) at time zone tz and p.atualizado_em <= momento
    ),
    atuais as (select * from entregues where quando >= inicio),
    itens as (
      select (array_agg(i.nome order by i.id desc))[1] as nome, sum(i.quantidade) as quantidade,
        sum(i.quantidade * i.preco_centavos) as total
      from atuais a join public.pedido_itens i on i.pedido_id = a.id
      group by coalesce(i.produto_id::text, i.nome) -- o produto pode ter mudado de nome
      order by 2 desc, 3 desc, 1 limit 5
    )
    select jsonb_build_object(
      'total', (select coalesce(sum(valor), 0) from atuais),
      'pedidos', (select count(*) from atuais),
      -- Até a mesma hora, para não comparar um dia pela metade com um dia inteiro.
      'anterior', (select coalesce(sum(valor), 0) from entregues where quando <= agora - volta),
      'dias', (
        select jsonb_agg(jsonb_build_object('dia', d::date, 'total', coalesce(x.total, 0), 'pedidos', coalesce(x.pedidos, 0)) order by d)
        from generate_series(inicio::timestamp, hoje::timestamp, interval '1 day') d
        left join (select quando::date as dia, sum(valor) as total, count(*) as pedidos from atuais group by 1) x on x.dia = d::date
      ),
      'produtos', (select coalesce(jsonb_agg(to_jsonb(itens) order by quantidade desc, total desc, nome), '[]') from itens),
      -- Pedido anotado à mão tem os itens em texto livre e fica fora dos mais vendidos.
      'a_mao', (select count(*) from atuais a where not exists (select 1 from public.pedido_itens i where i.pedido_id = a.id))
    )
  );
end $$;

create function public.resumo_vendas(p_empresa_id uuid, p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return privado.vendas(p_empresa_id, p_periodo);
end $$;

revoke execute on function privado.vendas, public.resumo_vendas from public, anon, authenticated;
grant execute on function public.resumo_vendas to authenticated;
