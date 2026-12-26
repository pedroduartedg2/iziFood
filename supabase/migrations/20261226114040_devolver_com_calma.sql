-- O Mercado Pago pode dizer "tente mais tarde" e devolver mesmo assim. Um pedido repetido segundos depois devolveu em dobro.
-- Agora só se pede de novo depois de 3 minutos, tempo de a primeira devolução aparecer para quem confere.
alter table privado.cobrancas_pix add column devolvendo_desde timestamptz;

create or replace function public.mp_reservar_parte(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c privado.cobrancas_pix;
  pedido public.pedidos;
  tentar boolean;
begin
  select p.* into pedido from public.pedidos p
  where p.id = (select x.pedido_id from privado.cobrancas_pix x where x.id = p_id) for update;
  select * into c from privado.cobrancas_pix where id = p_id for update;
  if not coalesce(privado.falta_devolver_parte(c, pedido), false) then
    return null;
  end if;
  if c.devolvendo_ate is null then
    update privado.cobrancas_pix set devolvendo_ate = pedido.total_centavos, devolvendo_desde = null where id = p_id returning * into c;
  end if;
  tentar := coalesce(c.devolvendo_desde < now() - interval '3 minutes', true);
  if tentar then
    update privado.cobrancas_pix set devolvendo_desde = now() where id = p_id;
  end if;
  return jsonb_build_object('tentar', tentar, 'ate', c.devolvendo_ate, 'centavos', c.centavos - c.devolvido_centavos - c.devolvendo_ate);
end $$;
