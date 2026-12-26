-- O dia a dia da loja: prometer a hora, pausar os pedidos, dizer por que recusou e tirar o que faltou sem perder a venda.

alter table public.pedidos
  -- Em quantos minutos a loja disse que chega, ou que fica pronto para buscar.
  add column previsao_minutos smallint check (previsao_minutos between 5 and 180),
  -- A hora prometida. Só nasce quando já dá para preparar: com Pix ou cartão no app, depois de pago.
  add column previsto_para timestamptz,
  add column motivo text check (motivo in ('movimento', 'em_falta', 'longe', 'fechando', 'sem_entregador', 'cliente', 'mudanca', 'outro')),
  -- O que a loja tirou porque acabou: "1x Coca-Cola, 2x Batata".
  add column tirados text,
  -- null: nada mudou. false: quem pediu ainda não respondeu, e pode cancelar.
  add column mudanca_aceita boolean,
  -- O que volta para quem já tinha pago.
  add column devolucao_centavos integer check (devolucao_centavos > 0),
  add column devolucao_pela_loja boolean not null default false;

alter table privado.cobrancas_pix
  -- Quanto desta cobrança já voltou, e o total que a devolução em andamento vai deixar.
  add column devolvido_centavos integer not null default 0,
  add column devolvendo_ate integer;

-- ---------------------------------------------------------------- pausar a loja
alter table public.lojas add column pausada_ate timestamptz;

create or replace function privado.limitar_atendente()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  livre text[] := case tg_table_name when 'lojas' then array['aberta', 'pausada_ate', 'demonstracao'] else array['disponivel', 'busca'] end;
  empresa uuid := (to_jsonb(new) ->> case tg_table_name when 'lojas' then 'id' else 'loja_id' end)::uuid;
begin
  if auth.uid() is null then
    return new; -- manutenção pelo painel do Supabase
  end if;
  if to_jsonb(new) - livre is distinct from to_jsonb(old) - livre then
    perform privado.exigir_papel(empresa, 'gerente');
  end if;
  if to_jsonb(new) -> 'chave_pix' is distinct from to_jsonb(old) -> 'chave_pix' then
    perform privado.exigir_papel(empresa, 'dono');
  end if;
  return new;
end $$;

create or replace function privado.aberta_agora(loja public.lojas, dono public.perfis, momento timestamptz default now())
returns boolean
language sql stable set search_path = '' as $$
  select privado.no_horario(loja, dono, momento) and coalesce(loja.pausada_ate <= momento, true) and not privado.em_atraso(loja.id)
$$;

create or replace function privado.proxima_abertura(loja public.lojas, dono public.perfis, momento timestamptz default now())
returns text
language sql stable set search_path = '' as $$
  select case
    when privado.em_atraso(loja.id) then null
    when loja.pausada_ate > momento and privado.no_horario(loja, dono, momento) and privado.no_horario(loja, dono, loja.pausada_ate) then
      case when (loja.pausada_ate at time zone privado.fuso(dono.uf))::date = (momento at time zone privado.fuso(dono.uf))::date
        then 'hoje' else 'amanhã' end || ' às ' || to_char(loja.pausada_ate at time zone privado.fuso(dono.uf), 'HH24:MI')
    else privado.proximo_horario(loja, dono, momento) end
$$;

/** Abrir ou fechar à mão vale mais que a pausa. */
create function privado.tirar_pausa() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.pausada_ate := null;
  return new;
end $$;
create trigger lojas_tira_pausa before update of aberta on public.lojas
for each row when (old.aberta is distinct from new.aberta) execute function privado.tirar_pausa();

