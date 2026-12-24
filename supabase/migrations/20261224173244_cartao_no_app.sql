-- Cartão de crédito no app, à vista, na conta do Mercado Pago que a loja já ligou para o Pix.
-- Desligado até o dono ligar, com aviso de taxa e de contestação. A maquininha na entrega continua.
-- O número do cartão vai do navegador direto para o Mercado Pago. Aqui só entra o resultado.
-- pix_confirmado_em e pix_automatico valem para os dois: pagamento confirmado, e volta sozinho se cancelar.

alter table public.pedidos add constraint pedidos_credito_do_catalogo check (pagamento <> 'credito' or origem = 'catalogo');

alter table privado.contas_mp
  add column chave_publica text, -- vai para o navegador de quem paga; é feita para isso
  add column credito_em timestamptz; -- quando o dono ligou o cartão. null: não aceita

alter table privado.cobrancas_pix
  add column credito boolean not null default false,
  add column motivo text check (length(motivo) <= 80), -- por que o cartão foi recusado, nas palavras do Mercado Pago
  add column contestada_em timestamptz,
  drop constraint cobrancas_pix_situacao_check,
  add constraint cobrancas_pix_situacao_check check (situacao in
    ('criando', 'esperando', 'paga', 'vencida', 'cancelada', 'recusada', 'devolvida', 'nao_devolvida'));

create function privado.aceita_credito(p_loja uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.contas_mp where loja_id = p_loja and credito_em is not null and chave_publica is not null)
$$;

-- ------------------------------------------------------------- a loja liga e desliga

create or replace function public.mercado_pago(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  return (select jsonb_build_object('conta', mp_usuario, 'ligada_em', ligada_em, 'credito', privado.aceita_credito(p_empresa_id))
    from privado.contas_mp where loja_id = p_empresa_id);
end $$;

create function public.ligar_credito(p_empresa_id uuid, p_ligar boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  update privado.contas_mp set credito_em = case when p_ligar then coalesce(credito_em, now()) end
  where loja_id = p_empresa_id and (chave_publica is not null or not p_ligar);
  if not found and p_ligar then
    raise exception 'Ligue sua conta do Mercado Pago de novo, em Pix automático e cartão, para liberar o cartão.';
  end if;
end $$;

-- -------------------------------------------------------------------------- pedido

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'cidades', l.cidades,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
    'aceita_credito', privado.aceita_credito(l.id),
    'retirada', l.retirada, 'endereco', case when l.retirada then p.endereco end,
    'tem_cupom', exists (
      select 1 from public.cupons c where c.loja_id = l.id and (privado.cupom_valido(l.id, c.codigo)).id is not null
    ),
    'agenda', exists (select 1 from privado.vagas(l, p)),
    'fidelidade', case when l.fidelidade_pedidos is not null
      then jsonb_build_object('pedidos', l.fidelidade_pedidos, 'porcento', l.fidelidade_porcento) end,
    'aberta', privado.aberta_agora(l, p), 'abre', privado.proxima_abertura(l, p),
    'avaliacao', (select privado.nota_publica(n.media, n.total) from privado.nota_da_loja(l.id) n),
    'produtos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'nome', x.nome, 'descricao', x.descricao, 'categoria', x.categoria,
        'preco_centavos', x.preco_centavos, 'foto', x.foto, 'tamanhos', x.tamanhos, 'adicionais', x.adicionais
      ) order by x.criado_em, x.id)
      from public.produtos x where x.loja_id = l.id and x.disponivel
    ), '[]')
  )
  from public.lojas l join public.perfis p on p.id = l.id
  where l.slug = p_slug
$$;

create or replace function public.pedir(p_token uuid, p_slug text, p_itens jsonb, p_total_centavos integer, p_nome text, p_telefone text, p_endereco text, p_bairro text, p_pagamento public.forma_pagamento, p_complemento text default null, p_troco_centavos integer default null, p_observacao text default null, p_retirada boolean default false, p_cupom text default null, p_agendado timestamp default null, p_cidade text default null) returns void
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
    case when p_retirada then 'Retirada' else destino.resumo end, taxa, p_pagamento, p_retirada,
    p_agendado at time zone privado.fuso(dono.uf)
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
  perform privado.avisar(dono.id, pedido, 'novo_pedido',
    case when p_agendado is null then 'Novo pedido' else 'Pedido marcado' end || ': R$ ' || replace(to_char(p_total_centavos / 100.0, 'FM999990.00'), '.', ','),
    'Pedido nº ' || pedido.numero || ': ' || trim(p_nome) || ', '
      || case when p_retirada then 'vai buscar no balcão' else destino.resumo end
      || coalesce(', para ' || to_char(p_agendado, 'DD/MM "às" HH24:MI'), '') || '.');
end $$;

