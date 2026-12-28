-- Segunda etapa das rotas: a hora em que cada entrega chega, e as que dá para levar juntas pelo app.

-- Uns minutos a mais ou a menos. null: não sabemos onde fica, e vale só a hora que a loja prometeu.
alter table public.pedidos add column chega_em timestamptz;

/** A mesma conta de src/lib/rota.ts: a rua dá voltas, a 20 km/h. null: falta um dos lados, ou é longe demais para estar certo. */
create function privado.minutos_ate(de double precision[], ate double precision[]) returns double precision
language sql immutable set search_path = '' as $$
  select case when km < 40 then km * 1.35 / 20 * 60 end
  from (select 111.2 * sqrt((ate[1] - de[1]) ^ 2 + ((ate[2] - de[2]) * cos(radians(de[1]))) ^ 2) as km) x
$$;

/** Onde fica a entrega. Sem o local exato, o meio das que a loja já fez no mesmo bairro. */
create function privado.lugar(p_id uuid) returns double precision[]
language sql stable security definer set search_path = '' as $$
  select coalesce(c.ponto, (select array[avg(l.ponto[1]), avg(l.ponto[2])] from privado.locais l
    where l.loja_id = p.empresa_id and l.bairro = privado.simples(p.destino_bairro) having count(*) > 0))
  from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id where p.id = p_id
$$;

