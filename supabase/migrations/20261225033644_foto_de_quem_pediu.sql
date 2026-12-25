-- A loja vê a foto de quem pediu enquanto o pedido está em andamento, se a pessoa entrou na conta e colocou uma.
-- O resto da conta continua fora: o pedido não diz de quem é.
create function public.fotos_de_quem_pediu(p_ids uuid[]) returns table (pedido_id uuid, foto text)
language sql stable security definer set search_path = '' as $$
  select p.id, c.foto
  from public.pedidos p
  join public.pedido_links k on k.pedido_id = p.id
  join public.contas c on c.id = k.cliente_id
  where p.id = any (p_ids) and c.foto is not null
    and p.empresa_id in (select public.minhas_empresas())
    and p.status not in ('entregue', 'nao_entregue', 'cancelado')
$$;
revoke execute on function public.fotos_de_quem_pediu from public, anon;
grant execute on function public.fotos_de_quem_pediu to authenticated;
