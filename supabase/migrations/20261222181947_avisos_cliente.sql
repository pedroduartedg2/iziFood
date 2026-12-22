-- Quem pediu recebe o andamento no celular mesmo com a página fechada, sem criar conta.
-- O aparelho fica ligado ao link do pedido e é apagado quando o pedido termina.

create table public.pedido_aparelhos (
  token uuid not null references public.pedido_links (token) on delete cascade,
  -- Mesma regra de dispositivos: o servidor só faz POST nos serviços de push dos navegadores.
  endpoint text not null check (
    endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
  ),
  p256dh text not null,
  auth text not null,
  primary key (token, endpoint)
);
alter table public.pedido_aparelhos enable row level security;
revoke all on public.pedido_aparelhos from anon, authenticated;
grant select, delete on public.pedido_aparelhos to service_role;

create function public.avisar_meu_pedido(p_token uuid, p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
    where k.token = p_token and p.status not in ('entregue', 'nao_entregue', 'cancelado')
  ) then
    return;
  end if;
  -- O link pode ser compartilhado, mas não vira lista de envio.
  if (select count(*) from public.pedido_aparelhos where token = p_token and endpoint <> p_endpoint) >= 5 then
    raise exception 'Este pedido já avisa outros aparelhos.';
  end if;
  insert into public.pedido_aparelhos (token, endpoint, p256dh, auth)
  values (p_token, p_endpoint, p_p256dh, p_auth)
  on conflict (token, endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

-- O que vale um aviso para o cliente. null: a mudança não interessa a ele.
create function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', 'Pedido cancelado', 'corpo', case
        when agora.pix_informado_em is not null or agora.pix_confirmado_em is not null
          then 'Fale com ' || agora.loja_nome || ' para receber o Pix de volta.'
        when agora.confirmado_em is not null then agora.loja_nome || ' cancelou o pedido. Se tiver dúvida, fale com a loja.'
        else agora.loja_nome || ' não pôde aceitar. Nada será cobrado.' end)
    when agora.status <> antes.status and agora.status = 'entregue' then
      jsonb_build_object('fim', true, 'titulo', 'Pedido entregue', 'corpo', 'Bom apetite!')
    when agora.status <> antes.status and agora.status = 'nao_entregue' then
      jsonb_build_object('fim', true, 'titulo', 'Não conseguimos entregar', 'corpo', 'Fale com ' || agora.loja_nome || ' para resolver.')
    when agora.status <> antes.status and agora.status = 'coletado' then
      jsonb_build_object('fim', false, 'titulo', 'Saiu para entrega',
        'corpo', split_part(agora.entregador_nome, ' ', 1) || ' está indo até você.')
    when antes.confirmado_em is null and agora.confirmado_em is not null then case
      when agora.pagamento = 'pix' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta o Pix',
          'corpo', 'Toque para pagar e ' || agora.loja_nome || ' começar a preparar.')
      else jsonb_build_object('fim', false, 'titulo', 'Pedido aceito', 'corpo', agora.loja_nome || ' está preparando.') end
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', 'Pix recebido', 'corpo', agora.loja_nome || ' está preparando seu pedido.')
  end
$$;

create function privado.avisar_cliente() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  link uuid := (select token from public.pedido_links where pedido_id = new.id);
  novidade jsonb;
  url text;
  segredo text;
begin
  if not exists (select 1 from public.pedido_aparelhos where token = link) then
    return null;
  end if;
  -- Quem cancelou foi o próprio cliente: não precisa avisar.
  if new.status = 'cancelado' and new.confirmado_em is null and new.empresa_id not in (select public.minhas_empresas()) then
    delete from public.pedido_aparelhos where token = link;
    return null;
  end if;
  novidade := privado.novidade_do_pedido(old, new);
  select decrypted_secret into url from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into segredo from vault.decrypted_secrets where name = 'push_segredo';
  if novidade is not null and url is not null and segredo is not null then
    perform net.http_post(
      url := url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-segredo', segredo),
      body := jsonb_build_object('pedido', novidade || jsonb_build_object('token', link))
    );
  end if;
  return null;
end $$;
create trigger pedido_avisa_cliente after update of status, confirmado_em, pix_confirmado_em on public.pedidos
  for each row execute function privado.avisar_cliente();

revoke execute on function privado.novidade_do_pedido, privado.avisar_cliente, public.avisar_meu_pedido
from public, anon, authenticated;
grant execute on function public.avisar_meu_pedido to anon, authenticated;
-- É a parte pública da chave: o navegador do cliente também precisa dela.
grant execute on function public.chave_push to anon;