/** Sem minutos: volta agora. */
create function public.pausar_loja(p_empresa_id uuid, p_minutos integer default null) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  ate timestamptz;
begin
  perform privado.exigir_papel(p_empresa_id, 'atendente');
  if p_minutos not between 5 and 180 then
    raise exception 'Escolha uma pausa de até 3 horas.';
  end if;
  ate := date_trunc('minute', now() + make_interval(mins => p_minutos));
  update public.lojas set pausada_ate = ate where id = p_empresa_id and aberta;
  if not found then
    raise exception 'A loja já está fechada.';
  end if;
  return ate;
end $$;

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'cidades', l.cidades, 'meio_secoes', l.meio_secoes, 'meio_preco', l.meio_preco,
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
    'pausada', coalesce(l.pausada_ate > now(), false) and l.aberta,
    'avaliacao', (select privado.nota_publica(n.media, n.total) from privado.nota_da_loja(l.id) n),
    'notas', privado.notas_da_loja(l.id), 'tempo', privado.tempo_da_loja(l.id),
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

-- ---------------------------------------------------------------- a hora prometida
/** De 5 em 5 minutos, para cima: ninguém promete 20:43. */
create function privado.hora_redonda(t timestamptz) returns timestamptz
language sql immutable set search_path = '' as $$
  select to_timestamp(ceil(extract(epoch from t) / 300) * 300)
$$;

create function privado.marcar_previsao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.previsto_para is null and new.previsao_minutos is not null and new.agendado_para is null
    and new.status = 'recebido' and new.confirmado_em is not null and not privado.falta_pagar_pix(new) then
    new.previsto_para := privado.hora_redonda(now() + make_interval(mins => new.previsao_minutos));
  end if;
  -- Quem viu o total novo e pagou está de acordo.
  if new.mudanca_aceita is false and old.pix_confirmado_em is null and new.pix_confirmado_em is not null then
    new.mudanca_aceita := true;
  end if;
  return new;
end $$;
create trigger pedido_marca_previsao before update of confirmado_em, pix_confirmado_em, pagamento on public.pedidos
for each row execute function privado.marcar_previsao();

