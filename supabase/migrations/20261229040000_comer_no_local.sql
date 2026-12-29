-- Comer no local: a pessoa lê o QR Code da mesa, pede pelo link da loja e a loja leva até ela.
-- Para o resto do app é um pedido sem entrega (retirada), que também diz a mesa.
alter table public.lojas
  add column no_local boolean not null default false,
  add column mesas smallint check (mesas between 1 and 200); -- null: sem número de mesa, a loja chama pelo nome
grant insert (no_local, mesas), update (no_local, mesas), select (no_local, mesas) on public.lojas to authenticated;

alter table public.pedidos
  add column no_local boolean not null default false,
  add column mesa smallint check (mesa between 1 and 200),
  add constraint pedidos_no_local check ((not no_local or retirada) and (mesa is null or no_local));

drop function public.pedir(uuid, text, jsonb, integer, text, text, text, text, forma_pagamento, text, integer, text, boolean, text, timestamp without time zone, text, boolean);
CREATE OR REPLACE FUNCTION public.pedir(p_token uuid, p_slug text, p_itens jsonb, p_total_centavos integer, p_nome text, p_telefone text, p_endereco text, p_bairro text, p_pagamento forma_pagamento, p_complemento text DEFAULT NULL::text, p_troco_centavos integer DEFAULT NULL::integer, p_observacao text DEFAULT NULL::text, p_retirada boolean DEFAULT false, p_cupom text DEFAULT NULL::text, p_agendado timestamp without time zone DEFAULT NULL::timestamp without time zone, p_cidade text DEFAULT NULL::text, p_paga_antes boolean DEFAULT false, p_no_local boolean DEFAULT false, p_mesa integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if p_no_local then
    if not loja.no_local then
      raise exception 'Esta loja não está recebendo pedidos para comer no local agora.';
    elsif p_agendado is not null then
      raise exception 'Para comer no local, o pedido é para agora.';
    elsif loja.mesas is not null and (p_mesa is null or p_mesa not between 1 and loja.mesas) then
      raise exception 'Escolha a sua mesa.';
    end if;
  end if;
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

  if p_no_local then
    p_retirada := true;
  elsif p_retirada then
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
    if cupom.um_por_cliente and p_telefone is null then
      raise exception 'Coloque seu celular para usar este cupom.';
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
  if subtotal < loja.minimo_centavos and not p_no_local then -- o mínimo é para a entrega valer a pena
    raise exception 'O pedido não chegou ao valor mínimo da loja.';
  end if;

  insert into public.pedidos (
    origem, status, confirmado_em, empresa_id, loja_nome, loja_telefone, loja_endereco, cidade_chave,
    destino_bairro, taxa_centavos, pagamento, retirada, no_local, mesa, agendado_para, a_pagar
  ) values (
    'catalogo', 'recebido', null, dono.id, dono.nome, dono.telefone,
    dono.endereco || ', ' || dono.cidade || ' - ' || dono.uf, dono.cidade_chave,
    case when p_no_local then 'No local' when p_retirada then 'Retirada' else destino.resumo end, taxa, p_pagamento, p_retirada,
    p_no_local, case when p_no_local and loja.mesas is not null then p_mesa end,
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
end $function$;
revoke execute on function public.pedir from public, anon, authenticated;
grant execute on function public.pedir to anon, authenticated;

CREATE OR REPLACE FUNCTION public.ver_loja(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'cidades', l.cidades, 'meio_secoes', l.meio_secoes, 'meio_preco', l.meio_preco,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
    'aceita_credito', privado.aceita_credito(l.id),
    'pix_automatico', l.chave_pix is not null and exists (select 1 from privado.contas_mp m where m.loja_id = l.id),
    'no_local', l.no_local, 'mesas', l.mesas,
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
$function$;

CREATE OR REPLACE FUNCTION public.acompanhar(p_token uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  ) || jsonb_build_object( -- um objeto não aceita mais de 50 campos
    -- A saída com várias entregas. antes: só depois que quem leva marcou alguma, porque aí o número é de verdade.
    'parada', case when p.status = 'coletado' and r.paradas > 1 then p.parada end,
    'antes', case when p.status = 'coletado' and p.chegou_em is null and r.marcou then r.antes end,
    'no_local', p.no_local, 'mesa', p.mesa,
    'chegou', p.chegou_em is not null,
    'chega_em', case when p.status = 'coletado' and p.chegou_em is null then p.chega_em end
  )
  from public.pedido_links k
  join public.pedidos p on p.id = k.pedido_id
  join public.pedidos_cliente c on c.pedido_id = p.id
  join public.perfis d on d.id = p.empresa_id
  left join public.lojas l on l.id = p.empresa_id
  left join lateral (
    select count(*) as paradas, bool_or(o.chegou_em is not null) as marcou,
      count(*) filter (where o.parada < p.parada and o.chegou_em is null and o.status = 'coletado') as antes
    from public.pedidos o where o.saida = p.saida
  ) r on true
  where k.token = p_token
$function$;

CREATE OR REPLACE FUNCTION public.planilha_vendas(p_empresa_id uuid, p_mes date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = p_empresa_id);
  inicio timestamp := date_trunc('month', p_mes::timestamp);
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'numero', p.numero, 'quando', to_char(p.atualizado_em at time zone tz, 'YYYY-MM-DD"T"HH24:MI'),
      'origem', p.origem, 'retirada', p.retirada, 'no_local', p.no_local, 'pagamento', p.pagamento,
      'total', c.valor_centavos, 'taxa', p.taxa_centavos, 'desconto', c.desconto_centavos, 'comissao', coalesce(k.valor_centavos, 0)
    ) order by p.atualizado_em, p.numero), '[]')
    from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    left join privado.comissoes k on k.pedido_id = p.id
    where p.empresa_id = p_empresa_id and p.status = 'entregue'
      and p.atualizado_em >= inicio at time zone tz and p.atualizado_em < (inicio + interval '1 month') at time zone tz
  );
