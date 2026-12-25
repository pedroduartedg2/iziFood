-- O que cada loja escolheu para o WhatsApp: o número, quais avisos saem e o que fazer quando acabam as mensagens
-- grátis da Meta. A ligação do número com a Meta entra depois, e lê daqui. Sem linha, a loja ainda não pediu.
create table privado.whatsapp_lojas (
  loja_id uuid primary key references public.lojas (id) on delete cascade,
  numero text not null check (numero ~ '^\d{10,11}$'),
  avisos text[] not null check (
    cardinality(avisos) > 0 and avisos <@ array['aceito', 'pago', 'pronto', 'saiu', 'entregue', 'cancelado']),
  -- Falso pausa os envios no fim das grátis. Nos dias de teste pausa sempre, valha o que valer aqui.
  passa_das_gratis boolean not null default false,
  pedida_em timestamptz not null default now()
);

create function public.whatsapp_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  return jsonb_build_object('pedido', (
    select jsonb_build_object('numero', numero, 'avisos', avisos, 'passa_das_gratis', passa_das_gratis)
    from privado.whatsapp_lojas where loja_id = p_empresa_id));
end $$;

-- Sem número, a loja desiste.
create function public.salvar_whatsapp(p_empresa_id uuid, p_numero text, p_avisos text[], p_passa_das_gratis boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  if p_numero is null then
    delete from privado.whatsapp_lojas where loja_id = p_empresa_id;
    return;
  end if;
  if p_numero !~ '^\d{10,11}$' then
    raise exception 'Confira o número, com DDD.';
  end if;
  if coalesce(cardinality(p_avisos), 0) = 0 then
    raise exception 'Deixe pelo menos um aviso ligado.';
  end if;
  insert into privado.whatsapp_lojas (loja_id, numero, avisos, passa_das_gratis)
  values (p_empresa_id, p_numero, p_avisos, coalesce(p_passa_das_gratis, false))
  on conflict (loja_id) do update
    set numero = excluded.numero, avisos = excluded.avisos, passa_das_gratis = excluded.passa_das_gratis;
end $$;

revoke execute on function public.whatsapp_da_loja, public.salvar_whatsapp from public, anon;
grant execute on function public.whatsapp_da_loja, public.salvar_whatsapp to authenticated;