-- Pix ou cartão no app: a loja aceitou, e o pagamento ainda não caiu.
create or replace function privado.falta_pagar_pix(p public.pedidos) returns boolean
language sql immutable set search_path = '' as $$
  select p.status = 'recebido' and p.confirmado_em is not null and case
    when p.origem = 'balcao' then p.pago_em is null
    else p.pagamento in ('pix', 'credito') and p.pix_confirmado_em is null end
$$;

-- O pedido não espera mais esta cobrança: foi pago, cancelado ou a pessoa trocou a forma de pagar.
create function privado.cobranca_sobrou(c privado.cobrancas_pix, p public.pedidos) returns boolean
language sql immutable set search_path = '' as $$
  select not privado.falta_pagar_pix(p) or p.origem <> 'balcao' and c.credito <> (p.pagamento = 'credito')
$$;

create function privado.exigir_pago(p public.pedidos, p_antes_de text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p.pix_confirmado_em is null and p.pagamento = 'pix' then
    raise exception 'Confirme que o Pix caiu antes de %.', p_antes_de;
  elsif p.pix_confirmado_em is null and p.pagamento = 'credito' then
    raise exception 'O cartão ainda não foi aprovado. Espere o pagamento antes de %.', p_antes_de;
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
  end if;
  perform privado.registrar(pedido.id, 'buscando');
  perform privado.avisar_entregadores(pedido);
end $$;

create or replace function public.sair_para_entrega(p_id uuid) returns void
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
  perform privado.exigir_pago(pedido, 'sair para a entrega');
  perform privado.registrar(pedido.id, 'coletado');
end $$;

create or replace function public.entregar_no_balcao(p_id uuid, p_pagamento public.forma_pagamento default null) returns void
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
  else
    perform privado.exigir_pago(pedido, 'entregar');
  end if;
  perform privado.registrar(pedido.id, 'entregue');
end $$;

create or replace function privado.lembrar_agendados(momento timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  for pedido in
    update public.pedidos set lembrado_em = momento
    where status = 'recebido' and lembrado_em is null and agendado_para <= momento + interval '50 minutes'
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

create or replace function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', 'Pedido cancelado', 'corpo', case
        when agora.pix_automatico and agora.pagamento = 'credito' then 'O valor volta sozinho para o seu cartão.'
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
        'corpo', coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você.')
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
        || case when agora.agendado_para is null then ' está preparando.' else ' prepara para o horário marcado.' end) end
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', case agora.pagamento when 'credito' then 'Pagamento aprovado' else 'Pix recebido' end, 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando seu pedido.' else ' prepara para o horário marcado.' end)
  end
$$;

