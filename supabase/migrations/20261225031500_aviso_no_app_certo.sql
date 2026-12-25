-- Quem tem loja e também entrega instala mais de um app no mesmo celular. Cada aviso chega só no app dele.
-- O que é da loja leva empresa_id. Do entregador são os avisos de entrega e do cadastro dele. Os de quem opera vão no da loja.
alter table public.avisos add column app text not null generated always as (
  case when empresa_id is null and (pedido_id is not null or tipo = 'cadastro') then 'entregador' else 'loja' end
) stored;

-- Vazio é o aparelho de antes desta mudança. Ele se identifica quando a pessoa abre o app.
alter table public.dispositivos add column app text check (app in ('cliente', 'loja', 'entregador', 'vendas'));

drop function public.registrar_dispositivo(text, text, text);
-- Se outra pessoa entrar no mesmo aparelho, o aparelho passa a ser dela.
create function public.registrar_dispositivo(p_endpoint text, p_p256dh text, p_auth text, p_app text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.dispositivos as d (endpoint, usuario_id, p256dh, auth, app)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, p_app)
  on conflict (endpoint) do update
    set usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth, app = coalesce(excluded.app, d.app)
$$;

-- Para onde vai cada aviso. Sem o app certo instalado, vale o endereço antigo, para ninguém ficar sem aviso.
create function public.aparelhos_dos_avisos(p_ids bigint[])
returns table (pedido_id uuid, tipo text, titulo text, corpo text, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = '' as $$
  select a.pedido_id, a.tipo, a.titulo, a.corpo, d.endpoint, d.p256dh, d.auth
  from public.avisos a join public.dispositivos d on d.usuario_id = a.usuario_id
  where a.id = any (p_ids) and (
    d.app = a.app
    or (d.app is null or d.app = 'cliente')
      and not exists (select 1 from public.dispositivos o where o.usuario_id = a.usuario_id and o.app = a.app)
  )
$$;

revoke execute on function public.registrar_dispositivo, public.aparelhos_dos_avisos from public, anon, authenticated;
grant execute on function public.registrar_dispositivo to authenticated;
grant execute on function public.aparelhos_dos_avisos to service_role;
