-- Quem escolhe Pix automático ou cartão no app paga ao fechar o pedido, e só então ele chega na loja.
-- Pix: cai na hora, e volta sozinho se a loja não aceitar. Cartão: o valor fica reservado, e só é cobrado quando ela aceita.
-- Pix conferido à mão, dinheiro e maquininha continuam como eram. O app antigo, aberto num celular, também.

alter table public.pedidos
  add column a_pagar boolean not null default false,   -- esperando o pagamento: a loja ainda não vê
  add column reservado boolean not null default false; -- o cartão passou, e a cobrança sai no aceite
alter table public.pedidos
  add constraint pedidos_a_pagar check (not a_pagar or origem = 'catalogo' and status in ('recebido', 'cancelado') and confirmado_em is null and not pronto),
  add constraint pedidos_reservado check (not reservado or pagamento = 'credito' and pix_confirmado_em is not null);

-- Vale também para os itens, os dados do cliente e as fotos, que perguntam pelo pedido.
create policy "ninguém vê antes de pago" on public.pedidos as restrictive for select to authenticated using (not a_pagar);

alter table privado.cobrancas_pix drop constraint cobrancas_pix_situacao_check;
alter table privado.cobrancas_pix add constraint cobrancas_pix_situacao_check
  check (situacao in ('criando', 'esperando', 'reservada', 'paga', 'vencida', 'cancelada', 'recusada', 'devolvida', 'nao_devolvida'));
drop index privado.cobrancas_pix_pendentes;
create index cobrancas_pix_pendentes on privado.cobrancas_pix (conferida_em) where situacao in ('criando', 'esperando', 'reservada', 'paga');

-- ------------------------------------------------------------- regras

create or replace function privado.falta_pagar_pix(p public.pedidos) returns boolean
language sql immutable set search_path = '' as $$
  select p.status = 'recebido' and (p.confirmado_em is not null or p.a_pagar) and case
    when p.origem = 'balcao' then p.pago_em is null
    else p.pagamento in ('pix', 'credito') and p.pix_confirmado_em is null end
$$;

-- A reserva só sobra se o pedido for cancelado.
create or replace function privado.cobranca_sobrou(c privado.cobrancas_pix, p public.pedidos) returns boolean
language sql immutable set search_path = '' as $$
  select case when c.situacao = 'reservada' then p.status = 'cancelado'
    else not privado.falta_pagar_pix(p) or p.origem <> 'balcao' and c.credito <> (p.pagamento = 'credito')
      or p.tirados is not null and c.centavos <> p.total_centavos end
$$;

create function privado.falta_capturar(c privado.cobrancas_pix, p public.pedidos) returns boolean
language sql immutable set search_path = '' as $$
  select c.situacao = 'reservada' and p.status <> 'cancelado' and p.confirmado_em is not null
$$;

-- O Mercado Pago segura a reserva por 5 dias. Um pedido marcado para depois disso precisa de resposta antes.
create or replace function privado.responde_ate(p public.pedidos) returns timestamptz
language sql immutable set search_path = '' as $$
  select least(greatest(p.criado_em + interval '15 minutes', p.agendado_para - interval '15 minutes'),
    case when p.reservado then p.criado_em + interval '4 days' end)
$$;

create or replace function privado.paga_ate(p public.pedidos) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select case when p.a_pagar then p.criado_em + interval '20 minutes'
    else greatest(p.confirmado_em + interval '30 minutes', p.agendado_para - interval '15 minutes') end
  where p.origem = 'catalogo' and privado.falta_pagar_pix(p) and p.pix_informado_em is null
    and (p.a_pagar or exists (select 1 from privado.contas_mp m where m.loja_id = p.empresa_id))
    -- Cartão em análise ou pagamento caindo agora: espera o Mercado Pago responder.
    and not exists (select 1 from privado.cobrancas_pix c where c.pedido_id = p.id and (c.situacao = 'paga' or c.credito and c.situacao in ('criando', 'esperando')))
$$;

drop function privado.tem_cobranca_aberta(uuid);
create function privado.tem_cobranca_aberta(p_loja uuid, p_fora_de text default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.cobrancas_pix
    where loja_id = p_loja and pedido_id is not null and situacao in ('criando', 'esperando', 'reservada')
      and mp_usuario is distinct from p_fora_de)
$$;