-- Um recado para quem pediu, fora das mudanças do pedido. Ex.: o cartão que estava em análise foi recusado.
create function privado.recado_ao_cliente(p_pedido uuid, p_titulo text, p_corpo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  link uuid := (select k.token from public.pedido_links k join public.pedido_aparelhos a on a.token = k.token where k.pedido_id = p_pedido limit 1);
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_url');
  segredo text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_segredo');
begin
  if link is not null and url is not null and segredo is not null then
    perform net.http_post(
      url := url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-segredo', segredo),
      body := jsonb_build_object('pedido', jsonb_build_object('fim', false, 'titulo', p_titulo, 'corpo', p_corpo, 'token', link))
    );
  end if;
end $$;

-- -------------------------------------------------------------------------- cobrança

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
  if aberta.credito then
    -- A pessoa desistiu do cartão no meio: ele fecha antes de nascer o Pix.
    return jsonb_build_object('id', aberta.id, 'situacao', 'criando', 'criar', false, 'conferir', true);
  end if;
  if aberta.id is null then
    select * into conta from privado.contas_mp where loja_id = pedido.empresa_id;
    -- Muitas tentativas: algo está errado, e o Pix conferido à mão continua valendo.
    if conta.loja_id is null
      or not exists (select 1 from public.pedidos_cliente c where c.pedido_id = pedido.id and c.valor_centavos > 0)
      or (select count(*) from privado.cobrancas_pix c where c.pedido_id = pedido.id) >= 10 then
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

-- O cartão tem outra conversa: sem dados, só conta como está. Com p_criar, abre uma tentativa.
-- pronto: pode digitar o cartão. verificar: o banco pediu uma confirmação, em codigo. analise: esperando a resposta.
create function public.pedir_cobranca_cartao(p_token uuid, p_criar boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
  aberta privado.cobrancas_pix;
  conferir boolean;
begin
  select * into pedido from public.pedidos p
  where p.id = (select k.pedido_id from public.pedido_links k where k.token = p_token) for update;
  if pedido.id is null then
    raise exception 'Pedido não encontrado.';
  end if;
  if pedido.pagamento <> 'credito' or not privado.falta_pagar_pix(pedido) then
    return jsonb_build_object('situacao',
      case when pedido.pagamento = 'credito' and pedido.pix_confirmado_em is not null then 'paga' else 'fechada' end);
  end if;

  select * into aberta from privado.cobrancas_pix c where c.pedido_id = pedido.id and c.situacao in ('criando', 'esperando');
  if aberta.id is not null then
    -- Enquanto a primeira resposta não chega, quem criou ainda está falando com o Mercado Pago.
    conferir := aberta.conferida_em < now() - case aberta.situacao when 'criando' then interval '30 seconds' else interval '4 seconds' end;
    if conferir then
      update privado.cobrancas_pix set conferida_em = now() where id = aberta.id;
    end if;
    return jsonb_build_object('id', aberta.id, 'situacao', case when aberta.codigo is null then 'analise' else 'verificar' end,
      'codigo', aberta.codigo, 'criar', false, 'conferir', conferir);
  end if;

  if not privado.aceita_credito(pedido.empresa_id)
    or not exists (select 1 from public.pedidos_cliente c where c.pedido_id = pedido.id and c.valor_centavos > 0) then
    return jsonb_build_object('situacao', 'indisponivel');
  end if;
  -- Poucas tentativas por pedido: a loja não vira lugar para testar cartão roubado.
  if (select count(*) from privado.cobrancas_pix c where c.pedido_id = pedido.id and c.credito) >= 5 then
    return jsonb_build_object('situacao', 'limite');
  end if;
  if not p_criar then
    return jsonb_build_object('situacao', 'pronto', 'motivo', (
      select coalesce(c.motivo, 'recusado') from privado.cobrancas_pix c
      where c.pedido_id = pedido.id and c.credito and c.situacao in ('recusada', 'vencida') order by c.criada_em desc limit 1));
  end if;
  insert into privado.cobrancas_pix (pedido_id, loja_id, mp_usuario, centavos, credito)
  select pedido.id, pedido.empresa_id, m.mp_usuario, c.valor_centavos, true
  from public.pedidos_cliente c, privado.contas_mp m where c.pedido_id = pedido.id and m.loja_id = pedido.empresa_id
  returning * into aberta;
  return jsonb_build_object('id', aberta.id, 'situacao', 'criando', 'criar', true, 'conferir', false);
end $$;

-- O cartão não passou, ou a pessoa mudou de ideia: paga no Pix ou na entrega, sem refazer o pedido.
create function public.trocar_pagamento(p_token uuid, p_pagamento public.forma_pagamento) returns void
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
  if p_pagamento = 'cartao' then
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ': vai pagar na ' ||
      case when pedido.retirada then 'loja' else 'entrega' end,
      'O cartão será na maquininha.' || case when pedido.agendado_para is not null and pedido.lembrado_em is null
        then '' else ' Já pode preparar.' end, pedido.id);
  end if;
end $$;

-- ------------------------------------------------------- só a função pix usa daqui em diante

drop function public.mp_guardar_conta(uuid, text, jsonb, timestamptz);

create function public.mp_guardar_conta(p_loja uuid, p_mp_usuario text, p_acesso jsonb, p_vence_em timestamptz, p_chave_publica text default null) returns boolean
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
  -- Trocar de conta com cobrança aberta perderia o pagamento de alguém.
  if privado.tem_cobranca_aberta(p_loja) then
    return false;
  end if;
  delete from privado.contas_mp where loja_id = p_loja;
  insert into privado.contas_mp (loja_id, mp_usuario, segredo_id, vence_em, chave_publica)
  values (p_loja, p_mp_usuario, vault.create_secret(p_acesso::text, 'mp_' || p_loja), p_vence_em, p_chave_publica);
  return true;
end $$;

create or replace function public.mp_conta_caiu(p_loja uuid, p_mp_usuario text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  tinha_credito boolean := privado.aceita_credito(p_loja);
begin
  delete from privado.contas_mp where loja_id = p_loja and mp_usuario = p_mp_usuario;
  if found then
    perform privado.avisar_equipe(p_loja, 'pix', case when tinha_credito then 'Pix automático e cartão no app desligados' else 'Pix automático desligado' end,
      'O Mercado Pago não reconhece mais a ligação. Ligue de novo em Loja, Pix. Até lá, confira cada Pix no seu banco.', null, 'dono');
  end if;
end $$;

create or replace function public.mp_cobranca(p_id uuid default null, p_mp_id text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'mp_id', c.mp_id, 'situacao', c.situacao, 'centavos', c.centavos,
    'loja', c.loja_id, 'mp_usuario', c.mp_usuario, 'numero', p.numero, 'fatura', to_char(f.mes, 'MM/YYYY'),
    'vencida', c.vence_em < now(),
    'fechar', case when f.id is not null then f.paga_em is not null else privado.cobranca_sobrou(c, p) end,
    'devolver', f.id is null and p.status = 'cancelado',
    'credito', c.credito, 'loja_nome', p.loja_nome, 'criada_em', c.criada_em)
  from privado.cobrancas_pix c
  left join public.pedidos p on p.id = c.pedido_id
  left join public.faturas f on f.id = c.fatura_id
  where c.id = p_id or c.mp_id = p_mp_id
$$;

drop function public.mp_resultado(uuid, text, text, text, timestamptz);

create function public.mp_resultado(p_id uuid, p_situacao text, p_mp_id text default null, p_codigo text default null, p_vence_em timestamptz default null, p_motivo text default null) returns void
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
  if c.id is null or c.situacao = p_situacao and p_situacao <> 'esperando' or c.situacao = 'devolvida'
    or c.situacao in ('paga', 'nao_devolvida') and p_situacao not in ('devolvida', 'nao_devolvida')
    or c.situacao in ('vencida', 'cancelada', 'recusada') and p_situacao not in ('paga', 'devolvida') then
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
  elsif p_situacao = 'nao_devolvida' then
    update public.pedidos set pix_automatico = false where id = pedido.id;
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', case when c.credito then 'Devolva o cartão do pedido nº ' else 'Devolva o Pix do pedido nº ' end || pedido.numero,
      'O Mercado Pago não deixou devolver ' || valor || '. Pode faltar saldo. Devolva pelo app do Mercado Pago.', pedido.id, 'dono');
  elsif p_situacao = 'recusada' then
    if c.situacao = 'esperando' and c.codigo is null and not privado.cobranca_sobrou(c, pedido) then
      perform privado.recado_ao_cliente(pedido.id, 'O cartão não foi aprovado', 'Toque para tentar outro cartão ou pagar de outro jeito.');
    end if;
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
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', case when c.credito then 'Cartão aprovado: ' else 'Pix recebido: ' end || valor,
        'Pedido nº ' || pedido.numero || case when pedido.origem = 'balcao' then ', do balcão.'
          when pedido.agendado_para is not null and pedido.lembrado_em is null then ', com hora marcada.'
          -- A pessoa tinha trocado para pagar na entrega, e o cartão passou no último segundo.
          when pedido.pagamento = 'cartao' then '. Já está pago: não cobre na entrega.'
          else '. Já pode preparar.' end, pedido.id);
    end if;
  end if;
