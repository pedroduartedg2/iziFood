-- Rota da saída: a ordem das paradas, o link de quem leva sem usar o app e onde fica cada endereço.
-- O local não vem de mapa pago: ou o cliente marcou, ou a loja aprendeu numa entrega anterior.

create function privado.conferir_ponto(p double precision[]) returns double precision[]
language plpgsql immutable set search_path = '' as $$
begin
  if array_length(p, 1) is distinct from 2 or not coalesce(p[1] between -90 and 90 and p[2] between -180 and 180, false) then
    raise exception 'Confira o local.';
  end if;
  return array[round(p[1]::numeric, 5), round(p[2]::numeric, 5)];
end $$;

-- Latitude e longitude. A loja só é vista pela equipe; o do pedido, por quem já vê o endereço.
alter table public.lojas add column ponto double precision[];
alter table public.pedidos_cliente add column ponto double precision[];
alter table public.pedidos
  add column saida uuid, -- os que saíram juntos. É também a chave do link de quem leva: só a equipe vê.
  add column parada smallint,
  add column chegou_em timestamptz, -- quem leva marcou na porta. A loja ainda dá baixa na volta.
  add column proxima_em timestamptz;
create index pedidos_da_saida on public.pedidos (saida) where saida is not null;

-- Onde a loja já entregou. Guarda uma chave no lugar do endereço escrito.
create table privado.locais (
  loja_id uuid not null references public.lojas (id) on delete cascade,
  chave text not null,
  bairro text not null,
  ponto double precision[] not null,
  usado_em timestamptz not null default now(),
  primary key (loja_id, chave)
);
create index locais_do_bairro on privado.locais (loja_id, bairro);
alter table privado.locais enable row level security;

create function privado.chave_do_endereco(endereco text) returns text
language sql immutable set search_path = '' as $$ select md5(privado.simples(endereco)) $$;

/** Pedido novo para um endereço conhecido já nasce com o local. Endereço apagado leva o local junto. */
create function privado.cuidar_do_local() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  loja uuid := (select empresa_id from public.pedidos where id = new.pedido_id);
begin
  if tg_op = 'UPDATE' then
    new.ponto := null;
    delete from privado.locais where loja_id = loja and chave = privado.chave_do_endereco(old.endereco);
  else
    update privado.locais set usado_em = now()
    where loja_id = loja and chave = privado.chave_do_endereco(new.endereco) returning ponto into new.ponto;
  end if;
  return new;
end $$;
create trigger cliente_tem_local before insert on public.pedidos_cliente
  for each row when (new.endereco is not null and new.ponto is null) execute function privado.cuidar_do_local();
create trigger cliente_apagou_endereco before update of endereco on public.pedidos_cliente
  for each row when (old.endereco is not null and new.endereco is null) execute function privado.cuidar_do_local();