create or replace function public.mp_guardar_conta(p_loja uuid, p_mp_usuario text, p_acesso jsonb, p_vence_em timestamptz, p_chave_publica text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  conta privado.contas_mp;
begin
  perform 1 from public.lojas where id = p_loja for update;
  select * into conta from privado.contas_mp where loja_id = p_loja;
  if conta.mp_usuario = p_mp_usuario then
    perform vault.update_secret(conta.segredo_id, p_acesso::text);
    update privado.contas_mp set vence_em = p_vence_em, chave_publica = coalesce(p_chave_publica, chave_publica) where loja_id = p_loja;
    return true;
  end if;
  -- Trocar de conta com cobrança aberta perderia o pagamento de alguém. Ligar de novo a mesma, que tinha caído, não.
  if privado.tem_cobranca_aberta(p_loja, p_mp_usuario) then
    return false;
  end if;
  delete from privado.contas_mp where loja_id = p_loja;
  insert into privado.contas_mp (loja_id, mp_usuario, segredo_id, vence_em, chave_publica)
  values (p_loja, p_mp_usuario, vault.create_secret(p_acesso::text, 'mp_' || p_loja), p_vence_em, p_chave_publica);
  return true;
end $$;


-- ------------------------------------------------------------- o pedido chega na loja

create function privado.avisar_pedido_novo(p public.pedidos) returns void
language sql security definer set search_path = '' as $$
  select privado.avisar(p.empresa_id, p, 'novo_pedido',
    case when p.agendado_para is null then 'Novo pedido' else 'Pedido marcado' end || ': ' || privado.reais(c.valor_centavos),
    'Pedido nº ' || p.numero || ': ' || c.nome || ', '
      || case when p.retirada then 'vai buscar no balcão' else p.destino_bairro end
      || coalesce(', para ' || to_char(p.agendado_para at time zone privado.fuso(d.uf), 'DD/MM "às" HH24:MI'), '') || '.'
      || case when p.pix_confirmado_em is null then '' when p.reservado then ' O cartão já foi aprovado.' else ' Já está pago.' end)
  from public.pedidos_cliente c, public.perfis d where c.pedido_id = p.id and d.id = p.empresa_id
$$;

-- Daqui em diante é um pedido novo como outro qualquer: o prazo da loja conta a partir de agora.
create function privado.mandar_para_loja(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos set a_pagar = false, criado_em = now(), cobrado_em = null, atualizado_em = now()
  where id = p_id and a_pagar and status = 'recebido' returning * into pedido;
  if pedido.id is not null then
    perform privado.avisar_pedido_novo(pedido);
  end if;
end $$;

-- p_paga_antes: o app sabe cobrar ao fechar.
drop function public.pedir(uuid, text, jsonb, integer, text, text, text, text, public.forma_pagamento, text, integer, text, boolean, text, timestamp, text);

create function public.pedir(p_token uuid, p_slug text, p_itens jsonb, p_total_centavos integer, p_nome text, p_telefone text, p_endereco text, p_bairro text, p_pagamento public.forma_pagamento, p_complemento text default null, p_troco_centavos integer default null, p_observacao text default null, p_retirada boolean default false, p_cupom text default null, p_agendado timestamp default null, p_cidade text default null, p_paga_antes boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja public.lojas;
  dono public.perfis;
  pedido public.pedidos;
  linhas jsonb;
  subtotal bigint;
  destino privado.destino_entrega;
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

  if p_pagamento = 'pago' or (p_pagamento = 'pix' and loja.chave_pix is null)
    or (p_pagamento = 'credito' and not privado.aceita_credito(loja.id)) then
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
    select * into destino from privado.destino(loja, dono, p_cidade, p_bairro);
    taxa := destino.taxa;
    if taxa is null then
      raise exception 'Esta loja não entrega nesse bairro.';
    end if;
  end if;

  -- Freio simples contra pedidos falsos em série.
  if (
    select count(*) from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.empresa_id = loja.id and p.status = 'recebido' and p.confirmado_em is null and not p.a_pagar and c.telefone = p_telefone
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
    destino_bairro, taxa_centavos, pagamento, retirada, agendado_para, a_pagar
  ) values (
    'catalogo', 'recebido', null, dono.id, dono.nome, dono.telefone,
    dono.endereco || ', ' || dono.cidade || ' - ' || dono.uf, dono.cidade_chave,
    case when p_retirada then 'Retirada' else destino.resumo end, taxa, p_pagamento, p_retirada,
    p_agendado at time zone privado.fuso(dono.uf),
    p_paga_antes and p_pagamento in ('pix', 'credito') and p_total_centavos > 0
      and exists (select 1 from privado.contas_mp m where m.loja_id = loja.id)
  ) returning * into pedido;

  insert into public.pedidos_cliente (
    pedido_id, nome, telefone, endereco, complemento, itens, valor_centavos, troco_centavos, observacao,
    cupom_id, cupom, desconto_centavos
  ) values (
    pedido.id, trim(p_nome), p_telefone,
    case when not p_retirada then
      trim(p_endereco) || ', ' || trim(p_bairro) || ', ' || destino.cidade || ' - ' || destino.uf end,
    case when not p_retirada then nullif(trim(p_complemento), '') end, resumo, p_total_centavos,
    case when p_pagamento = 'dinheiro' then p_troco_centavos end, nullif(trim(p_observacao), ''),
    cupom.id, cupom.codigo, desconto
  );

  insert into public.pedido_itens (pedido_id, produto_id, nome, opcoes, preco_centavos, quantidade, observacao)
  select pedido.id, (l ->> 'produto_id')::uuid, l ->> 'nome', l ->> 'opcoes', (l ->> 'preco')::int,
    (l ->> 'quantidade')::int, l ->> 'observacao'
  from jsonb_array_elements(linhas) l;

  insert into public.pedido_links (token, pedido_id, cliente_id, sacola) values (p_token, pedido.id, auth.uid(), p_itens);
  perform privado.registrar(pedido.id, 'recebido');
  if not pedido.a_pagar then
    perform privado.avisar_pedido_novo(pedido);
  end if;
end $$;

create or replace function public.trocar_pagamento(p_token uuid, p_pagamento public.forma_pagamento) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  select * into pedido from public.pedidos p
  where p.id = (select k.pedido_id from public.pedido_links k where k.token = p_token) for update;
  if pedido.id is null or pedido.pagamento <> 'credito' or not privado.falta_pagar_pix(pedido) then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  if p_pagamento not in ('pix', 'cartao')
    or p_pagamento = 'pix' and not exists (select 1 from public.lojas where id = pedido.empresa_id and chave_pix is not null) then
    raise exception 'Escolha outra forma de pagamento.';
  end if;
  if exists (select 1 from privado.cobrancas_pix c where c.pedido_id = pedido.id and c.situacao in ('criando', 'esperando') and c.codigo is null) then
    raise exception 'Seu cartão ainda está em análise. Espere a resposta, para não pagar duas vezes.';
  end if;
  update public.pedidos set pagamento = p_pagamento, atualizado_em = now() where id = pedido.id;
  if pedido.a_pagar then
    if p_pagamento = 'cartao' then
      perform privado.mandar_para_loja(pedido.id);
    end if;
  elsif p_pagamento = 'cartao' then
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ': vai pagar na ' ||
      case when pedido.retirada then 'loja' else 'entrega' end,
      'O cartão será na maquininha.' || case when pedido.agendado_para is not null and pedido.lembrado_em is null
        then '' else ' Já pode preparar.' end, pedido.id);
  end if;
end $$;

create or replace function public.cancelar_meu_pedido(p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  -- Se a loja tirou um item, a pessoa pode desistir mesmo depois do aceite, enquanto o pedido não fica pronto.
  update public.pedidos p set status = 'cancelado', atualizado_em = now(), motivo = case when p.mudanca_aceita is false then 'mudanca' end
  from public.pedido_links k
  where k.token = p_token and p.id = k.pedido_id and p.status = 'recebido'
    and (p.confirmado_em is null or p.mudanca_aceita is false and not p.pronto)
  returning p.* into pedido;
  if pedido.id is null then
    raise exception 'A loja já confirmou o pedido. Fale com ela para cancelar.';
  end if;
  perform privado.registrar(pedido.id, 'cancelado');
  if pedido.a_pagar then
    return; -- a loja nem chegou a ver
  end if;
  perform privado.avisar(pedido.empresa_id, pedido, 'cancelado', 'Cliente cancelou o pedido',
    'Pedido nº ' || pedido.numero || case when pedido.motivo = 'mudanca' then ': não quis sem ' || pedido.tirados || '. Pare o preparo.' else ': não precisa preparar.' end);
end $$;


-- ------------------------------------------------------------- pagamento

create or replace function public.pedir_cobranca(p_token uuid default null, p_pedido uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
  conta privado.contas_mp;
  aberta privado.cobrancas_pix;
  criar boolean := false;
  conferir boolean := false;
begin
  select * into pedido from public.pedidos p
  where p.id = case when p_token is not null
      then (select k.pedido_id from public.pedido_links k where k.token = p_token) else p_pedido end
    and (p_token is not null or (p.origem = 'balcao' and p.empresa_id in (select public.minhas_empresas())))
  for update;
  if pedido.id is null then
    raise exception 'Pedido não encontrado.';
  end if;
  if not privado.falta_pagar_pix(pedido) or pedido.pagamento = 'credito' and pedido.origem <> 'balcao' then
    return jsonb_build_object('situacao',
      case when pedido.pix_confirmado_em is not null then 'paga' else 'fechada' end);
  end if;

  select * into aberta from privado.cobrancas_pix c where c.pedido_id = pedido.id and c.situacao in ('criando', 'esperando');
  if aberta.credito or pedido.tirados is not null and aberta.centavos <> pedido.total_centavos then
    -- A pessoa desistiu do cartão no meio, ou a loja tirou um item e o valor mudou: o antigo fecha antes de nascer o novo.
    return jsonb_build_object('id', aberta.id, 'situacao', 'criando', 'criar', false, 'conferir', true);
  end if;
  if aberta.id is null then
    select * into conta from privado.contas_mp where loja_id = pedido.empresa_id;
    -- Muitas tentativas: algo está errado, e o Pix conferido à mão continua valendo.
    if conta.loja_id is null
      or not exists (select 1 from public.pedidos_cliente c where c.pedido_id = pedido.id and c.valor_centavos > 0)
      or (select count(*) from privado.cobrancas_pix c where c.pedido_id = pedido.id) >= 10 then
      if pedido.a_pagar then
        -- Sem o Mercado Pago, vira o Pix de antes: a loja aceita, e a pessoa paga na chave dela.
        perform privado.mandar_para_loja(pedido.id);
        return jsonb_build_object('situacao', 'fechada');
      end if;
      return jsonb_build_object('situacao', 'manual');
    end if;
    insert into privado.cobrancas_pix (pedido_id, loja_id, mp_usuario, centavos)
    select pedido.id, pedido.empresa_id, conta.mp_usuario, c.valor_centavos
    from public.pedidos_cliente c where c.pedido_id = pedido.id
    returning * into aberta;
    criar := true;
  elsif aberta.situacao = 'criando' then
    criar := aberta.conferida_em < now() - interval '30 seconds';
    if criar then
      update privado.cobrancas_pix set conferida_em = now() where id = aberta.id;
    end if;
  elsif aberta.conferida_em < now() - interval '5 seconds' then
    conferir := true;
    update privado.cobrancas_pix set conferida_em = now() where id = aberta.id;
  end if;
  return jsonb_build_object('id', aberta.id, 'situacao', aberta.situacao, 'codigo', aberta.codigo,
    'vence_em', aberta.vence_em, 'criar', criar, 'conferir', conferir);
end $$;


-- O Mercado Pago não gerou o código. true: o pedido foi para a loja, com o Pix para depois do aceite.
create function public.mp_sem_codigo(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  select p.* into pedido from public.pedidos p
  where p.id = (select c.pedido_id from privado.cobrancas_pix c where c.id = p_id) for update;
  if pedido.a_pagar and pedido.pagamento = 'pix' and pedido.status = 'recebido' then
    perform privado.mandar_para_loja(pedido.id);
    return true;
  end if;
  return false;
end $$;

create or replace function public.mp_cobranca(p_id uuid default null, p_mp_id text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'mp_id', c.mp_id, 'situacao', c.situacao, 'centavos', c.centavos,
    'loja', c.loja_id, 'mp_usuario', c.mp_usuario, 'numero', p.numero, 'fatura', to_char(f.mes, 'MM/YYYY'),
    'vencida', c.vence_em < now(),
    'fechar', case when f.id is not null then f.paga_em is not null else privado.cobranca_sobrou(c, p) end,
    -- capturar: a loja aceitou, e a reserva vira cobrança. reservar: ela ainda não viu o pedido.
    'capturar', f.id is null and privado.falta_capturar(c, p), 'reservar', coalesce(p.a_pagar, false),
    'devolver', f.id is null and p.status = 'cancelado',
    -- Com a parte que está voltando agora: o aviso do Mercado Pago pode chegar antes de ela ser anotada.
    'devolvido', greatest(c.devolvido_centavos, c.centavos - c.devolvendo_ate), 'credito', c.credito, 'loja_nome', p.loja_nome, 'criada_em', c.criada_em,
    -- O e-mail da conta é como o Mercado Pago reconhece a mesma pessoa.
    'guardar', (select u.email from auth.users u where u.id = c.guardar_para),
    'guardado', (select jsonb_build_object('cliente', k.mp_cliente, 'bandeira', k.bandeira) from privado.cartoes k where k.id = c.cartao_id))
  from privado.cobrancas_pix c
  left join public.pedidos p on p.id = c.pedido_id
  left join public.faturas f on f.id = c.fatura_id
  where c.id = p_id or c.mp_id = p_mp_id
$$;

create or replace function public.mp_resultado(p_id uuid, p_situacao text, p_mp_id text default null, p_codigo text default null, p_vence_em timestamptz default null, p_motivo text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c privado.cobrancas_pix;
  pedido public.pedidos;
  fatura public.faturas;
  valor text;
  loja text;
begin
  -- Mesma ordem de travas de quem pede: primeiro o pedido ou a fatura, depois a cobrança.
  select f.* into fatura from public.faturas f
  where f.id = (select x.fatura_id from privado.cobrancas_pix x where x.id = p_id) for update;
  select p.* into pedido from public.pedidos p
  where p.id = (select x.pedido_id from privado.cobrancas_pix x where x.id = p_id) for update;
  select * into c from privado.cobrancas_pix where id = p_id for update;
  if p_situacao = 'reservada' and privado.cobranca_sobrou(c, pedido) then
    -- Ninguém espera mais por ela. A função pix libera em seguida.
    p_situacao := case when c.situacao = 'criando' then 'esperando' else c.situacao end;
  end if;
  if c.id is null or c.situacao = p_situacao and p_situacao <> 'esperando' or c.situacao = 'devolvida'
    or c.situacao in ('paga', 'nao_devolvida') and p_situacao not in ('devolvida', 'nao_devolvida')
    or c.situacao in ('vencida', 'cancelada', 'recusada') and p_situacao not in ('reservada', 'paga', 'devolvida')
    or c.situacao = 'reservada' and p_situacao = 'esperando' then
    return;
  end if;
  update privado.cobrancas_pix set situacao = p_situacao, mp_id = coalesce(p_mp_id, mp_id),
    -- No cartão, esperar sem código é estar em análise.
    codigo = case when p_situacao = 'esperando' then case when c.credito then p_codigo else coalesce(p_codigo, codigo) end end,
    motivo = left(p_motivo, 80),
    vence_em = coalesce(p_vence_em, vence_em), conferida_em = now()
  where id = p_id;
  valor := 'R$ ' || replace(to_char(c.centavos / 100.0, 'FM999990.00'), '.', ',');

  if fatura.id is not null then
    if p_situacao = 'paga' then
      select p.nome into loja from public.perfis p where p.id = fatura.empresa_id;
      if fatura.paga_em is not null then
        perform privado.avisar_admins('fatura_paga', loja || ' pagou a fatura duas vezes',
          'Caiu também um Pix de ' || valor || '. Devolva pelo app do Mercado Pago.');
        return;
      end if;
      update public.faturas set paga_em = now() where id = fatura.id;
      perform privado.avisar_admins('fatura_paga', 'Fatura paga: ' || valor, loja || ', pelo Mercado Pago.');
      perform privado.avisar_equipe(fatura.empresa_id, 'fatura', 'Pagamento confirmado', 'Recebemos sua fatura. Obrigado!', null, 'dono');
    end if;
  elsif p_situacao = 'reservada' then
    update public.pedidos set pagamento = 'credito', pix_automatico = true, reservado = true, pix_confirmado_em = now(), atualizado_em = now() where id = pedido.id;
    perform privado.registrar(pedido.id, 'pix_confirmado');
    perform privado.mandar_para_loja(pedido.id);
  elsif c.situacao = 'reservada' and p_situacao in ('recusada', 'cancelada', 'vencida') then
    if pedido.status in ('cancelado', 'nao_entregue') then
      return; -- era para liberar mesmo
    end if;
    -- A reserva se perdeu, e o pedido segue: alguém precisa cobrar.
    update public.pedidos set pagamento = 'cartao', pix_automatico = false, reservado = false, pix_confirmado_em = null,
      devolucao_centavos = null, devolucao_pela_loja = false, atualizado_em = now() where id = pedido.id;
    if pedido.status = 'entregue' then
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'O cartão do pedido nº ' || pedido.numero || ' não foi cobrado',
        'O pedido já foi entregue, e ' || privado.reais(pedido.total_centavos) || ' não caíram. Combine o pagamento com a pessoa.', pedido.id);
    else
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ': cobre na ' || case when pedido.retirada then 'loja' else 'entrega' end,
        'O cartão pelo app não passou. Cobre ' || privado.reais(pedido.total_centavos) || ' na maquininha.', pedido.id);
      perform privado.recado_ao_cliente(pedido.id, 'O cartão não passou',
        'Seu pedido continua, e nada foi cobrado. Você paga na ' || case when pedido.retirada then 'loja' else 'entrega' end || ', na maquininha.');
    end if;
  elsif p_situacao = 'nao_devolvida' then
    update public.pedidos set pix_automatico = false where id = pedido.id;
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', case when c.credito then 'Devolva o cartão do pedido nº ' else 'Devolva o Pix do pedido nº ' end || pedido.numero,
      'O Mercado Pago não deixou devolver ' || valor || '. Pode faltar saldo. Devolva pelo app do Mercado Pago.', pedido.id, 'dono');
  elsif p_situacao = 'devolvida' and pedido.status <> 'cancelado' then
    -- Ninguém cancelou, e voltou tudo: a loja pode estar entregando de graça sem saber.
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'O pagamento do pedido nº ' || pedido.numero || ' voltou inteiro',
      valor || ' voltaram para quem pagou, e o pedido não foi cancelado. Se não foi você que devolveu, combine o pagamento com a pessoa.', pedido.id, 'dono');
  elsif p_situacao = 'recusada' then
    if c.situacao = 'esperando' and c.codigo is null and not privado.cobranca_sobrou(c, pedido) then
      perform privado.recado_ao_cliente(pedido.id, 'O cartão não foi aprovado', 'Toque para tentar outro cartão ou pagar de outro jeito.');
    end if;
  elsif c.situacao = 'reservada' and p_situacao = 'paga' then
    update public.pedidos set reservado = false where id = pedido.id; -- a loja já sabia que ia receber
  elsif p_situacao = 'paga' then
    if c.credito and pedido.status = 'entregue' then
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ' pago duas vezes',
        'Caiu também ' || valor || ' no cartão pelo app. Devolva pelo app do Mercado Pago.', pedido.id);
      return;
    end if;
    if pedido.origem = 'balcao' and pedido.pago_em is not null then
      -- Quem atendeu já tinha recebido de outro jeito. Não dá para saber qual dos dois devolver.
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ' pago duas vezes',
        'Caiu também um Pix de ' || valor || '. Devolva pelo app do Mercado Pago.', pedido.id);
      return;
    end if;
    update public.pedidos set pix_automatico = true,
      pix_confirmado_em = case when privado.falta_pagar_pix(pedido) or c.credito and status <> 'cancelado' then now() else pix_confirmado_em end,
      pago_em = case when origem = 'balcao' and status <> 'cancelado' then now() else pago_em end,
      pagamento = case when status = 'cancelado' then pagamento when c.credito then 'credito' else 'pix' end, atualizado_em = now()
    where id = pedido.id;
    if privado.falta_pagar_pix(pedido) or c.credito and pedido.status <> 'cancelado' then
      perform privado.registrar(pedido.id, 'pix_confirmado');
      if pedido.a_pagar then
        perform privado.mandar_para_loja(pedido.id);
        return;
      end if;
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', case when c.credito then 'Cartão aprovado: ' else 'Pix recebido: ' end || valor,
        'Pedido nº ' || pedido.numero || case when pedido.origem = 'balcao' then ', do balcão.'
          when pedido.agendado_para is not null and pedido.lembrado_em is null then ', com hora marcada.'
          -- A pessoa tinha trocado para pagar na entrega, e o cartão passou no último segundo.
          when pedido.pagamento = 'cartao' then '. Já está pago: não cobre na entrega.'
          else '. Já pode preparar.' end, pedido.id);
    end if;
  end if;
