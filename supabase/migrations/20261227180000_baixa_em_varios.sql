-- Na correria, a loja entrega tudo primeiro e dá baixa depois, em vários de uma vez.

/** Encerra como entregues e devolve os que ficaram de fora: outro aparelho já encerrou, ou falta pagar.
    p_pagamento: como pagaram os pedidos do balcão que ainda estavam em aberto. */
create function public.dar_baixa(p_ids uuid[], p_pagamento public.forma_pagamento default null) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
  feitos uuid[] := '{}';
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 200 then
    raise exception 'Escolha de 1 a 200 pedidos.';
  end if;
  -- Na ordem do número: o cartão fidelidade conta um por vez, e dois aparelhos juntos não travam um ao outro.
  for pedido in
    select * from public.pedidos where id = any (p_ids) and empresa_id in (select public.minhas_empresas())
    order by empresa_id, numero for update
  loop
    begin
      if pedido.status = 'coletado' then
        perform public.encerrar_entrega(pedido.id, true);
      elsif pedido.retirada then
        perform public.entregar_no_balcao(pedido.id, case when pedido.origem = 'balcao' and pedido.pago_em is null then p_pagamento end);
      elsif pedido.confirmado_em is not null and pedido.status in ('recebido', 'buscando') then
        -- Saiu e ninguém marcou. Vai direto para entregue, sem dizer agora que está a caminho.
        perform privado.exigir_pago(pedido, 'dar baixa');
        update public.pedidos set status = 'entregue', entrega_propria = true, so_fixos = false, pronto = true, atualizado_em = now()
        where id = pedido.id;
        perform privado.registrar(pedido.id, 'entregue');
      else
        continue;
      end if;
      feitos := feitos || pedido.id;
    exception when raise_exception then
      null;
    end;
  end loop;
  return array(select x from unnest(p_ids) x where x <> all (feitos));
end $$;
revoke execute on function public.dar_baixa from public, anon, authenticated;
grant execute on function public.dar_baixa to authenticated;