/** Quem entregou estava na porta: a próxima entrega nesse endereço já sabe onde é. */
create function privado.aprender_local(p public.pedidos, p_ponto double precision[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  aqui double precision[] := privado.conferir_ponto(p_ponto);
  loja double precision[] := (select ponto from public.lojas where id = p.empresa_id);
begin
  -- Marcou tudo de uma vez, ou só quando voltou para a loja: o aparelho não estava na porta. Um milésimo de grau dá uns 110 metros.
  if abs(aqui[1] - loja[1]) < 0.0005 and abs(aqui[2] - loja[2]) < 0.0005
    or exists (select 1 from public.pedidos where saida = p.saida and id <> p.id and chegou_em > now() - interval '1 minute') then
    return;
  end if;
  with cliente as (
    update public.pedidos_cliente set ponto = aqui where pedido_id = p.id and endereco is not null returning endereco
  )
  insert into privado.locais (loja_id, chave, bairro, ponto)
  select p.empresa_id, privado.chave_do_endereco(endereco), privado.simples(p.destino_bairro), aqui
  from cliente where exists (select 1 from public.lojas where id = p.empresa_id)
  on conflict (loja_id, chave) do update set ponto = excluded.ponto, bairro = excluded.bairro, usado_em = now();
end $$;

/** O cliente disse que está no endereço da entrega. */
create function public.marcar_local(p_token uuid, p_ponto double precision[]) returns void
language sql security definer set search_path = '' as $$
  update public.pedidos_cliente c set ponto = privado.conferir_ponto(p_ponto)
  from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
  where k.token = p_token and c.pedido_id = p.id and c.endereco is not null and p.status in ('recebido', 'buscando')
$$;

/** Quem cuida da loja está nela agora. */
create function public.marcar_loja(p_empresa_id uuid, p_ponto double precision[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.lojas set ponto = privado.conferir_ponto(p_ponto)
  where id = p_empresa_id and id in (select public.minhas_empresas('gerente'));
  if not found then
    raise exception 'Só o dono ou um gerente marca onde fica a loja.';
  end if;
end $$;

/** Quem entrega pelo app estava na porta. */
create function public.guardar_porta(p_id uuid, p_ponto double precision[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  select * into pedido from public.pedidos where id = p_id and entregador_id = auth.uid() and status = 'coletado';
  if pedido.id is not null then
    perform privado.aprender_local(pedido, p_ponto);
  end if;
end $$;

/** Onde fica cada parada. Sem o local exato, vale o meio das entregas já feitas no mesmo bairro. */
create function public.pontos_da_rota(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with meus as (
    select p.id, p.empresa_id, privado.simples(p.destino_bairro) as bairro, c.ponto
    from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.id = any (p_ids[1:100]) and not p.retirada and (p.empresa_id in (select public.minhas_empresas())
      or p.entregador_id = auth.uid() and p.status in ('aceito', 'na_loja', 'coletado'))
  ), bairros as (
    select loja_id, bairro, array[avg(ponto[1]), avg(ponto[2])] as meio from privado.locais
    where (loja_id, bairro) in (select empresa_id, bairro from meus) group by 1, 2
  )
  select jsonb_build_object(
    'loja', (select to_jsonb(l.ponto) from public.lojas l where l.id = (select empresa_id from meus limit 1)),
    'paradas', coalesce((select jsonb_object_agg(m.id, jsonb_build_object('ponto', coalesce(m.ponto, b.meio), 'certo', m.ponto is not null))
      from meus m left join bairros b on b.loja_id = m.empresa_id and b.bairro = m.bairro
      where coalesce(m.ponto, b.meio) is not null), '{}'))
$$;

-- p_ids vem na ordem das paradas.
create or replace function public.sair_em_grupo(p_ids uuid[], p_quem text default null) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  quem text := nullif(left(btrim(p_quem), 40), '');
  um uuid;
  feitos uuid[] := '{}';
  motivo text;
  rota uuid := gen_random_uuid();
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 50 then
    raise exception 'Escolha de 1 a 50 pedidos.';
  end if;
  for um in select id from public.pedidos where id = any (p_ids) and empresa_id in (select public.minhas_empresas()) order by empresa_id, numero for update loop
    begin
      perform public.sair_para_entrega(um);
      update public.pedidos set levado_por = quem, saida = rota, parada = array_position(p_ids, um) where id = um;
      feitos := feitos || um;
    exception when raise_exception then
      motivo := sqlerrm;
    end;
  end loop;
  -- Nada saiu: a loja lê o motivo, em vez de uma lista.
  if cardinality(feitos) = 0 then
    raise exception '%', coalesce(motivo, 'Estes pedidos já foram atualizados.');
  end if;
  return array(select x from unnest(p_ids) x where x <> all (feitos));
end $$;

/** O que quem leva precisa saber. Só enquanto a entrega está na rua: depois da baixa, os dados do cliente somem daqui. */
create function public.ver_rota(p_saida uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'loja_nome', min(p.loja_nome), 'loja_telefone', min(p.loja_telefone), 'quem', min(p.levado_por),
    'paradas', jsonb_agg(jsonb_build_object(
      'id', p.id, 'numero', p.numero, 'origem', p.origem, 'retirada', false, 'destino_bairro', p.destino_bairro, 'pagamento', p.pagamento, 'previsto_para', p.previsto_para,
      'chegou_em', p.chegou_em,
      'cliente', jsonb_build_object('nome', c.nome, 'valor_centavos', c.valor_centavos, 'troco_centavos', c.troco_centavos)
        -- Já entregue: não precisa mais do contato.
        || case when p.chegou_em is null then jsonb_build_object('telefone', c.telefone, 'endereco', c.endereco,
          'complemento', c.complemento, 'observacao', c.observacao, 'itens', c.itens, 'ponto', c.ponto) else '{}' end
    ) order by p.parada, p.numero))
  from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
  where p.saida = p_saida and p.status = 'coletado' and p.atualizado_em > now() - interval '12 hours'
  having count(*) > 0
$$;

/** Entregue na porta, dito por quem tem o link. O pedido só encerra quando a loja der baixa. */
create function public.marcar_parada(p_saida uuid, p_id uuid, p_chegou boolean default true, p_ponto double precision[] default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  -- A saída inteira fica presa: duas marcas juntas não escolhem a mesma próxima parada.
  perform 1 from public.pedidos where saida = p_saida order by id for update;
  select * into pedido from public.pedidos
  where saida = p_saida and id = p_id and status = 'coletado' and atualizado_em > now() - interval '12 hours';
  if pedido.id is null then
    raise exception 'A loja já encerrou esta entrega.';
  end if;
  if (pedido.chegou_em is not null) = p_chegou then
    return;
  end if;
  if p_chegou and p_ponto is not null then
    perform privado.aprender_local(pedido, p_ponto);
  end if;
  update public.pedidos set chegou_em = case when p_chegou then now() end where id = p_id;
  if p_chegou then
    update public.pedidos set proxima_em = now() where proxima_em is null and id = (
      select id from public.pedidos where saida = p_saida and status = 'coletado' and chegou_em is null order by parada limit 1);
  end if;
end $$;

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
  ) || jsonb_build_object( -- um objeto não aceita mais de 50 campos
    -- A saída com várias entregas. antes: só depois que quem leva marcou alguma, porque aí o número é de verdade.
    'parada', case when p.status = 'coletado' and r.paradas > 1 then p.parada end,
    'antes', case when p.status = 'coletado' and p.chegou_em is null and r.marcou then r.antes end,
    'chegou', p.chegou_em is not null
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
$$;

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
    when antes.chegou_em is null and agora.chegou_em is not null then
      jsonb_build_object('fim', true, 'titulo', 'Pedido entregue', 'corpo', 'Bom apetite!')
    when antes.proxima_em is null and agora.proxima_em is not null then
      jsonb_build_object('fim', false, 'titulo', 'Você é a próxima parada', 'corpo', agora.loja_nome || ' está indo até você agora.')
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

drop trigger pedido_avisa_cliente on public.pedidos;
create trigger pedido_avisa_cliente after update of status, confirmado_em, pix_confirmado_em, pronto, chegou_em, proxima_em on public.pedidos
  for each row execute function privado.avisar_cliente();

create or replace function privado.conferir_enderecos(lista jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  e jsonb;
  certo jsonb;
  saida jsonb := '[]';
begin
  if jsonb_typeof(lista) is distinct from 'array' or jsonb_array_length(lista) > 50 then
    raise exception 'Dá para guardar até 50 endereços.' using errcode = '23514';
  end if;
  for e in select * from jsonb_array_elements(lista) loop
    certo := jsonb_build_object(
      'id', (e ->> 'id')::uuid,
      'apelido', trim(coalesce(e ->> 'apelido', '')),
      'endereco', trim(coalesce(e ->> 'endereco', '')),
      'bairro', trim(coalesce(e ->> 'bairro', '')),
      'cidade', nullif(e ->> 'cidade', ''),
      'complemento', trim(coalesce(e ->> 'complemento', '')));
    if certo ->> 'id' is null or length(certo ->> 'apelido') > 30 or length(certo ->> 'endereco') not between 3 and 200
      or length(certo ->> 'bairro') > 60 or length(certo ->> 'cidade') > 80 or length(certo ->> 'complemento') > 200 then
      raise exception 'Confira o endereço.' using errcode = '23514';
    end if;
    -- Latitude e longitude, só quando a pessoa disse que estava lá.
    if jsonb_typeof(e -> 'ponto') = 'array' then
      if jsonb_array_length(e -> 'ponto') <> 2 or not coalesce(
        (e -> 'ponto' ->> 0)::numeric between -90 and 90 and (e -> 'ponto' ->> 1)::numeric between -180 and 180, false) then
        raise exception 'Confira o local do endereço.' using errcode = '23514';
      end if;
      certo := certo || jsonb_build_object('ponto',
        jsonb_build_array(round((e -> 'ponto' ->> 0)::numeric, 5), round((e -> 'ponto' ->> 1)::numeric, 5)))
        -- A pessoa marcou já sabendo que o local vai com o pedido.
        || case when e -> 'leva' = 'true' then '{"leva": true}'::jsonb else '{}' end;
    end if;
    saida := saida || jsonb_build_array(certo);
  end loop;
  return saida;
end $$;

-- Endereço em que a loja não entrega há meio ano.
select cron.schedule('limpar-locais', '47 6 * * *', $$delete from privado.locais where usado_em < now() - interval '180 days'$$);

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.marcar_local, public.marcar_loja, public.guardar_porta, public.pontos_da_rota, public.ver_rota, public.marcar_parada
  from public, anon, authenticated;
grant execute on function public.marcar_local, public.ver_rota, public.marcar_parada to anon, authenticated;
grant execute on function public.marcar_loja, public.guardar_porta, public.pontos_da_rota to authenticated;