end $$;

create or replace function public.mp_guardar_cartao(p_cobranca uuid, p_cliente text, p_cartao text, p_bandeira text, p_final text, p_mes integer, p_ano integer, p_digitos integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c privado.cobrancas_pix;
  validade date := make_date(p_ano, p_mes, 1) + interval '1 month';
begin
  -- A trava espera o resultado do pagamento, se ele estiver chegando agora.
  select * into c from privado.cobrancas_pix where id = p_cobranca for update;
  if c.guardar_para is null then
    return;
  end if;
  insert into privado.cartoes as k (dono, loja_id, cobranca_id, confirmado, mp_cliente, mp_cartao, bandeira, final, vence, digitos)
  select
    -- Já tem um igual com outro código: este sobra, e é apagado lá. Recusado no meio do caminho, também.
    case when c.situacao in ('criando', 'esperando', 'reservada', 'paga') and not exists (
      select 1 from privado.cartoes x where x.dono = c.guardar_para and x.loja_id = c.loja_id and x.confirmado and x.mp_cartao <> p_cartao
        and (x.bandeira, x.final, x.vence) = (p_bandeira, p_final, validade)) then c.guardar_para end,
    c.loja_id, c.id, c.situacao in ('reservada', 'paga'), p_cliente, p_cartao, p_bandeira, p_final, validade, p_digitos
  where exists (select 1 from privado.contas_mp m where m.loja_id = c.loja_id and m.mp_usuario = c.mp_usuario)
  on conflict (loja_id, mp_cartao) do update set dono = excluded.dono, vence = excluded.vence,
    confirmado = excluded.confirmado or k.confirmado and k.dono is not distinct from excluded.dono,
    cobranca_id = excluded.cobranca_id
  where excluded.dono is not null;
end $$;

create or replace function privado.confirmar_cartao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.situacao in ('reservada', 'paga') then
    update privado.cartoes set confirmado = true where cobranca_id = new.id and not confirmado and dono is not null;
  elsif new.situacao in ('recusada', 'cancelada', 'vencida') then
    update privado.cartoes set dono = null where cobranca_id = new.id and not confirmado and dono is not null;
  end if;
  return null;
end $$;

create or replace function privado.acertar_pix() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c uuid := (select x.id from privado.cobrancas_pix x where x.pedido_id = new.id
    and (x.situacao in ('criando', 'esperando', 'reservada') and privado.cobranca_sobrou(x, new)
      or privado.falta_capturar(x, new)
      or x.situacao = 'paga' and (new.status = 'cancelado' or privado.falta_devolver_parte(x, new))) limit 1);
begin
  if c is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', jsonb_build_array(c)));
  end if;
  return null;
end $$;

drop trigger pedido_acerta_pix on public.pedidos;
create trigger pedido_acerta_pix after update of status, confirmado_em, pix_confirmado_em, pago_em, pagamento, total_centavos on public.pedidos
  for each row execute function privado.acertar_pix();

create or replace function privado.conferir_cobrancas() returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids jsonb;
begin
  -- Nunca virou código, então ninguém pagou. O cartão pode ter passado sem a resposta chegar: esse é perguntado.
  update privado.cobrancas_pix set situacao = 'cancelada'
  where situacao = 'criando' and mp_id is null and not credito and conferida_em < now() - interval '5 minutes';
  with escolhidas as (
    select c.id from privado.cobrancas_pix c left join public.pedidos p on p.id = c.pedido_id
    -- O código da fatura vale um dia, e ninguém espera por ele parado. Os pedidos vêm antes.
    where c.conferida_em < now() - case when c.fatura_id is null then interval '4 minutes' else interval '25 minutes' end
      and (c.situacao in ('criando', 'esperando') or privado.falta_capturar(c, p) or c.situacao = 'reservada' and p.status = 'cancelado'
        or c.situacao = 'paga' and (p.status = 'cancelado' or privado.falta_devolver_parte(c, p)))
    order by c.fatura_id is not null, c.conferida_em limit 30
  ), marcadas as (
    update privado.cobrancas_pix c set conferida_em = now() from escolhidas e where c.id = e.id returning c.id
  )
  select jsonb_agg(id) into ids from marcadas;
  if ids is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', ids));
  end if;
end $$;


-- ------------------------------------------------------------- rotinas e avisos

create or replace function privado.cuidar_dos_parados(momento timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.pedidos;
  quem text;
begin
  -- A loja não respondeu: a pessoa não fica esperando para sempre.
  for p in
    update public.pedidos x set status = 'cancelado', fim_automatico = 'sem_resposta', atualizado_em = now()
    where status = 'recebido' and confirmado_em is null and not a_pagar and origem = 'catalogo' and privado.responde_ate(x) <= momento
    returning *
  loop
    perform privado.registrar(p.id, 'cancelado');
    perform privado.avisar(p.empresa_id, p, 'cancelado', 'Pedido nº ' || p.numero || ' cancelado sozinho',
      'Ninguém respondeu a tempo. Quem pediu já foi avisado.');
  end loop;
  -- A pessoa não pagou: depois do aceite, ou antes de o pedido chegar na loja.
  for p in
    update public.pedidos x set status = 'cancelado', fim_automatico = 'sem_pagamento', atualizado_em = now()
    where status = 'recebido' and (confirmado_em is not null or a_pagar) and pix_confirmado_em is null and origem = 'catalogo'
      and pagamento in ('pix', 'credito') and privado.paga_ate(x) <= momento
    returning *
  loop
    perform privado.registrar(p.id, 'cancelado');
    continue when p.a_pagar; -- a loja nem chegou a ver
    perform privado.avisar(p.empresa_id, p, 'cancelado', 'Pedido nº ' || p.numero || ' cancelado sozinho',
      'A pessoa não pagou a tempo. Não precisa preparar.');
  end loop;

  -- Lembretes. O tipo muda no último, para o celular tocar de novo em vez de só trocar o texto.
  for p in
    update public.pedidos x set cobrado_em = momento
    where status = 'recebido' and confirmado_em is null and not a_pagar and origem = 'catalogo'
      and privado.hora_de_lembrar(privado.responde_ate(x) - interval '15 minutes', cobrado_em, array[4, 9], momento)
    returning *
  loop
    select nome into quem from public.pedidos_cliente where pedido_id = p.id;
    if privado.responde_ate(p) - momento > interval '7 minutes' then
      perform privado.avisar(p.empresa_id, p, 'esperando', quem || ' está esperando sua resposta',
        'Aceite ou recuse o pedido nº ' || p.numero || '.');
    else
      perform privado.avisar(p.empresa_id, p, 'ultima_chamada', 'Última chamada: pedido nº ' || p.numero,
        'Sem resposta, ele é cancelado em ' || greatest(ceil(extract(epoch from privado.responde_ate(p) - momento) / 60), 1) || ' minutos.');
    end if;
  end loop;
  for p in
    update public.pedidos x set cobrado_em = momento
    where status = 'recebido' and (confirmado_em is not null or a_pagar) and pix_confirmado_em is null and origem = 'catalogo'
      and pagamento in ('pix', 'credito')
      and privado.hora_de_lembrar(privado.paga_ate(x) - case when a_pagar then interval '20 minutes' else interval '30 minutes' end, cobrado_em, array[case when a_pagar then 6 else 12 end], momento)
    returning *
  loop
    perform privado.recado_ao_cliente(p.id, 'Falta pagar seu pedido', p.loja_nome || case when p.a_pagar then ' só recebe o pedido' else ' só começa a preparar' end || ' depois do pagamento. Toque para pagar.');
  end loop;

  -- Ninguém pegou a entrega.
  for p in
    update public.pedidos set cobrado_em = momento
    where status = 'buscando' and privado.hora_de_lembrar(atualizado_em, cobrado_em, array[5, 15, 30], momento)
    returning *
  loop
    insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
    select e.id, p.id, 'entrega_esperando', 'Entrega ainda esperando: ' || privado.reais(p.taxa_centavos), p.loja_nome || ' → ' || p.destino_bairro
    from public.perfis e where e.tipo = 'entregador' and e.online and privado.pode_entregar(e, p);
    perform privado.avisar(p.empresa_id, p, 'sem_entregador', 'Ninguém pegou o pedido nº ' || p.numero || ' ainda',
      'Chamamos os entregadores de novo. Se tiver pressa, leve você mesmo.');
  end loop;

  -- Pegou e não deu mais notícia.
  for p in
    update public.pedidos set cobrado_em = momento
    where status in ('aceito', 'na_loja') and privado.hora_de_lembrar(atualizado_em, cobrado_em, array[20], momento)
    returning *
  loop
    perform privado.avisar(p.empresa_id, p, 'entregador_parado', 'O pedido nº ' || p.numero || ' ainda está com você?',
      p.entregador_nome || case p.status when 'aceito' then ' aceitou há 20 minutos e não chegou.' else ' chegou há 20 minutos e não marcou que saiu.' end
      || ' Ligue ou troque de entregador.');
  end loop;
  for p in
    update public.pedidos set cobrado_em = momento
    where status = 'coletado' and privado.hora_de_lembrar(atualizado_em, cobrado_em, array[60], momento)
    returning *
  loop
    perform privado.avisar(p.empresa_id, p, 'entregador_parado', 'O pedido nº ' || p.numero || ' já chegou?',
      'Saiu há 1 hora e ninguém marcou a entrega. Se já chegou, encerre no pedido.');
    if p.entregador_id is not null then
      perform privado.avisar(p.entregador_id, p, 'entregador_parado', 'Já entregou o pedido nº ' || p.numero || '?', 'Marque no app para fechar a entrega.');
    end if;
  end loop;
end $$;

create or replace function privado.lembrar_agendados(momento timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  for pedido in
    update public.pedidos set lembrado_em = momento
    where status = 'recebido' and not a_pagar and lembrado_em is null and agendado_para <= momento + interval '50 minutes'
    returning *
  loop
    perform privado.avisar(pedido.empresa_id, pedido, 'agendado',
      case when pedido.confirmado_em is null then 'Falta aceitar o pedido nº ' else 'Hora de preparar o pedido nº ' end || pedido.numero,
      'Marcado para ' || to_char(pedido.agendado_para at time zone
        (select privado.fuso(uf) from public.perfis where id = pedido.empresa_id), 'HH24:MI')
      || case when pedido.retirada then ', vai buscar no balcão' else ', ' || pedido.destino_bairro end
      || case when pedido.confirmado_em is not null and pedido.pagamento in ('pix', 'credito') and pedido.pix_confirmado_em is null
        then '. O ' || case pedido.pagamento when 'pix' then 'Pix' else 'pagamento' end || ' ainda não foi confirmado.' else '.' end);
  end loop;
end $$;

create or replace function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', case agora.fim_automatico when 'sem_resposta' then 'A loja não respondeu' when 'sem_pagamento' then 'Pedido cancelado, faltou pagar' else 'Pedido cancelado' end, 'corpo', case
        when agora.fim_automatico = 'sem_resposta' then agora.loja_nome || ' não respondeu a tempo. ' || case
          when agora.reservado then 'Nada foi cobrado. O valor reservado no cartão é liberado pelo seu banco em alguns dias.'
          when agora.pix_automatico then 'O Pix volta sozinho para a sua conta.'
          else 'Nada foi cobrado, e você pode pedir em outra loja.' end
        when agora.fim_automatico = 'sem_pagamento' then 'O tempo para pagar acabou. Se ainda quiser, é só pedir de novo.'
        when agora.motivo is not null then concat_ws(' ', privado.texto_do_motivo(agora.motivo), case
          when agora.reservado then 'Nada foi cobrado. O valor reservado no cartão é liberado pelo seu banco em alguns dias.'
          when agora.pix_automatico and agora.pagamento = 'credito' then 'O valor volta sozinho para o seu cartão. O banco pode levar até duas faturas para mostrar.'
          when agora.pix_automatico then 'O valor volta sozinho para você.'
          when agora.pix_informado_em is not null or agora.pix_confirmado_em is not null then 'Fale com ' || agora.loja_nome || ' para receber o valor de volta.'
          else 'Nada foi cobrado.' end)
        when agora.reservado then 'Nada foi cobrado. O valor reservado no cartão é liberado pelo seu banco em alguns dias.'
        when agora.pix_automatico and agora.pagamento = 'credito' then 'O valor volta sozinho para o seu cartão. O banco pode levar até duas faturas para mostrar.'
        when agora.pix_automatico then 'O Pix volta sozinho para a sua conta.'
        when agora.pagamento = 'credito' and agora.pix_confirmado_em is not null then 'Fale com ' || agora.loja_nome || ' para receber o valor de volta.'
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
        'corpo', coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você.'
          || coalesce(' Na entrega, diga o código ' || case when agora.entregador_id is not null then (select e.codigo from privado.codigos_entrega e where e.pedido_id = agora.id) end || '.', ''))
    when agora.retirada and agora.pronto and not antes.pronto then
      jsonb_build_object('fim', false, 'titulo', 'Pedido pronto', 'corpo', 'Pode buscar em ' || agora.loja_nome || '.')
    when antes.confirmado_em is null and agora.confirmado_em is not null then case
      when agora.pagamento = 'pix' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta o Pix',
          'corpo', 'Toque para pagar e ' || agora.loja_nome || ' começar a preparar.')
      when agora.pagamento = 'credito' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta pagar',
          'corpo', 'Toque para colocar o cartão e ' || agora.loja_nome || ' começar a preparar.')
      else jsonb_build_object('fim', false, 'titulo', 'Pedido aceito', 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando.' || privado.frase_da_previsao(agora) else ' prepara para o horário marcado.' end) end
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null and agora.confirmado_em is null then
      jsonb_build_object('fim', false, 'titulo', case agora.pagamento when 'credito' then 'Cartão aprovado' else 'Pix recebido' end,
        'corpo', 'Seu pedido foi para ' || agora.loja_nome || '. A gente avisa quando a loja responder.')
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', case agora.pagamento when 'credito' then 'Pagamento aprovado' else 'Pix recebido' end, 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando seu pedido.' || privado.frase_da_previsao(agora) else ' prepara para o horário marcado.' end)
  end