end $function$;

CREATE OR REPLACE FUNCTION public.admin_pedido(p_numero bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform privado.exigir_admin();
  return (
    select jsonb_build_object(
      'numero', p.numero, 'status', p.status, 'pronto', p.pronto, 'origem', p.origem, 'retirada', p.retirada, 'no_local', p.no_local, 'mesa', p.mesa,
      'pagamento', p.pagamento, 'pago_no_app', p.pix_confirmado_em is not null, 'a_pagar', p.a_pagar, 'valor_centavos', c.valor_centavos, 'taxa_centavos', p.taxa_centavos,
      'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone,
      'entregador_nome', p.entregador_nome, 'entregador_telefone', p.entregador_telefone,
      'motivo', p.motivo, 'fim_automatico', p.fim_automatico,
      'criado_em', p.criado_em, 'confirmado_em', p.confirmado_em, 'atualizado_em', p.atualizado_em
    )
    from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.numero = p_numero
  );
end $function$;

CREATE OR REPLACE FUNCTION privado.avisar_pedido_novo(p pedidos)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select privado.avisar(p.empresa_id, p, 'novo_pedido',
    case when p.agendado_para is null then 'Novo pedido' else 'Pedido marcado' end || ': ' || privado.reais(c.valor_centavos),
    'Pedido nº ' || p.numero || ': ' || c.nome || ', '
      || case when p.mesa is not null then 'mesa ' || p.mesa when p.no_local then 'vai comer aí' when p.retirada then 'vai buscar no balcão' else p.destino_bairro end
      || coalesce(', para ' || to_char(p.agendado_para at time zone privado.fuso(d.uf), 'DD/MM "às" HH24:MI'), '') || '.'
      || case when p.pix_confirmado_em is null then '' when p.reservado then ' O cartão já foi aprovado.' else ' Já está pago.' end)
  from public.pedidos_cliente c, public.perfis d where c.pedido_id = p.id and d.id = p.empresa_id
$function$;

CREATE OR REPLACE FUNCTION privado.novidade_do_pedido(antes pedidos, agora pedidos)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      jsonb_build_object('fim', true, 'titulo', case when agora.retirada and not agora.no_local then 'Pedido retirado' else 'Pedido entregue' end, 'corpo', 'Bom apetite!')
    when agora.status <> antes.status and agora.status = 'nao_entregue' then
      jsonb_build_object('fim', true, 'titulo', 'Não conseguimos entregar', 'corpo', 'Fale com ' || agora.loja_nome || ' para resolver.')
    when agora.status <> antes.status and agora.status = 'coletado' then
      jsonb_build_object('fim', false, 'titulo', 'Saiu para entrega',
        'corpo', coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você.'
          || coalesce(' Na entrega, diga o código ' || case when agora.entregador_id is not null then (select e.codigo from privado.codigos_entrega e where e.pedido_id = agora.id) end || '.', ''))
    when antes.chegou_em is null and agora.chegou_em is not null then
      jsonb_build_object('fim', true, 'titulo', 'Pedido entregue', 'corpo', 'Bom apetite!')
    when antes.proxima_em is null and agora.proxima_em is not null then
      jsonb_build_object('fim', false, 'titulo', 'Você é a próxima parada', 'corpo', agora.loja_nome || ' está indo até você agora.')
    when agora.retirada and agora.pronto and not antes.pronto then
      jsonb_build_object('fim', false, 'titulo', 'Pedido pronto', 'corpo', case
        when agora.mesa is not null then agora.loja_nome || ' já leva até a mesa ' || agora.mesa || '.'
        when agora.no_local then 'Pode pegar no balcão.' else 'Pode buscar em ' || agora.loja_nome || '.' end)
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
$function$;

CREATE OR REPLACE FUNCTION privado.texto_do_zap(antes pedidos, agora pedidos, OUT aviso text, OUT texto text)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    texto := 'Pedido ' || pedido || case when agora.retirada and not agora.no_local then ' retirado' else ' entregue' end || '. Bom apetite!';
  elsif agora.status <> antes.status and agora.status = 'coletado' then
    aviso := 'saiu';
    texto := 'Saiu para entrega! ' || coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você com o pedido ' || pedido || '.'
      || case when agora.entregador_id is not null then ' Tenha em mãos o código de entrega, que está na página do pedido.' else '' end;
  elsif agora.retirada and agora.pronto and not antes.pronto then
    aviso := 'pronto';
    texto := 'Seu pedido ' || pedido || ' está pronto. ' || case
      when agora.mesa is not null then agora.loja_nome || ' já leva até a mesa ' || agora.mesa || '.'
      when agora.no_local then 'Pode pegar no balcão.' else 'Pode buscar em ' || agora.loja_nome || '.' end;
  elsif antes.confirmado_em is null and agora.confirmado_em is not null then
    aviso := 'aceito';
    texto := 'Pedido ' || pedido || ' aceito! ' || case
      when agora.pagamento in ('pix', 'credito') and agora.pix_confirmado_em is null then 'Falta pagar: abra a página do pedido para ' || agora.loja_nome || ' começar a preparar.'
      else agora.loja_nome || ' está cuidando dele.' end;
  elsif antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
    aviso := 'pago';
    texto := 'Pagamento confirmado. ' || agora.loja_nome || case when agora.confirmado_em is null then ' já recebeu seu pedido e responde em instantes.' when agora.agendado_para is null then ' já está preparando seu pedido.' else ' prepara para o horário marcado.' end;
  end if;
end $function$;

-- Quem está na loja usa o mesmo Wi-Fi: uma noite cheia não pode parecer pedido falso em série.
CREATE OR REPLACE FUNCTION privado.frear_pedidos()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  esta_rede inet := privado.rede_de_quem_chama();
begin
  if esta_rede is null then
    return null;
  end if;
  -- Um por vez em cada rede, para muitos ao mesmo tempo não passarem juntos.
  perform pg_advisory_xact_lock(hashtextextended('rede ' || esta_rede::text, 0));
  -- O endereço só serve para isto e não fica guardado.
  delete from privado.pedido_redes where pedido_id in (
    select pedido_id from privado.pedido_redes where criado_em < now() - interval '1 hour' order by criado_em limit 20 for update skip locked);
  if (
    select count(*) from privado.pedido_redes r join public.pedidos p on p.id = r.pedido_id
    where r.rede = esta_rede and r.criado_em > now() - interval '10 minutes' and p.status = 'recebido' and p.confirmado_em is null
  ) >= (case when new.no_local then 40 else 10 end) then
    raise exception 'Muitos pedidos saíram da sua rede agora. Espere a loja confirmar e tente de novo em alguns minutos.';
  end if;
  insert into privado.pedido_redes (pedido_id, rede) values (new.id, esta_rede);
  return null;
end $function$;