/** p_ids na ordem das paradas, saindo agora de p_de. Depois de uma parada desconhecida, não dá para saber das outras. */
create function privado.prever(p_ids uuid[], p_de double precision[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  um uuid;
  aqui double precision[] := p_de;
  la double precision[];
  hora timestamptz := now();
begin
  foreach um in array coalesce(p_ids, '{}') loop
    la := privado.lugar(um);
    hora := hora + make_interval(secs => privado.minutos_ate(aqui, la) * 60);
    update public.pedidos set chega_em = privado.hora_redonda(hora) where id = um;
    hora := hora + interval '3 minutes'; -- achar a casa, entregar e receber
    aqui := la;
  end loop;
end $$;

/** Quem leva sem usar o app: conta de novo a cada entrega marcada, a partir dela. */
create function privado.prever_saida(p_saida uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ultima uuid := (select id from public.pedidos where saida = p_saida and status = 'coletado' and chegou_em is not null order by chegou_em desc, parada desc limit 1);
begin
  perform privado.prever(
    array(select id from public.pedidos where saida = p_saida and status = 'coletado' and chegou_em is null order by parada),
    case when ultima is not null then privado.lugar(ultima)
      else (select l.ponto from public.lojas l where l.id = (select empresa_id from public.pedidos where saida = p_saida limit 1)) end);
end $$;

/** Quem entrega pelo app: parte da última porta, ou da loja se acabou de pegar os pedidos. */
create function privado.prever_entregador(p_entregador uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  faltam uuid[] := array(select id from public.pedidos where entregador_id = p_entregador and status = 'coletado' order by parada nulls last, atualizado_em, numero);
  pegou public.pedidos;
  ultima uuid;
begin
  select * into pegou from public.pedidos where id = any (faltam) order by atualizado_em desc limit 1;
  if pegou.id is null then
    return;
  end if;
  ultima := (select id from public.pedidos where entregador_id = p_entregador and status in ('entregue', 'nao_entregue')
    and atualizado_em > pegou.atualizado_em order by atualizado_em desc limit 1);
  perform privado.prever(faltam, case when ultima is not null then privado.lugar(ultima)
    else (select ponto from public.lojas where id = pegou.empresa_id) end);
end $$;

create function privado.prever_ao_mudar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.entregador_id is not null then
    perform privado.prever_entregador(new.entregador_id);
  elsif new.status = 'coletado' then
    perform privado.prever(array[new.id], (select ponto from public.lojas where id = new.empresa_id));
  end if;
  return null;
end $$;
create trigger pedido_preve_chegada after update of status on public.pedidos
  for each row when (new.status <> old.status and 'coletado' in (new.status, old.status)) execute function privado.prever_ao_mudar();

/** A ordem que o app mostra para quem está com mais de uma entrega. Repetir a mesma ordem não muda a previsão. */
create function public.seguir_ordem(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  minhas public.pedidos[];
begin
  perform 1 from public.pedidos where entregador_id = auth.uid() and status = 'coletado' order by id for update;
  minhas := array(select p from public.pedidos p where entregador_id = auth.uid() and status = 'coletado' and id = any (p_ids) order by parada nulls last);
  if cardinality(minhas) = 0 or (not exists (select 1 from unnest(minhas) m where m.parada is null)
    and array(select m.id from unnest(minhas) m order by m.parada) = array(select x from unnest(p_ids) with ordinality u (x, i) where x in (select m.id from unnest(minhas) m) order by i)) then
    return;
  end if;
  update public.pedidos set parada = array_position(p_ids, id) where id in (select m.id from unnest(minhas) m);
  perform privado.prever_entregador(auth.uid());
end $$;

/**
 * O que combina na mesma viagem, para quem está vendo as entregas abertas. Só o tempo: onde cada pessoa mora aparece depois do aceite.
 * com: uma entrega que a pessoa já aceitou nesta loja e ainda não pegou.
 */
create function public.entregas_juntas() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  eu public.perfis;
  na_mao integer;
  usados uuid[] := '{}';
  resposta jsonb := '[]';
  par record;
begin
  select * into eu from public.perfis where id = auth.uid() and tipo = 'entregador' and situacao = 'aprovado';
  na_mao := (select count(*) from public.pedidos where entregador_id = eu.id and status in ('aceito', 'na_loja', 'coletado'));
  if eu.id is null or na_mao > 2 then
    return resposta;
  end if;
  for par in
    with perto as materialized (
      select x.*, privado.lugar(x.id) as la, l.ponto as loja
      from (
        select p.id, p.empresa_id, p.criado_em, false as minha from public.pedidos p
        where p.status = 'buscando' and p.trocado_de is distinct from eu.id and privado.pode_entregar(eu, p)
        order by p.atualizado_em limit 40
      ) x join public.lojas l on l.id = x.empresa_id and l.ponto is not null
      union all
      select p.id, p.empresa_id, p.criado_em, true, privado.lugar(p.id), l.ponto
      from public.pedidos p join public.lojas l on l.id = p.empresa_id and l.ponto is not null
      where p.entregador_id = eu.id and p.status in ('aceito', 'na_loja')
    ), idas as (
      select *, privado.minutos_ate(loja, la) as ida from perto
    )
    select a.id as a, b.id as b, a.minha, privado.minutos_ate(a.la, b.la) + b.ida - a.ida + 3 as mais,
      a.ida + privado.minutos_ate(a.la, b.la) + b.ida + 6 as total
    from idas a join idas b on b.empresa_id = a.empresa_id and b.id <> a.id and not b.minha
      and (a.minha or (a.criado_em, a.id) < (b.criado_em, b.id))
    -- O mesmo limite da sugestão da loja: não atrasa à toa quem espera há mais tempo.
    where privado.minutos_ate(a.la, b.la) + b.ida - a.ida + 3 <= 8
    order by a.minha desc, mais, a.criado_em
  loop
    continue when par.b = any (usados) or (not par.minha and (par.a = any (usados) or na_mao > 1));
    usados := usados || par.b || case when par.minha then null else par.a end;
    resposta := resposta || jsonb_build_array(jsonb_build_object(
      'ids', case when par.minha then jsonb_build_array(par.b) else jsonb_build_array(par.a, par.b) end,
      'com', case when par.minha then par.a end, 'minutos', ceil(par.total / 5) * 5));
  end loop;
  return resposta;
end $$;

/** As duas ou nenhuma: a pessoa decidiu pelo valor das duas. */
create function public.aceitar_juntos(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  um uuid;
begin
  if (select count(distinct x) from unnest(p_ids) x) not between 1 and 3 then
    raise exception 'Escolha até 3 entregas.';
  end if;
  for um in select distinct x from unnest(p_ids) x order by x loop
    perform public.aceitar_pedido(um);
  end loop;
exception when raise_exception then
  if sqlerrm = 'Essa entrega não está mais disponível.' then
    raise exception 'Uma destas entregas já foi com outra pessoa. Veja se a outra ainda serve para você.';
  end if;
  raise;
end $$;

-- As de sempre, agora com a previsão.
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
  perform privado.prever_saida(rota);
  return array(select x from unnest(p_ids) x where x <> all (feitos));
end $$;

create or replace function public.ver_rota(p_saida uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'loja_nome', min(p.loja_nome), 'loja_telefone', min(p.loja_telefone), 'quem', min(p.levado_por),
    'paradas', jsonb_agg(jsonb_build_object(
      'id', p.id, 'numero', p.numero, 'origem', p.origem, 'retirada', false, 'destino_bairro', p.destino_bairro, 'pagamento', p.pagamento, 'previsto_para', p.previsto_para,
      'chegou_em', p.chegou_em, 'chega_em', p.chega_em,
      'cliente', jsonb_build_object('nome', c.nome, 'valor_centavos', c.valor_centavos, 'troco_centavos', c.troco_centavos)
        -- Já entregue: não precisa mais do contato.
        || case when p.chegou_em is null then jsonb_build_object('telefone', c.telefone, 'endereco', c.endereco,
          'complemento', c.complemento, 'observacao', c.observacao, 'itens', c.itens, 'ponto', c.ponto) else '{}' end
    ) order by p.parada, p.numero))
  from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
  where p.saida = p_saida and p.status = 'coletado' and p.atualizado_em > now() - interval '12 hours'
  having count(*) > 0
$$;

create or replace function public.marcar_parada(p_saida uuid, p_id uuid, p_chegou boolean default true, p_ponto double precision[] default null) returns void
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
  perform privado.prever_saida(p_saida);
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
$$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.seguir_ordem, public.entregas_juntas, public.aceitar_juntos from public, anon, authenticated;
grant execute on function public.seguir_ordem, public.entregas_juntas, public.aceitar_juntos to authenticated;