end $$;

-- Quem pagou reclamou no banco. O dinheiro fica preso até eles decidirem.
create function public.mp_contestada(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c privado.cobrancas_pix;
begin
  update privado.cobrancas_pix set contestada_em = now() where id = p_id and contestada_em is null and pedido_id is not null returning * into c;
  if c.id is not null then
    perform privado.avisar_equipe(c.loja_id, 'pix', 'Compra contestada: pedido nº ' || (select numero from public.pedidos where id = c.pedido_id),
      'Quem pagou contestou ' || privado.reais(c.centavos) || ' no banco. Responda no app do Mercado Pago, com a prova da entrega.', c.pedido_id, 'dono');
  end if;
end $$;

-- ---------------------------------------------------------------- chamadas para a função

create or replace function privado.acertar_pix() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c uuid := (select x.id from privado.cobrancas_pix x where x.pedido_id = new.id
    and (x.situacao in ('criando', 'esperando') and privado.cobranca_sobrou(x, new)
      or x.situacao = 'paga' and new.status = 'cancelado') limit 1);
begin
  if c is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', jsonb_build_array(c)));
  end if;
  return null;
end $$;

drop trigger pedido_acerta_pix on public.pedidos;
create trigger pedido_acerta_pix after update of status, pix_confirmado_em, pago_em, pagamento on public.pedidos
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
      and (c.situacao in ('criando', 'esperando') or c.situacao = 'paga' and p.status = 'cancelado')
    order by c.fatura_id is not null, c.conferida_em limit 30
  ), marcadas as (
    update privado.cobrancas_pix c set conferida_em = now() from escolhidas e where c.id = e.id returning c.id
  )
  select jsonb_agg(id) into ids from marcadas;
  if ids is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', ids));
  end if;
end $$;

-- Também busca a chave pública das contas ligadas antes de existir cartão.
create or replace function privado.renovar_contas_mp() returns void
language sql security definer set search_path = '' as $$
  select privado.chamar_pix(jsonb_build_object('renovar', loja_id))
  from privado.contas_mp where vence_em < now() + interval '30 days' or chave_publica is null
$$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.ligar_credito, public.pedir_cobranca_cartao, public.trocar_pagamento, public.mp_guardar_conta, public.mp_resultado, public.mp_contestada
from public, anon, authenticated;
grant execute on function public.ligar_credito to authenticated;
grant execute on function public.pedir_cobranca_cartao, public.trocar_pagamento to anon, authenticated;
grant execute on function public.mp_guardar_conta, public.mp_resultado, public.mp_contestada to service_role;