$$;

create or replace function privado.texto_do_zap(antes public.pedidos, agora public.pedidos, out aviso text, out texto text) returns record
language plpgsql stable security definer set search_path = '' as $$
declare
  pedido text := 'nº ' || agora.numero;
begin
  if agora.status <> antes.status and agora.status = 'cancelado' then
    aviso := 'cancelado';
    texto := 'Seu pedido ' || pedido || ' foi cancelado.' || coalesce(' ' || privado.texto_do_motivo(agora.motivo), '') || case
      when agora.reservado then ' Nada foi cobrado no cartão.'
      when agora.pix_automatico and agora.pagamento = 'credito' then ' O valor volta sozinho para o seu cartão.'
      when agora.pix_automatico then ' O Pix volta sozinho para a sua conta.' else '' end || ' Se tiver dúvida, é só responder aqui.';
  elsif agora.status <> antes.status and agora.status = 'nao_entregue' then
    aviso := 'cancelado';
    texto := 'Não conseguimos entregar o pedido ' || pedido || '. Responda aqui para resolver.';
  elsif agora.status <> antes.status and agora.status = 'entregue' then
    aviso := 'entregue';
    texto := 'Pedido ' || pedido || case when agora.retirada then ' retirado' else ' entregue' end || '. Bom apetite!';
  elsif agora.status <> antes.status and agora.status = 'coletado' then
    aviso := 'saiu';
    texto := 'Saiu para entrega! ' || coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você com o pedido ' || pedido || '.'
      || case when agora.entregador_id is not null then ' Tenha em mãos o código de entrega, que está na página do pedido.' else '' end;
  elsif agora.retirada and agora.pronto and not antes.pronto then
    aviso := 'pronto';
    texto := 'Seu pedido ' || pedido || ' está pronto. Pode buscar em ' || agora.loja_nome || '.';
  elsif antes.confirmado_em is null and agora.confirmado_em is not null then
    aviso := 'aceito';
    texto := 'Pedido ' || pedido || ' aceito! ' || case
      when agora.pagamento in ('pix', 'credito') and agora.pix_confirmado_em is null then 'Falta pagar: abra a página do pedido para ' || agora.loja_nome || ' começar a preparar.'
      else agora.loja_nome || ' está cuidando dele.' end;
  elsif antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
    aviso := 'pago';
    texto := 'Pagamento confirmado. ' || agora.loja_nome || case when agora.confirmado_em is null then ' já recebeu seu pedido e responde em instantes.' when agora.agendado_para is null then ' já está preparando seu pedido.' else ' prepara para o horário marcado.' end;
  end if;
