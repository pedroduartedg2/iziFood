-- A loja pode levar o pedido por conta própria, sem entregador do app.
alter table public.lojas add column entrega_propria boolean not null default false;
grant insert (entrega_propria), update (entrega_propria) on public.lojas to authenticated;
alter table public.pedidos add column entrega_propria boolean not null default false;
-- A caminho sem entregador, só quando é a loja que leva.
alter table public.pedidos drop constraint pedidos_com_entregador;
alter table public.pedidos add constraint pedidos_com_entregador
  check (status not in ('aceito', 'na_loja', 'coletado') or entregador_id is not null or (entrega_propria and status = 'coletado'));
alter table public.pedidos add constraint pedidos_entrega_propria check (not entrega_propria or (entregador_id is null and not retirada));

-- Serve também para quem já chamou entregador e cansou de esperar.
create function public.sair_para_entrega(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'coletado', entrega_propria = true, so_fixos = false, pronto = true, atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and not retirada
    and confirmado_em is not null and status in ('recebido', 'buscando')
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  if pedido.pagamento = 'pix' and pedido.pix_confirmado_em is null then
    raise exception 'Confirme que o Pix caiu antes de sair para a entrega.';
  end if;
  perform privado.registrar(pedido.id, 'coletado');
end $$;

create function public.encerrar_entrega(p_id uuid, p_entregue boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  final public.status_pedido := case when p_entregue then 'entregue' else 'nao_entregue' end;
begin
  update public.pedidos set status = final, atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and entrega_propria and status = 'coletado';
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, final::text);
end $$;

create or replace function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', 'Pedido cancelado', 'corpo', case
        when agora.pix_automatico then 'O Pix volta sozinho para a sua conta.'
        when agora.pix_informado_em is not null or agora.pix_confirmado_em is not null
          then 'Fale com ' || agora.loja_nome || ' para receber o Pix de volta.'
        when agora.confirmado_em is not null then agora.loja_nome || ' cancelou o pedido. Se tiver dúvida, fale com a loja.'
        else agora.loja_nome || ' não pôde aceitar. Nada será cobrado.' end)
    when agora.status <> antes.status and agora.status = 'entregue' then
      jsonb_build_object('fim', true, 'titulo', case when agora.retirada then 'Pedido retirado' else 'Pedido entregue' end, 'corpo', 'Bom apetite!')
    when agora.status <> antes.status and agora.status = 'nao_entregue' then
      jsonb_build_object('fim', true, 'titulo', 'Não conseguimos entregar', 'corpo', 'Fale com ' || agora.loja_nome || ' para resolver.')
    when agora.status <> antes.status and agora.status = 'coletado' then
      jsonb_build_object('fim', false, 'titulo', 'Saiu para entrega',
        'corpo', coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você.')
    when agora.retirada and agora.pronto and not antes.pronto then
      jsonb_build_object('fim', false, 'titulo', 'Pedido pronto', 'corpo', 'Pode buscar em ' || agora.loja_nome || '.')
    when antes.confirmado_em is null and agora.confirmado_em is not null then case
      when agora.pagamento = 'pix' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta o Pix',
          'corpo', 'Toque para pagar e ' || agora.loja_nome || ' começar a preparar.')
      else jsonb_build_object('fim', false, 'titulo', 'Pedido aceito', 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando.' else ' prepara para o horário marcado.' end) end
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', 'Pix recebido', 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando seu pedido.' else ' prepara para o horário marcado.' end)
  end
$$;