drop function public.confirmar_pedido(uuid);
create function public.confirmar_pedido(p_id uuid, p_minutos integer default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_minutos not between 5 and 180 then
    raise exception 'Escolha um tempo de até 3 horas.';
  end if;
  update public.pedidos set confirmado_em = now(), atualizado_em = now(),
    previsao_minutos = case when agendado_para is null then p_minutos end
  where id = p_id and empresa_id in (select public.minhas_empresas()) and status = 'recebido' and confirmado_em is null;
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(p_id, 'confirmado');
end $$;

create function privado.hora_da_previsao(p public.pedidos) returns text
language sql stable security definer set search_path = '' as $$
  select to_char(p.previsto_para at time zone privado.fuso(d.uf), 'HH24:MI') from public.perfis d where d.id = p.empresa_id
$$;

create function privado.frase_da_previsao(p public.pedidos) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(case when p.retirada then ' Fica pronto às ' else ' Chega às ' end || privado.hora_da_previsao(p) || '.', '')
$$;

/** A loja viu que não vai dar tempo, e avisa antes de a pessoa perguntar. */
create function public.avisar_atraso(p_id uuid, p_minutos integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  if p_minutos is null or p_minutos not between 5 and 60 then
    raise exception 'Escolha quanto tempo a mais.';
  end if;
  update public.pedidos set previsto_para = privado.hora_redonda(greatest(previsto_para, now()) + make_interval(mins => p_minutos))
  where id = p_id and empresa_id in (select public.minhas_empresas()) and previsto_para is not null and not (retirada and pronto)
    and status in ('recebido', 'buscando', 'aceito', 'na_loja', 'coletado')
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido já foi atualizado.';
  end if;
  perform privado.registrar(pedido.id, 'atraso_avisado');
  perform privado.recado_ao_cliente(pedido.id, 'Seu pedido vai demorar um pouco mais',
    pedido.loja_nome || ' pediu mais um tempo.' || replace(replace(privado.frase_da_previsao(pedido), 'Chega às', 'Agora chega às'), 'Fica pronto às', 'Agora fica pronto às'));
end $$;

-- ---------------------------------------------------------------- por que não deu
create function privado.texto_do_motivo(motivo text) returns text
language sql immutable set search_path = '' as $$
  select case motivo
    when 'movimento' then 'A loja está com muito movimento e não daria conta a tempo.'
    when 'em_falta' then 'Faltou um produto do seu pedido.'
    when 'longe' then 'A loja não consegue entregar no seu endereço.'
    when 'fechando' then 'A loja está fechando.'
    when 'sem_entregador' then 'A loja está sem ninguém para levar agora.'
    when 'cliente' then 'A loja cancelou porque você pediu.'
    when 'mudanca' then 'Você preferiu não ficar com o pedido sem o item que faltou.'
  end
$$;

drop function public.cancelar_pedido(uuid);
create function public.cancelar_pedido(p_id uuid, p_motivo text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  if p_motivo = 'mudanca' then
    raise exception 'Escolha outro motivo.'; -- este é de quem pediu
  end if;
  update public.pedidos set status = 'cancelado', motivo = p_motivo, atualizado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas())
    and status in ('recebido', 'buscando', 'aceito', 'na_loja')
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este pedido não pode mais ser cancelado.';
  end if;
  perform privado.registrar(pedido.id, 'cancelado');
  if pedido.entregador_id is not null then
    perform privado.avisar(pedido.entregador_id, pedido, 'cancelado', 'Entrega cancelada',
      pedido.loja_nome || ' cancelou o pedido nº ' || pedido.numero || '. Não precisa mais ir.');
  end if;
end $$;

-- ---------------------------------------------------------------- tirar o que faltou
/** Falta devolver a diferença do que já foi pago pelo app. */
create function privado.falta_devolver_parte(c privado.cobrancas_pix, p public.pedidos) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(c.situacao = 'paga' and p.tirados is not null
    and (c.devolvendo_ate is not null or p.status <> 'cancelado' and c.centavos - c.devolvido_centavos > p.total_centavos), false)
$$;

/** p_itens: [{ "id": 12, "quantidade": 1 }], com a quantidade que fica. Zero tira a linha. Devolve o total novo. */
create function public.tirar_itens(p_id uuid, p_itens jsonb, p_esgotado boolean default false) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
  cliente public.pedidos_cliente;
  tirou text;
  mudaram integer;
  antes bigint;
  agora bigint;
  desconto integer;
  total integer;
  volta integer;
  resumo text;
  faltou uuid[];
begin
  select * into pedido from public.pedidos
  where id = p_id and empresa_id in (select public.minhas_empresas()) for update;
  if pedido.id is null or pedido.origem <> 'catalogo' or pedido.status <> 'recebido' or pedido.pronto then
    raise exception 'Este pedido não pode mais ser mudado.';
  end if;
  if pedido.pix_informado_em is not null and pedido.pix_confirmado_em is null then
    raise exception 'A pessoa avisou que pagou. Confirme o Pix antes de mudar o pedido.';
  end if;
  if exists (select 1 from privado.cobrancas_pix c where c.pedido_id = pedido.id and c.credito and c.situacao in ('criando', 'esperando')) then
    raise exception 'O cartão está passando agora. Espere a resposta para mudar o pedido.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' then
    raise exception 'Escolha o que faltou.';
  end if;

  select sum(preco_centavos::bigint * quantidade) into antes from public.pedido_itens where pedido_id = pedido.id;
  select count(distinct i.id), string_agg((i.quantidade - m.quantidade) || 'x ' || i.nome, ', ' order by i.id), array_agg(i.produto_id)
  into mudaram, tirou, faltou
  from jsonb_to_recordset(p_itens) as m (id bigint, quantidade integer)
  join public.pedido_itens i on i.id = m.id and i.pedido_id = pedido.id
  where m.quantidade >= 0 and m.quantidade < i.quantidade;
  if mudaram = 0 or mudaram <> jsonb_array_length(p_itens) then
    raise exception 'O pedido mudou. Confira os itens de novo.';
  end if;
  update public.pedido_itens i set quantidade = m.quantidade
  from jsonb_to_recordset(p_itens) as m (id bigint, quantidade integer)
  where i.id = m.id and i.pedido_id = pedido.id and m.quantidade > 0;
  delete from public.pedido_itens i using jsonb_to_recordset(p_itens) as m (id bigint, quantidade integer)
  where i.id = m.id and i.pedido_id = pedido.id and m.quantidade = 0;

  select sum(i.preco_centavos::bigint * i.quantidade),
    string_agg(i.quantidade || 'x ' || i.nome || coalesce(' - ' || i.opcoes, '') || coalesce(' (' || i.observacao || ')', ''), E'\n' order by i.id)
  into agora, resumo from public.pedido_itens i where i.pedido_id = pedido.id;
  if agora is null then
    raise exception 'Não sobrou nenhum item. Recuse ou cancele o pedido.';
  end if;

  select * into cliente from public.pedidos_cliente where pedido_id = pedido.id;
  -- Porcentagem acompanha o que sobrou, com o arredondamento a favor de quem pediu. Desconto em reais continua inteiro.
  desconto := case when exists (select 1 from public.cupons k where k.id = cliente.cupom_id and k.tipo = 'porcento') and antes > 0
    then ceil(cliente.desconto_centavos * agora / antes::numeric)::int else least(cliente.desconto_centavos, agora)::int end;
  total := agora - desconto + pedido.taxa_centavos;
  if total <= 0 then
    raise exception 'Sem este item não sobra nada para cobrar. Fale com a pessoa ou cancele o pedido.';
  end if;
  volta := cliente.valor_centavos - total;

  update public.pedidos_cliente set itens = resumo, valor_centavos = total, desconto_centavos = desconto where pedido_id = pedido.id;
  update public.pedidos set total_centavos = total, tirados = concat_ws(', ', tirados, tirou), mudanca_aceita = false, atualizado_em = now(),
    devolucao_centavos = case when pix_confirmado_em is null then devolucao_centavos else nullif(coalesce(devolucao_centavos, 0) + volta, 0) end,
    devolucao_pela_loja = devolucao_pela_loja or pix_confirmado_em is not null and not pix_automatico
  where id = pedido.id returning * into pedido;
  if p_esgotado then
    update public.produtos set disponivel = false where loja_id = pedido.empresa_id and id = any (faltou);
  end if;
  perform privado.registrar(pedido.id, 'itens_tirados');
  perform privado.recado_ao_cliente(pedido.id, 'Faltou um item do seu pedido',
    pedido.loja_nome || ' ficou sem ' || tirou || '. Seu total agora é ' || privado.reais(total) || '. Toque para dizer se está bom assim.');
  return total;
end $$;

create function public.aceitar_mudanca(p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  update public.pedidos p set mudanca_aceita = true from public.pedido_links k
  where k.token = p_token and p.id = k.pedido_id and p.mudanca_aceita is false and p.status not in ('cancelado', 'nao_entregue', 'entregue')
  returning p.* into pedido;
  if pedido.id is null then
    return; -- tocar duas vezes não é erro
  end if;
  perform privado.registrar(pedido.id, 'mudanca_aceita');
  perform privado.avisar(pedido.empresa_id, pedido, 'mudanca', 'Pedido nº ' || pedido.numero || ': pode seguir',
    'A pessoa aceitou ficar sem ' || pedido.tirados || '.');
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
  perform privado.avisar(pedido.empresa_id, pedido, 'cancelado', 'Cliente cancelou o pedido',
    'Pedido nº ' || pedido.numero || case when pedido.motivo = 'mudanca' then ': não quis sem ' || pedido.tirados || '. Pare o preparo.' else ': não precisa preparar.' end);
end $$;

-- ---------------------------------------------------------------- o dinheiro da diferença
create or replace function privado.cobranca_sobrou(c privado.cobrancas_pix, p public.pedidos) returns boolean
language sql immutable set search_path = '' as $$
  select not privado.falta_pagar_pix(p) or p.origem <> 'balcao' and c.credito <> (p.pagamento = 'credito')
    or p.tirados is not null and c.centavos <> p.total_centavos
$$;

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

create or replace function public.mp_cobranca(p_id uuid default null, p_mp_id text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'mp_id', c.mp_id, 'situacao', c.situacao, 'centavos', c.centavos,
    'loja', c.loja_id, 'mp_usuario', c.mp_usuario, 'numero', p.numero, 'fatura', to_char(f.mes, 'MM/YYYY'),
    'vencida', c.vence_em < now(),
    'fechar', case when f.id is not null then f.paga_em is not null else privado.cobranca_sobrou(c, p) end,
    'devolver', f.id is null and p.status = 'cancelado',
    -- Com a parte que está voltando agora: o aviso do Mercado Pago pode chegar antes de ela ser anotada.
    'devolvido', greatest(c.devolvido_centavos, c.centavos - c.devolvendo_ate), 'credito', c.credito, 'loja_nome', p.loja_nome, 'criada_em', c.criada_em)
  from privado.cobrancas_pix c
  left join public.pedidos p on p.id = c.pedido_id
  left join public.faturas f on f.id = c.fatura_id
  where c.id = p_id or c.mp_id = p_mp_id
$$;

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
      and (c.situacao in ('criando', 'esperando') or c.situacao = 'paga' and (p.status = 'cancelado' or privado.falta_devolver_parte(c, p)))
    order by c.fatura_id is not null, c.conferida_em limit 30
  ), marcadas as (
    update privado.cobrancas_pix c set conferida_em = now() from escolhidas e where c.id = e.id returning c.id
  )
  select jsonb_agg(id) into ids from marcadas;
  if ids is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', ids));
  end if;
end $$;

create or replace function privado.acertar_pix() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c uuid := (select x.id from privado.cobrancas_pix x where x.pedido_id = new.id
    and (x.situacao in ('criando', 'esperando') and privado.cobranca_sobrou(x, new)
      or x.situacao = 'paga' and (new.status = 'cancelado' or privado.falta_devolver_parte(x, new))) limit 1);
begin
  if c is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', jsonb_build_array(c)));
  end if;
  return null;
end $$;
drop trigger pedido_acerta_pix on public.pedidos;
create trigger pedido_acerta_pix after update of status, pix_confirmado_em, pago_em, pagamento, total_centavos on public.pedidos
for each row execute function privado.acertar_pix();

/**
 * Quanto devolver agora, e com quanto a cobrança fica. null: nada a devolver.
 * Uma devolução por vez: enquanto ela não termina, a resposta é a mesma, e repetir não devolve duas vezes.
 */
create function public.mp_reservar_parte(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c privado.cobrancas_pix;
  pedido public.pedidos;
begin
  select p.* into pedido from public.pedidos p
  where p.id = (select x.pedido_id from privado.cobrancas_pix x where x.id = p_id) for update;
  select * into c from privado.cobrancas_pix where id = p_id for update;
  if not coalesce(privado.falta_devolver_parte(c, pedido), false) then
    return null;
  end if;
  if c.devolvendo_ate is null then
    update privado.cobrancas_pix set devolvendo_ate = pedido.total_centavos where id = p_id returning * into c;
  end if;
  return jsonb_build_object('ate', c.devolvendo_ate, 'centavos', c.centavos - c.devolvido_centavos - c.devolvendo_ate);
end $$;

/** p_ok falso: o Mercado Pago não deixou, e a loja devolve à mão. */
create function public.mp_parte_feita(p_id uuid, p_ate integer, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c privado.cobrancas_pix;
  pedido public.pedidos;
  parte integer;
begin
  select p.* into pedido from public.pedidos p
  where p.id = (select x.pedido_id from privado.cobrancas_pix x where x.id = p_id) for update;
  select * into c from privado.cobrancas_pix where id = p_id for update;
  if c.devolvendo_ate is distinct from p_ate then
    return; -- outra volta já anotou
  end if;
  parte := c.centavos - c.devolvido_centavos - p_ate;
  update privado.cobrancas_pix set devolvido_centavos = centavos - p_ate, devolvendo_ate = null, conferida_em = now() where id = p_id;
  update public.pedidos set devolucao_centavos = greatest(devolucao_centavos, c.centavos - p_ate),
    devolucao_pela_loja = devolucao_pela_loja or not p_ok where id = pedido.id;
  if not p_ok then
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Devolva ' || privado.reais(parte) || ' do pedido nº ' || pedido.numero,
      'É a diferença do item que faltou, e o Mercado Pago não deixou devolver sozinho. Devolva pelo app do Mercado Pago.', pedido.id, 'dono');
  end if;
end $$;

-- ---------------------------------------------------------------- o que quem pediu vê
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
    -- Só enquanto espera. Vai em segundos, porque o relógio do celular pode estar errado.
    'resta_segundos', case when p.status = 'recebido' then extract(epoch from
      case when p.confirmado_em is null then privado.responde_ate(p) else privado.paga_ate(p) end - now())::int end,
    'fim_automatico', p.fim_automatico, 'sem_codigo', p.sem_codigo, 'motivo', p.motivo,
    'previsto_para', p.previsto_para, 'previsao_minutos', p.previsao_minutos,
    'tirados', p.tirados, 'mudanca_aceita', p.mudanca_aceita,
    'devolucao_centavos', p.devolucao_centavos, 'devolucao_pela_loja', p.devolucao_pela_loja,
    -- Os quatro números para dizer na porta. Se a própria loja leva, não precisa.
    'codigo', case when p.status in ('aceito', 'na_loja', 'coletado') and p.entregador_id is not null
      then (select e.codigo from privado.codigos_entrega e where e.pedido_id = p.id) end,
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
language sql stable security definer set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', case agora.fim_automatico when 'sem_resposta' then 'A loja não respondeu' when 'sem_pagamento' then 'Pedido cancelado, faltou pagar' else 'Pedido cancelado' end, 'corpo', case
        when agora.fim_automatico = 'sem_resposta' then agora.loja_nome || ' não respondeu a tempo. Nada foi cobrado, e você pode pedir em outra loja.'
        when agora.fim_automatico = 'sem_pagamento' then 'O tempo para pagar acabou. Se ainda quiser, é só pedir de novo.'
        when agora.motivo is not null then concat_ws(' ', privado.texto_do_motivo(agora.motivo), case
          when agora.pix_automatico then 'O valor volta sozinho para você.'
          when agora.pix_informado_em is not null or agora.pix_confirmado_em is not null then 'Fale com ' || agora.loja_nome || ' para receber o valor de volta.'
          else 'Nada foi cobrado.' end)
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
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', case agora.pagamento when 'credito' then 'Pagamento aprovado' else 'Pix recebido' end, 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando seu pedido.' || privado.frase_da_previsao(agora) else ' prepara para o horário marcado.' end)
  end
$$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.pausar_loja, public.confirmar_pedido, public.avisar_atraso, public.cancelar_pedido, public.tirar_itens,
  public.aceitar_mudanca, public.mp_reservar_parte, public.mp_parte_feita from public, anon, authenticated;
grant execute on function public.pausar_loja, public.confirmar_pedido, public.avisar_atraso, public.cancelar_pedido, public.tirar_itens to authenticated;
grant execute on function public.aceitar_mudanca to anon, authenticated;
grant execute on function public.mp_reservar_parte, public.mp_parte_feita to service_role;