end $$;

create or replace function privado.avisar_cliente() returns trigger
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
  -- Quem cancelou foi o próprio cliente: não precisa avisar. Cancelado sozinho, precisa.
  if new.status = 'cancelado' and new.confirmado_em is null and new.fim_automatico is null and new.empresa_id not in (select public.minhas_empresas()) then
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


-- ------------------------------------------------------------- o que cada um vê

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'cidades', l.cidades, 'meio_secoes', l.meio_secoes, 'meio_preco', l.meio_preco,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
    'aceita_credito', privado.aceita_credito(l.id),
    'pix_automatico', l.chave_pix is not null and exists (select 1 from privado.contas_mp m where m.loja_id = l.id),
    'retirada', l.retirada, 'endereco', case when l.retirada then p.endereco end,
    'tem_cupom', exists (
      select 1 from public.cupons c where c.loja_id = l.id and (privado.cupom_valido(l.id, c.codigo)).id is not null
    ),
    'agenda', exists (select 1 from privado.vagas(l, p)),
    'fidelidade', case when l.fidelidade_pedidos is not null
      then jsonb_build_object('pedidos', l.fidelidade_pedidos, 'porcento', l.fidelidade_porcento) end,
    'aberta', privado.aberta_agora(l, p), 'abre', privado.proxima_abertura(l, p),
    'pausada', coalesce(l.pausada_ate > now(), false) and l.aberta,
    'avaliacao', (select privado.nota_publica(n.media, n.total) from privado.nota_da_loja(l.id) n),
    'notas', privado.notas_da_loja(l.id), 'tempo', privado.tempo_da_loja(l.id),
    'destaques', privado.destaques(l),
    'produtos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'nome', x.nome, 'descricao', x.descricao, 'categoria', x.categoria,
        'preco_centavos', x.preco_centavos, 'foto', x.foto, 'tamanhos', x.tamanhos, 'adicionais', x.adicionais,
        'combo', x.combo
      ) order by x.criado_em, x.id)
      from public.produtos x where x.loja_id = l.id and x.disponivel
    ), '[]')
  )
  from public.lojas l join public.perfis p on p.id = l.id
  where l.slug = p_slug
