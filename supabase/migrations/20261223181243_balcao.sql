-- Balcão: quem atende lança o pedido presencial tocando nos produtos, e ele cai na cozinha na hora.
-- Não paga comissão nem conta no cartão fidelidade: os dois valem só para origem 'catalogo'.

alter table public.pedidos drop constraint pedidos_origem_check;
alter table public.pedidos add constraint pedidos_origem_check check (origem in ('manual', 'catalogo', 'balcao'));
-- Só no balcão, onde "pagamento" diz como a pessoa pagou. null: vai pagar quando pegar o pedido.
alter table public.pedidos add column pago_em timestamptz;

-- A conta dos itens, igual para o catálogo e para o balcão. O preço sai sempre do cadastro.
-- Tamanho ou adicional que não existe deixa o preço nulo e derruba a linha: quem chama compara a quantidade de linhas.
create function privado.montar_itens(p_loja uuid, p_itens jsonb, out linhas jsonb, out subtotal bigint, out resumo text)
language plpgsql stable security definer set search_path = '' as $$
begin
  select jsonb_agg(to_jsonb(l)) into linhas from (
    select x.id as produto_id, x.nome, i.quantidade, nullif(trim(i.observacao), '') as observacao,
      nullif(concat_ws(', ', i.tamanho, nullif(array_to_string(i.adicionais, ', '), '')), '') as opcoes,
      case
        when jsonb_array_length(x.tamanhos) = 0 and i.tamanho is null then x.preco_centavos
        else (select (t ->> 'preco_centavos')::int from jsonb_array_elements(x.tamanhos) t where t ->> 'nome' = i.tamanho)
      end + extra.preco as preco
    from jsonb_to_recordset(p_itens)
      as i (produto_id uuid, quantidade integer, observacao text, tamanho text, adicionais text[])
    join public.produtos x on x.id = i.produto_id and x.loja_id = p_loja and x.disponivel
    cross join lateral (
      select case when count(*) = coalesce(cardinality(i.adicionais), 0)
        then coalesce(sum((a ->> 'preco_centavos')::int), 0)::int end as preco
      from jsonb_array_elements(x.adicionais) a where a ->> 'nome' = any (i.adicionais)
    ) extra
    where i.quantidade between 1 and 50
  ) l where l.preco is not null;

  select sum((l ->> 'preco')::bigint * (l ->> 'quantidade')::int),
    string_agg((l ->> 'quantidade') || 'x ' || (l ->> 'nome')
      || coalesce(' - ' || (l ->> 'opcoes'), '') || coalesce(' (' || (l ->> 'observacao') || ')', ''), E'\n')
  into subtotal, resumo
  from jsonb_array_elements(linhas) l;
end $$;

