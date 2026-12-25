-- Loja que entrega por conta própria não chama os entregadores do iziFood. Antes, era só o costume dela.
-- Os entregadores que ela mesma convidou continuam podendo ser chamados.
create function privado.exigir_uso_do_app(empresa uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.lojas where id = empresa and entrega_propria) then
    raise exception 'Sua loja não usa os entregadores do iziFood. Para mudar, abra Entrega, nos ajustes da loja.';
  end if;
end $$;

create or replace function public.chamar_entregador(p_id uuid, p_so_fixos boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'buscando', pronto = true, so_fixos = p_so_fixos, entrega_propria = false, atualizado_em = now(),
    confirmado_em = coalesce(confirmado_em, now())
  where id = p_id and empresa_id in (select public.minhas_empresas())
    and (status = 'recebido' or (status = 'buscando' and so_fixos and not p_so_fixos))
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.exigir_pago(pedido, 'chamar o entregador');
  if p_so_fixos then
    perform privado.exigir_fixos(pedido.empresa_id);
  else
    perform privado.exigir_uso_do_app(pedido.empresa_id);
  end if;
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar_entregadores(pedido);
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
  p_retirada boolean default false,
  p_cidade text default null, -- chave da cidade; null é a da loja
  p_lista jsonb default null, -- produtos do catálogo, no lugar do texto em p_itens
  p_entrega_propria boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  loja public.perfis;
  catalogo public.lojas;
  destino privado.destino_entrega;
  pedido public.pedidos;
  chamar boolean := p_chamar_agora and not p_retirada and not p_entrega_propria;
  linhas jsonb;
  subtotal bigint;
  resumo text := trim(p_itens);
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  if p_so_fixos and not p_retirada then
    perform privado.exigir_fixos(p_empresa_id);
  elsif chamar then
    perform privado.exigir_uso_do_app(p_empresa_id);
  end if;
  select * into loja from public.perfis where id = p_empresa_id;
  select * into catalogo from public.lojas where id = p_empresa_id;
  if p_lista is not null then
    if jsonb_typeof(p_lista) <> 'array' or jsonb_array_length(p_lista) not between 1 and 50 then
      raise exception 'O pedido está vazio ou tem itens demais.';
    end if;
    select * into linhas, subtotal, resumo from privado.montar_itens(p_empresa_id, p_lista);
    if jsonb_array_length(linhas) is distinct from jsonb_array_length(p_lista) then
      raise exception 'O cardápio mudou. Confira os itens e envie de novo.';
    end if;
  end if;
  -- Aqui a loja digita a taxa, então só importa a cidade.
  select * into destino from privado.destino(catalogo, loja, case when not p_retirada then p_cidade end, p_cliente_bairro);
  insert into public.pedidos (
    status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento, so_fixos, retirada, pronto, entrega_propria
  ) values (
    case when chamar then 'buscando' else 'recebido' end::public.status_pedido,
    loja.id, loja.nome, loja.telefone, loja.endereco || ', ' || loja.cidade || ' - ' || loja.uf, loja.cidade_chave,
    case when p_retirada then 'Retirada' else destino.resumo end,
    case when p_retirada then 0 else p_taxa_centavos end, p_pagamento, p_so_fixos and not p_retirada, p_retirada, chamar, p_entrega_propria and not p_retirada
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao
  ) values (
    pedido.id, trim(p_cliente_nome), p_cliente_telefone,
    case when not p_retirada then
      trim(p_cliente_endereco) || ', ' || trim(p_cliente_bairro) || ', ' || destino.cidade || ' - ' || destino.uf end,
    case when not p_retirada then nullif(trim(p_cliente_complemento), '') end, resumo, p_valor_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end,
    nullif(trim(p_observacao), '')
  );

  insert into public.pedido_itens (pedido_id, produto_id, nome, opcoes, preco_centavos, quantidade, observacao)
  select pedido.id, (l ->> 'produto_id')::uuid, l ->> 'nome', l ->> 'opcoes', (l ->> 'preco')::int,
    (l ->> 'quantidade')::int, l ->> 'observacao'
  from jsonb_array_elements(linhas) l;

  perform privado.registrar(pedido.id, 'recebido');
  if chamar then
    perform privado.registrar(pedido.id, 'buscando');
    perform privado.avisar_entregadores(pedido);
  end if;
  return pedido.id;
end $$;

revoke execute on function privado.exigir_uso_do_app from public, anon, authenticated;