$$;

create or replace function public.acompanhar(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', p.numero, 'status', p.status, 'confirmado', p.confirmado_em is not null, 'a_pagar', p.a_pagar, 'reservado', p.reservado,
    -- Pagou antes de a loja responder.
    'pagou_antes', p.a_pagar or coalesce(p.pix_confirmado_em < coalesce(p.confirmado_em, 'infinity'), false), 'pronto', p.pronto,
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
    -- Só enquanto espera. Vai em segundos, porque o relógio do celular pode estar errado.
    'resta_segundos', case when p.status = 'recebido' then extract(epoch from
      case when p.confirmado_em is null and not p.a_pagar then privado.responde_ate(p) else privado.paga_ate(p) end - now())::int end,
    'fim_automatico', p.fim_automatico, 'sem_codigo', p.sem_codigo, 'motivo', p.motivo,
    'previsto_para', p.previsto_para, 'previsao_minutos', p.previsao_minutos,
    'tirados', p.tirados, 'mudanca_aceita', p.mudanca_aceita,
    'devolucao_centavos', p.devolucao_centavos, 'devolucao_pela_loja', p.devolucao_pela_loja,
    -- Os quatro números para dizer na porta. Se a própria loja leva, não precisa.
    'codigo', case when p.status in ('aceito', 'na_loja', 'coletado') and p.entregador_id is not null
      then (select e.codigo from privado.codigos_entrega e where e.pedido_id = p.id) end,
    -- null: sem celular no pedido, não há para onde mandar.
    'novidades', case when c.telefone is not null and l.id is not null
      then exists (select 1 from privado.novidades n where n.loja_id = l.id and n.telefone = c.telefone) end,
    'zap', privado.convite_zap(p, k.token),
    'taxa_centavos', p.taxa_centavos, 'total_centavos', c.valor_centavos,
    'pagamento', p.pagamento, 'troco_centavos', c.troco_centavos,
    'pix_informado', p.pix_informado_em is not null, 'pix_confirmado', p.pix_confirmado_em is not null,
    -- A chave só aparece quando é hora de pagar.
    'pix', case when p.pagamento = 'pix' and privado.falta_pagar_pix(p) and (l.chave_pix is not null or p.a_pagar)
      then jsonb_build_object('chave', l.chave_pix, 'nome', d.nome, 'cidade', d.cidade,
        'automatico', exists (select 1 from privado.contas_mp m where m.loja_id = l.id)) end,
    -- Só na hora de pagar. Sem chave: a loja desligou o cartão, e a pessoa escolhe outra forma.
    'cartao', case when p.pagamento = 'credito' and privado.falta_pagar_pix(p) then jsonb_build_object(
      'chave', (select m.chave_publica from privado.contas_mp m where m.loja_id = l.id and m.credito_em is not null),
      'tem_pix', l.chave_pix is not null) end,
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

create or replace function public.admin_hoje() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  inicio timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  perform privado.exigir_admin();
  return (
    with hoje as (
      select p.status, c.valor_centavos as valor
      from public.pedidos p
      join public.pedidos_cliente c on c.pedido_id = p.id
      left join public.lojas l on l.id = p.empresa_id
      where p.criado_em >= inicio and not p.a_pagar and not coalesce(l.demonstracao, false)
    ), parados as (
      select p.id, p.numero, p.loja_nome, p.loja_telefone, p.entregador_nome, p.entregador_telefone, s.situacao, s.desde
      from public.pedidos p
      left join public.lojas l on l.id = p.empresa_id
      cross join lateral (
        select
          case when p.status = 'recebido' then 'sem_resposta' when p.status = 'buscando' then 'sem_entregador'
            when p.status = 'coletado' then 'na_rua' else 'sem_coleta' end as situacao,
          case when p.status = 'recebido' then coalesce(p.lembrado_em, p.criado_em) else p.atualizado_em end as desde,
          case when p.status = 'recebido' then 5 when p.status = 'buscando' then 15 when p.status = 'coletado' then 60 else 30 end as limite
      ) s
      where p.status in ('recebido', 'buscando', 'aceito', 'na_loja', 'coletado') and p.origem <> 'balcao' and not p.a_pagar
        and not coalesce(l.demonstracao, false)
        -- Já aceito, é a cozinha trabalhando. Marcado para depois só conta quando chega a hora.
        and (p.status <> 'recebido' or (p.confirmado_em is null and (p.agendado_para is null or p.lembrado_em is not null)))
        and s.desde < now() - make_interval(mins => s.limite)
      order by s.desde limit 20
    )
    select jsonb_build_object(
      'pedidos', (select count(*) from hoje where status <> 'cancelado'),
      'cancelados', (select count(*) from hoje where status = 'cancelado'),
      'vendas_centavos', (select coalesce(sum(valor), 0) from hoje where status not in ('cancelado', 'nao_entregue')),
      'lojas_abertas', (select count(*) from public.lojas l join public.perfis d on d.id = l.id
        where d.situacao = 'aprovado' and not l.demonstracao and privado.aberta_agora(l, d)),
      'lojas', (select count(*) from public.lojas l join public.perfis d on d.id = l.id where d.situacao = 'aprovado' and not l.demonstracao),
      'entregadores_online', (select count(*) from public.perfis e where e.tipo = 'entregador' and e.situacao = 'aprovado' and e.online),
      'parados', (select coalesce(jsonb_agg(to_jsonb(x) order by x.desde), '[]') from parados x)
    )
  );
end $$;

create or replace function public.admin_pedido(p_numero bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return (
    select jsonb_build_object(
      'numero', p.numero, 'status', p.status, 'pronto', p.pronto, 'origem', p.origem, 'retirada', p.retirada,
      'pagamento', p.pagamento, 'pago_no_app', p.pix_confirmado_em is not null, 'a_pagar', p.a_pagar, 'valor_centavos', c.valor_centavos, 'taxa_centavos', p.taxa_centavos,
      'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone,
      'entregador_nome', p.entregador_nome, 'entregador_telefone', p.entregador_telefone,
      'motivo', p.motivo, 'fim_automatico', p.fim_automatico,
      'criado_em', p.criado_em, 'confirmado_em', p.confirmado_em, 'atualizado_em', p.atualizado_em
    )
    from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.numero = p_numero
  );
end $$;


revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.pedir, public.mp_sem_codigo from public, anon, authenticated;
grant execute on function public.pedir to anon, authenticated;
grant execute on function public.mp_sem_codigo to service_role;