-- Mesmas regras de antes, agora com a conta acima.
create or replace function public.pedir(
  p_token uuid,
  p_slug text,
  p_itens jsonb,
  p_total_centavos integer,
  p_nome text,
  p_telefone text,
  p_endereco text,
  p_bairro text,
  p_pagamento public.forma_pagamento,
  p_complemento text default null,
  p_troco_centavos integer default null,
  p_observacao text default null,
  p_retirada boolean default false,
  p_cupom text default null,
  p_agendado timestamp default null -- no fuso da loja
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja public.lojas;
  dono public.perfis;
  pedido public.pedidos;
  linhas jsonb;
  subtotal bigint;
  taxa integer := 0;
  cupom public.cupons;
  desconto integer := 0;
  resumo text;
begin
  -- Trava por token: dois envios iguais ao mesmo tempo viram um só.
  perform pg_advisory_xact_lock(hashtextextended(p_token::text, 0));
  if exists (select 1 from public.pedido_links where token = p_token) then
    return;
  end if;

  select * into loja from public.lojas where slug = p_slug;
  if loja.id is null then
    raise exception 'Loja não encontrada.';
  end if;
  select * into dono from public.perfis where id = loja.id;
  if p_agendado is not null then
    if p_agendado not in (select privado.vagas(loja, dono)) then
      raise exception 'Esse horário não está mais disponível. Escolha outro.';
    end if;
  elsif not privado.aberta_agora(loja, dono) then
    raise exception 'A loja está fechada agora.';
  end if;

  if p_pagamento = 'pago' or (p_pagamento = 'pix' and loja.chave_pix is null) then
    raise exception 'Escolha outra forma de pagamento.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 50 then
    raise exception 'Sua sacola está vazia ou tem itens demais.';
  end if;

  if p_retirada then
    if not loja.retirada then
      raise exception 'Esta loja não está com retirada no balcão agora.';
    end if;
  else
    taxa := loja.taxa_centavos;
    if jsonb_array_length(loja.bairros) > 0 then
      select (b ->> 'preco_centavos')::int into taxa
      from jsonb_array_elements(loja.bairros) b where b ->> 'nome' = trim(p_bairro);
      if taxa is null then
        raise exception 'Esta loja não entrega nesse bairro.';
      end if;
    end if;
  end if;

  -- Freio simples contra pedidos falsos em série.
  if (
    select count(*) from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.empresa_id = loja.id and p.status = 'recebido' and p.confirmado_em is null and c.telefone = p_telefone
  ) >= 3 then
    raise exception 'Você já tem pedidos esperando a confirmação desta loja.';
  end if;

  select * into linhas, subtotal, resumo from privado.montar_itens(loja.id, p_itens);

  if nullif(trim(p_cupom), '') is not null then
    -- A trava deixa um pedido por vez usar o cupom, para o limite valer.
    perform 1 from public.cupons where loja_id = loja.id and codigo = upper(trim(p_cupom)) for update;
    cupom := privado.cupom_valido(loja.id, p_cupom);
    if cupom.id is null then
      raise exception 'Este cupom não vale mais. Tire o cupom para continuar.';
    end if;
    if cupom.um_por_cliente and exists (
      select 1 from public.pedidos_cliente c join public.pedidos p on p.id = c.pedido_id
      where c.cupom_id = cupom.id and c.telefone = p_telefone and p.status not in ('cancelado', 'nao_entregue')
    ) then
      raise exception 'Você já usou este cupom. Tire o cupom para continuar.';
    end if;
    if subtotal < cupom.minimo_centavos then
      raise exception 'O pedido não chegou ao valor mínimo do cupom.';
    end if;
    desconto := case cupom.tipo when 'porcento' then subtotal * cupom.valor / 100 else cupom.valor end;
  end if;

  if jsonb_array_length(linhas) is distinct from jsonb_array_length(p_itens)
    or subtotal - desconto + taxa <> p_total_centavos then
    raise exception 'O cardápio mudou. Confira sua sacola e envie de novo.';
  end if;
  if subtotal < loja.minimo_centavos then
    raise exception 'O pedido não chegou ao valor mínimo da loja.';
  end if;

  insert into public.pedidos (
    origem, status, confirmado_em, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento, retirada, agendado_para
  ) values (
    'catalogo', 'recebido', null, dono.id, dono.nome, dono.telefone,
    dono.endereco || ', ' || dono.cidade || ' - ' || dono.uf, dono.cidade_chave,
    case when p_retirada then 'Retirada' else trim(p_bairro) end, taxa, p_pagamento, p_retirada,
    p_agendado at time zone privado.fuso(dono.uf)
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao,
    cupom_id, cupom, desconto_centavos
  ) values (
    pedido.id, trim(p_nome), p_telefone,
    case when not p_retirada then trim(p_endereco) || ', ' || trim(p_bairro) || ', ' || dono.cidade || ' - ' || dono.uf end,
    case when not p_retirada then nullif(trim(p_complemento), '') end, resumo, p_total_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end, nullif(trim(p_observacao), ''),
    cupom.id, cupom.codigo, desconto
  );

  insert into public.pedido_itens (pedido_id, produto_id, nome, opcoes, preco_centavos, quantidade, observacao)
  select pedido.id, (l ->> 'produto_id')::uuid, l ->> 'nome', l ->> 'opcoes', (l ->> 'preco')::int,
    (l ->> 'quantidade')::int, l ->> 'observacao'
  from jsonb_array_elements(linhas) l;

  insert into public.pedido_links (token, pedido_id) values (p_token, pedido.id);
  perform privado.registrar(pedido.id, 'recebido');
  perform privado.avisar(dono.id, pedido, 'novo_pedido',
    case when p_agendado is null then 'Novo pedido' else 'Pedido marcado' end || ': R$ ' || replace(to_char(p_total_centavos / 100.0, 'FM999990.00'), '.', ','),
    'Pedido nº ' || pedido.numero || ': ' || trim(p_nome) || ', '
      || case when p_retirada then 'vai buscar no balcão' else trim(p_bairro) end
      || coalesce(', para ' || to_char(p_agendado, 'DD/MM "às" HH24:MI'), '') || '.');
end $$;

-- Quem lança o pedido não precisa ouvir o próprio aviso.
drop function privado.avisar_equipe(uuid, text, text, text, uuid, text);
create function privado.avisar_equipe(
  p_empresa uuid, p_tipo text, p_titulo text, p_corpo text, p_pedido uuid default null, p_minimo text default 'atendente',
  p_exceto uuid default null
) returns void
language sql security definer set search_path = '' as $$
  insert into public.avisos (usuario_id, empresa_id, pedido_id, tipo, titulo, corpo)
  select e.usuario_id, p_empresa, p_pedido, p_tipo, p_titulo,
    case when (select count(*) from public.equipe o where o.usuario_id = e.usuario_id) > 1
      then p.nome || '. ' else '' end || p_corpo
  from public.equipe e join public.perfis p on p.id = e.empresa_id
  where e.empresa_id = p_empresa and (p_minimo <> 'dono' or e.papel = 'dono') and e.usuario_id is distinct from p_exceto
$$;

-- Vale também para quem pagou só na hora de pegar.
drop function public.entregar_no_balcao(uuid);
create function public.entregar_no_balcao(p_id uuid, p_pagamento public.forma_pagamento default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set status = 'entregue', atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and retirada
    and status = 'recebido' and confirmado_em is not null
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  if pedido.origem = 'balcao' and pedido.pago_em is null then
    if p_pagamento is null or p_pagamento = 'pago' then
      raise exception 'Escolha como a pessoa pagou.';
    end if;
    update public.pedidos set pagamento = p_pagamento, pago_em = now(),
      pix_confirmado_em = case when p_pagamento = 'pix' then now() end
    where id = p_id;
  elsif pedido.pagamento = 'pix' and pedido.pix_confirmado_em is null then
    raise exception 'Confirme que o Pix caiu antes de entregar.';
  end if;
  perform privado.registrar(pedido.id, 'entregue');
end $$;

-- p_id vem do aparelho: enviar de novo depois de uma queda de internet não cria outro pedido.
-- p_pagamento null: paga quando pegar.
create function public.vender_no_balcao(
  p_id uuid,
  p_empresa_id uuid,
  p_itens jsonb,
  p_total_centavos integer,
  p_pagamento public.forma_pagamento default null,
  p_nome text default null,
  p_entregue boolean default false
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  dono public.perfis;
  pedido public.pedidos;
  linhas jsonb;
  subtotal bigint;
  resumo text;
  quem text := nullif(trim(p_nome), '');
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into pedido from public.pedidos where id = p_id and empresa_id = p_empresa_id;
  if pedido.id is not null then
    return pedido.numero;
  end if;

  if p_pagamento = 'pago' then
    raise exception 'Escolha como a pessoa pagou.';
  end if;
  if quem ~ '^[0-9]{1,3}$' then
    quem := 'Mesa ' || quem;
  end if;
  if length(quem) < 2 then
    raise exception 'Escreva o nome com pelo menos 2 letras.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 50 then
    raise exception 'O pedido está vazio ou tem itens demais.';
  end if;
  select * into linhas, subtotal, resumo from privado.montar_itens(p_empresa_id, p_itens);
  if jsonb_array_length(linhas) is distinct from jsonb_array_length(p_itens) or subtotal <> p_total_centavos then
    raise exception 'O cardápio mudou. Confira os itens e envie de novo.';
  end if;

  select * into dono from public.perfis where id = p_empresa_id;
  insert into public.pedidos (
    id, origem, status, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, retirada, pagamento, pago_em, pix_confirmado_em
  ) values (
    p_id, 'balcao', 'recebido', dono.id, dono.nome, dono.telefone,
    dono.endereco || ', ' || dono.cidade || ' - ' || dono.uf, dono.cidade_chave,
    'Retirada', 0, true, coalesce(p_pagamento, 'dinheiro'),
    case when p_pagamento is not null then now() end, case when p_pagamento = 'pix' then now() end
  ) returning * into pedido;

  insert into public.pedidos_cliente (pedido_id, nome, itens, valor_centavos)
  values (pedido.id, coalesce(quem, 'Balcão'), resumo, p_total_centavos);
  insert into public.pedido_itens (pedido_id, produto_id, nome, opcoes, preco_centavos, quantidade, observacao)
  select pedido.id, (l ->> 'produto_id')::uuid, l ->> 'nome', l ->> 'opcoes', (l ->> 'preco')::int,
    (l ->> 'quantidade')::int, l ->> 'observacao'
  from jsonb_array_elements(linhas) l;

  perform privado.registrar(pedido.id, 'recebido');
  if p_entregue then
    perform public.entregar_no_balcao(pedido.id);
  else
    perform privado.avisar_equipe(p_empresa_id, 'novo_pedido', 'Pedido do balcão',
      'Pedido nº ' || pedido.numero || coalesce(', ' || quem, '') || '. Já pode preparar.', pedido.id, p_exceto => auth.uid());
  end if;
  return pedido.numero;
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.vender_no_balcao, public.entregar_no_balcao from public, anon, authenticated;
grant execute on function public.vender_no_balcao, public.entregar_no_balcao to authenticated;