create or replace function public.acompanhar(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', p.numero, 'status', p.status, 'confirmado', p.confirmado_em is not null, 'pronto', p.pronto,
    'criado_em', p.criado_em, 'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone, 'loja_slug', l.slug, 'cor', l.cor,
    'entregador_nome', split_part(p.entregador_nome, ' ', 1), 'entregador_veiculo', p.entregador_veiculo,
    -- A foto só aparece enquanto a pessoa está com o pedido.
    'entregador_foto', case when p.status in ('aceito', 'na_loja', 'coletado')
      then (select foto from public.contas where id = p.entregador_id) end,
    'entregador_nota', case when p.status in ('aceito', 'na_loja', 'coletado')
      then p.entregador_nota end,
    -- Até sair, vale o costume da loja. Se ela chamar entregador, vira entrega comum.
    'entrega_propria', p.entrega_propria or (p.status = 'recebido' and not p.retirada and coalesce(l.entrega_propria, false)),
    'retirada', p.retirada, 'loja_endereco', case when p.retirada then p.loja_endereco end,
    'cupom', c.cupom, 'desconto_centavos', c.desconto_centavos, 'nota', c.nota, 'nota_entrega', c.nota_entrega, 'comentario', c.comentario,
    'agendado_para', to_char(p.agendado_para at time zone privado.fuso(d.uf), 'YYYY-MM-DD"T"HH24:MI'),
    'para_depois', p.agendado_para is not null and p.lembrado_em is null,
    'fidelidade', case when c.selo is not null then jsonb_build_object(
      'selo', c.selo, 'pedidos', l.fidelidade_pedidos, 'porcento', l.fidelidade_porcento,
      'premio', (select jsonb_build_object('codigo', b.codigo, 'porcento', b.valor, 'valido_ate', b.valido_ate)
        from public.cupons b where b.pedido_id = p.id and (privado.cupom_valido(b.loja_id, b.codigo)).id is not null)
    ) end,
    'taxa_centavos', p.taxa_centavos, 'total_centavos', c.valor_centavos,
    'pagamento', p.pagamento, 'troco_centavos', c.troco_centavos,
    'pix_informado', p.pix_informado_em is not null, 'pix_confirmado', p.pix_confirmado_em is not null,
    -- A chave só aparece quando é hora de pagar: loja aceitou e ainda não recebeu.
    'pix', case when p.pagamento = 'pix' and p.status = 'recebido' and p.confirmado_em is not null
        and p.pix_confirmado_em is null and l.chave_pix is not null
      then jsonb_build_object('chave', l.chave_pix, 'nome', d.nome, 'cidade', d.cidade,
        'automatico', exists (select 1 from privado.contas_mp m where m.loja_id = l.id)) end,
    'pix_automatico', p.pix_automatico,
    'itens', (
      select jsonb_agg(jsonb_build_object(
        'nome', i.nome, 'opcoes', i.opcoes, 'quantidade', i.quantidade, 'preco_centavos', i.preco_centavos,
        'observacao', i.observacao
      ) order by i.id) from public.pedido_itens i where i.pedido_id = p.id
    )
  )
  from public.pedido_links k
  join public.pedidos p on p.id = k.pedido_id
  join public.pedidos_cliente c on c.pedido_id = p.id
  join public.perfis d on d.id = p.empresa_id
  left join public.lojas l on l.id = p.empresa_id
  where k.token = p_token
$$;

-- Chamar entregador desfaz a escolha de levar.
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
  if pedido.pagamento = 'pix' and pedido.pix_confirmado_em is null then
    raise exception 'Confirme que o Pix caiu antes de chamar o entregador.';
  end if;
  if p_so_fixos then
    perform privado.exigir_fixos(pedido.empresa_id);
  end if;
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar_entregadores(pedido);
end $$;

-- O pedido digitado pela loja passa a aceitar os produtos do catálogo.
drop function public.criar_pedido(uuid, text, text, text, text, text, integer, integer, public.forma_pagamento, text, integer, text, boolean, boolean, boolean, text);
create function public.criar_pedido(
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

revoke execute on function public.sair_para_entrega, public.encerrar_entrega, public.criar_pedido from public, anon;
grant execute on function public.sair_para_entrega, public.encerrar_entrega, public.criar_pedido to authenticated;
