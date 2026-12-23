-- A entrega só aparece para o entregador com o pedido pronto. Chamar já marca como pronto,
-- então ninguém fica esperando na porta da loja.

update public.pedidos set pronto = true where status in ('buscando', 'aceito', 'na_loja', 'coletado') and not pronto;
alter table public.pedidos add constraint pedidos_chama_pronto check (pronto or status <> 'buscando');

create or replace function public.chamar_entregador(p_id uuid, p_so_fixos boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'buscando', pronto = true, so_fixos = p_so_fixos, atualizado_em = now(),
    confirmado_em = coalesce(confirmado_em, now())
  where id = p_id and empresa_id in (select public.minhas_empresas())
    and (status = 'recebido' or (status = 'buscando' and so_fixos and not p_so_fixos))
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  if pedido.pagamento = 'pix' and pedido.pix_confirmado_em is null then
    raise exception 'Confirme que o Pix caiu antes de chamar o entregador.';
  end if;
  if p_so_fixos then
    perform privado.exigir_fixos(pedido.empresa_id);
  end if;
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar_entregadores(pedido);
end $$;

-- Agora só serve para quem vai buscar na loja.
create or replace function public.marcar_pronto(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pedidos set pronto = true, atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and not pronto and retirada and status = 'recebido';
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, 'pronto');
end $$;

create or replace function public.criar_pedido(
  p_empresa_id uuid,
  p_cliente_nome text,
  p_cliente_telefone text,
  p_cliente_endereco text,
  p_cliente_bairro text,
  p_itens text,
  p_valor_centavos integer,
  p_taxa_centavos integer,
  p_pagamento public.forma_pagamento,
  p_cliente_complemento text default null,
  p_troco_centavos integer default null,
  p_observacao text default null,
  p_chamar_agora boolean default true,
  p_so_fixos boolean default false,
  p_retirada boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  loja public.perfis;
  pedido public.pedidos;
  chamar boolean := p_chamar_agora and not p_retirada;
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  if p_so_fixos and not p_retirada then
    perform privado.exigir_fixos(p_empresa_id);
  end if;
  select * into loja from public.perfis where id = p_empresa_id;
  insert into public.pedidos (
    status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento, so_fixos, retirada, pronto
  ) values (
    case when chamar then 'buscando' else 'recebido' end::public.status_pedido,
    loja.id, loja.nome, loja.telefone, loja.endereco || ', ' || loja.cidade || ' - ' || loja.uf, loja.cidade_chave,
    case when p_retirada then 'Retirada' else trim(p_cliente_bairro) end,
    case when p_retirada then 0 else p_taxa_centavos end, p_pagamento, p_so_fixos and not p_retirada, p_retirada, chamar
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao
  ) values (
    pedido.id, trim(p_cliente_nome), p_cliente_telefone,
    case when not p_retirada then
      trim(p_cliente_endereco) || ', ' || trim(p_cliente_bairro) || ', ' || loja.cidade || ' - ' || loja.uf end,
    case when not p_retirada then nullif(trim(p_cliente_complemento), '') end, trim(p_itens), p_valor_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end,
    nullif(trim(p_observacao), '')
  );

  perform privado.registrar(pedido.id, 'recebido');
  if chamar then
    perform privado.registrar(pedido.id, 'buscando');
    perform privado.avisar_entregadores(pedido);
  end if;
  return pedido.id;
end $$;
