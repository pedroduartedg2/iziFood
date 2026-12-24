-- Acerto do dinheiro entre entregador e loja, e avaliação separada da loja e de quem entregou.

create function privado.reais(centavos integer) returns text
language sql immutable set search_path = '' as $$
  select 'R$ ' || replace(to_char(centavos / 100.0, 'FM999999990.00'), '.', ',')
$$;

-- ------------------------------------------------------------- acerto do dinheiro
-- Pedido pago em dinheiro: quem entrega fica com a própria taxa e devolve o resto à loja.
-- A entrega termina para o cliente, mas a taxa só entra nos ganhos quando a loja confirma.
alter table public.pedidos
  add column troco_da_loja boolean, -- null: não tinha troco para levar
  add column devolver_centavos integer check (devolver_centavos > 0), -- null: nada para acertar
  add column devolvido_em timestamptz, -- quem entregou disse que devolveu
  add column contestado_em timestamptz, -- a loja disse que não recebeu
  add column acertado_em timestamptz,
  add check (devolver_centavos is not null or (devolvido_em is null and contestado_em is null and acertado_em is null));
create index pedidos_a_acertar on public.pedidos (entregador_id, empresa_id)
  where devolver_centavos is not null and acertado_em is null;

drop function public.avancar_entrega(uuid, public.status_pedido);
create function public.avancar_entrega(p_id uuid, p_status public.status_pedido, p_troco_da_loja boolean default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  anterior public.status_pedido := case p_status
    when 'na_loja' then 'aceito'
    when 'coletado' then 'na_loja'
    when 'entregue' then 'coletado'
    when 'nao_entregue' then 'coletado'
  end;
  pedido public.pedidos;
  cliente public.pedidos_cliente;
  troco integer;
  volta text := '';
begin
  update public.pedidos set status = p_status, atualizado_em = now()
  where id = p_id and entregador_id = auth.uid() and status = anterior
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Esta entrega já foi atualizada.';
  end if;
  if pedido.pagamento = 'dinheiro' and p_status <> 'na_loja' then
    select * into cliente from public.pedidos_cliente where pedido_id = pedido.id;
    troco := greatest(coalesce(cliente.troco_centavos, 0) - cliente.valor_centavos, 0);
    if p_status = 'coletado' and troco > 0 then
      -- Sem resposta, vale o mais comum: a loja manda o troco.
      update public.pedidos set troco_da_loja = coalesce(p_troco_da_loja, true) where id = pedido.id returning * into pedido;
      volta := case when pedido.troco_da_loja then ' Levou ' || privado.reais(troco) || ' de troco da loja.'
        else ' Vai usar o próprio dinheiro para o troco.' end;
    elsif p_status in ('entregue', 'nao_entregue') then
      -- O troco da loja volta sempre: na mão do cliente virou nota maior, e sem entrega nem saiu do bolso.
      update public.pedidos set devolver_centavos = nullif(greatest(
        case when pedido.troco_da_loja then troco else 0 end
        + case when p_status = 'entregue' then cliente.valor_centavos - taxa_centavos else 0 end, 0), 0)
      where id = pedido.id returning * into pedido;
      volta := coalesce(' Vai voltar com ' || privado.reais(pedido.devolver_centavos) || '.', '');
    end if;
  end if;
  perform privado.registrar(pedido.id, p_status::text);
  perform privado.avisar(pedido.empresa_id, pedido, p_status::text,
    case p_status
      when 'na_loja' then pedido.entregador_nome || ' chegou para coletar'
      when 'coletado' then 'Pedido saiu para entrega'
      when 'entregue' then 'Pedido entregue'
      else 'Entrega não realizada'
    end,
    'Pedido nº ' || pedido.numero || case p_status
      when 'na_loja' then ': pode entregar o pacote.'
      when 'coletado' then ': ' || pedido.entregador_nome || ' está indo até o cliente.'
      when 'entregue' then ': ' || pedido.entregador_nome || ' concluiu a entrega.'
      else ': fale com ' || pedido.entregador_nome || ' para combinar a devolução.'
    end || volta);
end $$;

-- O que impede de aceitar entrega de outra loja: dinheiro na mão, ou devolução que a loja não reconhece.
create function privado.falta_acertar(quem uuid, exceto uuid) returns text
language sql stable security definer set search_path = '' as $$
  select 'Antes de pegar entrega de outra loja, devolva ' || privado.reais(sum(devolver_centavos)::int) || ' na ' || min(loja_nome) || '.'
  from public.pedidos
  where entregador_id = quem and empresa_id <> exceto and devolver_centavos is not null and acertado_em is null
    and (devolvido_em is null or contestado_em is not null)
  group by empresa_id
  limit 1
$$;

create or replace function public.aceitar_pedido(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
  pedido public.pedidos;
  falta text;
begin
  -- Dois aceites ao mesmo tempo: o segundo espera a trava, reavalia o where e não encontra nada.
  update public.pedidos p set
    status = 'aceito', entregador_id = eu.id, entregador_nome = eu.nome,
    entregador_telefone = eu.telefone, entregador_veiculo = eu.veiculo, entregador_placa = eu.placa,
    entregador_nota = (select case when n.total >= 5 then n.media end from privado.nota_do_entregador(eu.id) n),
    atualizado_em = now()
  where id = p_id and status = 'buscando' and (
    (not so_fixos and cidade_chave = eu.cidade_chave)
    or exists (select 1 from public.entregadores_fixos f where f.empresa_id = p.empresa_id and f.entregador_id = eu.id)
  )
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Essa entrega não está mais disponível.';
  end if;
  falta := privado.falta_acertar(eu.id, pedido.empresa_id);
  if falta is not null then
    raise exception '%', falta;
  end if;
  perform privado.registrar(pedido.id, 'aceito');
  perform privado.avisar(pedido.empresa_id, pedido, 'aceito', eu.nome || ' aceitou a entrega',
    'Pedido nº ' || pedido.numero || ': está a caminho da loja.');
end $$;

create function public.devolvi_dinheiro(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
  loja record;
begin
  for loja in
    with feitos as (
      update public.pedidos set devolvido_em = now()
      where id = any (p_ids) and entregador_id = eu.id and devolver_centavos is not null
        and devolvido_em is null and acertado_em is null
      returning id, empresa_id, devolver_centavos
    )
    select empresa_id, sum(devolver_centavos)::int as total, min(id::text)::uuid as pedido from feitos group by 1
  loop
    perform privado.avisar_equipe(loja.empresa_id, 'acerto', eu.nome || ' devolveu ' || privado.reais(loja.total) || '?',
      'Confira o dinheiro e confirme em Pedidos.', loja.pedido);
  end loop;
  if not found then
    raise exception 'Este acerto já foi atualizado.';
  end if;
end $$;

create function public.recebi_dinheiro(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  quem record;
begin
  for quem in
    with feitos as (
      update public.pedidos set acertado_em = now(), contestado_em = null
      where id = any (p_ids) and empresa_id in (select public.minhas_empresas())
        and devolver_centavos is not null and acertado_em is null
      returning id, entregador_id, loja_nome, devolver_centavos
    )
    select entregador_id, loja_nome, sum(devolver_centavos)::int as total, min(id::text)::uuid as pedido
    from feitos group by 1, 2
  loop
    insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
    values (quem.entregador_id, quem.pedido, 'acerto', 'Acerto fechado',
      quem.loja_nome || ' recebeu ' || privado.reais(quem.total) || '. Sua taxa já está nos ganhos.');
  end loop;
  if not found then
    raise exception 'Este acerto já foi atualizado.';
  end if;
end $$;

create function public.nao_recebi_dinheiro(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  quem record;
begin
  for quem in
    with feitos as (
      update public.pedidos set contestado_em = now()
      where id = any (p_ids) and empresa_id in (select public.minhas_empresas())
        and devolvido_em is not null and contestado_em is null and acertado_em is null
      returning id, entregador_id, entregador_nome, loja_nome, devolver_centavos
    )
    select entregador_id, entregador_nome, loja_nome, sum(devolver_centavos)::int as total, min(id::text)::uuid as pedido
    from feitos group by 1, 2, 3
  loop
    insert into public.avisos (usuario_id, pedido_id, tipo, titulo, corpo)
    values (quem.entregador_id, quem.pedido, 'acerto', quem.loja_nome || ' não recebeu ' || privado.reais(quem.total),
      'Fale com a loja para resolver.');
    insert into public.avisos (usuario_id, tipo, titulo, corpo)
    select a.id, 'acerto', 'Dinheiro não devolvido: ' || privado.reais(quem.total),
      quem.loja_nome || ' diz que não recebeu de ' || quem.entregador_nome || '. Veja em Entregadores.'
    from privado.administradores a;
  end loop;
  if not found then
    raise exception 'Este acerto já foi atualizado.';
  end if;
end $$;

-- Quem opera o iziFood vê o que a loja contestou e o que está parado há mais de 3 horas.
create function public.admin_acertos() returns table (
  id uuid, numero bigint, loja_nome text, loja_telefone text, entregador_nome text, entregador_telefone text,
  devolver_centavos integer, entregue_em timestamptz, devolvido_em timestamptz, contestado_em timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return query
    select p.id, p.numero, p.loja_nome, p.loja_telefone, p.entregador_nome, p.entregador_telefone,
      p.devolver_centavos, p.atualizado_em, p.devolvido_em, p.contestado_em
    from public.pedidos p
    where p.devolver_centavos is not null and p.acertado_em is null
      and (p.contestado_em is not null or p.atualizado_em < now() - interval '3 hours')
    order by p.contestado_em nulls last, p.atualizado_em
    limit 200;
end $$;

create function public.admin_encerrar_acerto(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pedido public.pedidos;
begin
  perform privado.exigir_admin();
  update public.pedidos set acertado_em = now()
  where id = p_id and devolver_centavos is not null and acertado_em is null
  returning * into pedido;
  if pedido.id is null then
    raise exception 'Este acerto já foi atualizado.';
  end if;
  perform privado.avisar(x, pedido, 'acerto', 'Acerto encerrado',
    'O iziFood encerrou o acerto de ' || privado.reais(pedido.devolver_centavos) || ' do pedido nº ' || pedido.numero || '.')
  from unnest(array[pedido.empresa_id, pedido.entregador_id]) x;
end $$;

create or replace function privado.ganhos(quem uuid, p_periodo text, momento timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = quem);
  hoje date := (momento at time zone tz)::date;
  inicio date := case p_periodo when 'hoje' then hoje when 'semana' then hoje - 6 when 'mes' then date_trunc('month', hoje)::date end;
begin
  if inicio is null then
    raise exception 'Período inválido.';
  end if;
  return (
    with feitas as (
      select (atualizado_em at time zone tz)::date as dia, sum(taxa_centavos) as total, count(*) as pedidos
      from public.pedidos
      where entregador_id = quem and status = 'entregue' and (devolver_centavos is null or acertado_em is not null)
        and atualizado_em >= inicio::timestamp at time zone tz and atualizado_em <= momento
      group by 1
    )
    select jsonb_build_object(
      'total', coalesce(sum(f.total), 0), 'pedidos', coalesce(sum(f.pedidos), 0),
      'dias', jsonb_agg(jsonb_build_object('dia', d::date, 'total', coalesce(f.total, 0), 'pedidos', coalesce(f.pedidos, 0)) order by d)
    )
    from generate_series(inicio::timestamp, hoje::timestamp, interval '1 day') d left join feitas f on f.dia = d::date
  );
end $$;
create or replace function privado.impede_exclusao(quem uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from privado.administradores where id = quem)
      and (select count(*) from privado.administradores) = 1
      then 'Só a sua conta administra o iziFood. Libere outra antes de excluir esta.'
    when exists (select 1 from public.pedidos where entregador_id = quem and status in ('aceito', 'na_loja', 'coletado'))
      then 'Você tem uma entrega em andamento. Termine antes de excluir a conta.'
    when exists (select 1 from public.pedidos where entregador_id = quem and devolver_centavos is not null and acertado_em is null)
      then 'Você tem dinheiro para acertar com uma loja. Resolva antes de excluir a conta.'
    when exists (select 1 from public.pedidos where empresa_id in (select privado.lojas_so_de(quem))
      and devolver_centavos is not null and acertado_em is null)
      then 'Sua loja tem dinheiro para receber de entregador. Feche o acerto antes de excluir a conta.'
    else (
      select 'A loja ' || p.loja_nome || ' tem pedido em andamento. Termine ou cancele antes de excluir a conta.'
      from public.pedidos p
      where p.empresa_id in (select privado.lojas_so_de(quem))
        and p.status not in ('entregue', 'nao_entregue', 'cancelado')
      limit 1
    )
  end
$$;

-- ------------------------------------------------------------- avaliação da loja e da entrega
alter table public.pedidos_cliente add column nota_entrega smallint check (nota_entrega between 1 and 5);
-- A média de quem leva, como estava no aceite. Loja e cliente veem no pedido.
alter table public.pedidos add column entregador_nota numeric(2, 1);

drop function public.avaliar_pedido(uuid, integer, text);
create function public.avaliar_pedido(p_token uuid, p_nota integer, p_comentario text default null, p_nota_entrega integer default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_nota is null or p_nota not between 1 and 5 or p_nota_entrega not between 1 and 5 then
    raise exception 'Escolha de 1 a 5 estrelas.';
  end if;
  update public.pedidos_cliente c
  set nota = p_nota, comentario = nullif(left(trim(p_comentario), 300), ''), avaliado_em = now(),
    nota_entrega = case when p.entregador_id is not null then p_nota_entrega end
  from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
  where k.token = p_token and c.pedido_id = p.id and p.status = 'entregue'
    and p.atualizado_em > now() - interval '30 days';
  if not found then
    raise exception 'Este pedido não pode mais ser avaliado.';
  end if;
end $$;

create function privado.nota_da_loja(p_loja uuid) returns table (media numeric, total integer)
language sql stable security definer set search_path = '' as $$
  select round(avg(c.nota), 1), count(*)::int
  from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
  where p.empresa_id = p_loja and c.nota is not null
$$;
create function privado.nota_do_entregador(p_quem uuid) returns table (media numeric, total integer)
language sql stable security definer set search_path = '' as $$
  select round(avg(c.nota_entrega), 1), count(*)::int
  from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
  where p.entregador_id = p_quem and c.nota_entrega is not null
$$;
-- Com menos de 5 notas a média engana, e dá para adivinhar quem deu.
create function privado.nota_publica(media numeric, total integer) returns jsonb
language sql immutable set search_path = '' as $$
  select case when total >= 5 then jsonb_build_object('media', media, 'total', total) end
$$;

create function public.minha_nota() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  eu public.perfis := privado.perfil_atual('entregador');
begin
  return (select jsonb_build_object('total', n.total, 'media', case when n.total >= 5 then n.media end)
    from privado.nota_do_entregador(eu.id) n);
end $$;

create or replace function public.avaliacoes_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return (
    with notas as (
      select p.numero, c.nota, c.nota_entrega, c.comentario, c.avaliado_em
      from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
      where p.empresa_id = p_empresa_id and c.nota is not null
    )
    select jsonb_build_object(
      'media', (select round(avg(nota), 1) from notas),
      'total', (select count(*) from notas),
      'ultimas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.avaliado_em desc), '[]')
        from (select * from notas order by avaliado_em desc limit 20) x)
    )
  );
end $$;

drop function public.listar_lojas();
create function public.listar_lojas() returns table (
  slug text, nome text, descricao text, categoria text, cidade text, uf text, cidade_chave text,
  taxa_centavos integer, taxa_varia boolean, aberta boolean, abre text, foto text, avaliacao jsonb
)
language sql stable security definer set search_path = '' as $$
  select l.slug, p.nome, l.descricao, l.categoria, p.cidade, p.uf, p.cidade_chave,
    coalesce((select min((b ->> 'preco_centavos')::int) from jsonb_array_elements(l.bairros) b), l.taxa_centavos),
    (select count(distinct b ->> 'preco_centavos') > 1 from jsonb_array_elements(l.bairros) b),
    a.aberta, privado.proxima_abertura(l, p),
    coalesce(l.logo, (select x.foto from public.produtos x
      where x.loja_id = l.id and x.disponivel and x.foto is not null order by x.criado_em limit 1)),
    (select privado.nota_publica(n.media, n.total) from privado.nota_da_loja(l.id) n)
  from public.lojas l
  join public.perfis p on p.id = l.id
  cross join lateral (select privado.aberta_agora(l, p) as aberta) a
  where p.situacao = 'aprovado'
    and exists (select 1 from public.produtos x where x.loja_id = l.id and x.disponivel)
  order by a.aberta desc, p.nome
$$;
create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'minimo_centavos', l.minimo_centavos, 'horarios', l.horarios, 'aceita_pix', l.chave_pix is not null,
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

drop function public.admin_perfis();
create function public.admin_perfis() returns table (
  id uuid, tipo public.tipo_perfil, situacao text, nome text, telefone text, cidade text, uf text,
  endereco text, veiculo text, placa text, criado_em timestamptz, loja_slug text, vinculos text[],
  mensalidade_centavos integer, comissao_bps integer, preco_proprio boolean, pendencia text,
  nota numeric, avaliacoes integer
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return query
    select p.id, p.tipo, p.situacao, p.nome, p.telefone, p.cidade, p.uf, p.endereco, p.veiculo, p.placa,
      p.criado_em, l.slug,
      -- Outras unidades do mesmo dono, ou lojas em que o entregador é fixo.
      case p.tipo when 'empresa' then array(
        select distinct o.nome from public.equipe e
        join public.equipe e2 on e2.usuario_id = e.usuario_id and e2.papel = 'dono' and e2.empresa_id <> p.id
        join public.perfis o on o.id = e2.empresa_id
        where e.empresa_id = p.id and e.papel = 'dono'
      ) else array(
        select o.nome from public.entregadores_fixos f join public.perfis o on o.id = f.empresa_id
        where f.entregador_id = p.id order by o.nome
      ) end,
      v.mensalidade, v.comissao,
      coalesce((select x.mensalidade_centavos is not null or x.comissao_bps is not null
        from privado.precos x where x.empresa_id = p.id order by x.id desc limit 1), false),
      privado.pendencia_entregador(p.id), n.media, n.total
    from public.perfis p
    left join public.lojas l on l.id = p.id
    cross join lateral privado.preco(p.id, now()) v
    cross join lateral (
      select * from privado.nota_da_loja(p.id) where p.tipo = 'empresa'
      union all select * from privado.nota_do_entregador(p.id) where p.tipo = 'entregador'
    ) n
    where p.situacao <> 'encerrado'
    order by p.criado_em desc
    limit 500;
end $$;

revoke execute on function privado.reais, privado.falta_acertar, privado.nota_da_loja, privado.nota_do_entregador, privado.nota_publica
  from public, anon, authenticated;
revoke execute on function public.avancar_entrega, public.devolvi_dinheiro, public.recebi_dinheiro, public.nao_recebi_dinheiro,
  public.admin_acertos, public.admin_encerrar_acerto, public.avaliar_pedido, public.minha_nota, public.listar_lojas, public.admin_perfis
  from public, anon, authenticated;
grant execute on function public.avancar_entrega, public.devolvi_dinheiro, public.recebi_dinheiro, public.nao_recebi_dinheiro,
  public.admin_acertos, public.admin_encerrar_acerto, public.minha_nota, public.admin_perfis to authenticated;
grant execute on function public.avaliar_pedido, public.listar_lojas to anon, authenticated;
