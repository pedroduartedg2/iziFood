-- Pedido com hora marcada, cartão fidelidade e planilha de vendas.

-- ------------------------------------------------------------- hora marcada

-- Só funciona com horário automático: sem ele não dá para saber quando a loja atende.
alter table public.lojas add column agenda boolean not null default false;
grant insert (agenda), update (agenda) on public.lojas to authenticated;

alter table public.pedidos add column agendado_para timestamptz, add column lembrado_em timestamptz;
create index pedidos_a_lembrar on public.pedidos (agendado_para) where status = 'recebido' and lembrado_em is null;

-- Horários que ainda dá para marcar, de meia em meia hora, por 7 dias, no fuso da loja.
create function privado.vagas(loja public.lojas, dono public.perfis, momento timestamptz default now()) returns setof timestamp
language plpgsql stable set search_path = '' as $$
declare
  local timestamp := momento at time zone privado.fuso(dono.uf);
  dia date;
  faixa jsonb;
  abre timestamp;
  fecha timestamp;
begin
  if not loja.agenda or not loja.aberta or loja.horarios is null or dono.situacao <> 'aprovado'
    or privado.em_atraso(loja.id) then
    return;
  end if;
  for i in -1..6 loop -- desde ontem, por causa de quem fecha depois da meia-noite
    dia := local::date + i;
    faixa := loja.horarios -> extract(dow from dia)::int;
    continue when faixa ->> 'abre' is null;
    abre := dia + (faixa ->> 'abre')::time;
    fecha := dia + (faixa ->> 'fecha')::time;
    if fecha <= abre then
      fecha := fecha + interval '1 day';
    end if;
    -- A cozinha precisa de meia hora depois de abrir. Arredonda para hora cheia ou meia.
    abre := abre + interval '30 minutes';
    abre := date_trunc('hour', abre) + interval '30 minutes' * ceil(extract(minute from abre) / 30);
    return query select v from generate_series(abre, fecha - interval '1 minute', interval '30 minutes') v
      where v >= local + interval '1 hour';
  end loop;
end $$;

create function public.horarios_para_marcar(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('dia', dia, 'horas', horas) order by dia), '[]')
  from (
    select v::date as dia, jsonb_agg(distinct to_char(v, 'HH24:MI')) as horas
    from public.lojas l join public.perfis p on p.id = l.id, privado.vagas(l, p) v
    where l.slug = p_slug
    group by 1
  ) x
$$;

-- O app avisa a loja 50 minutos antes, para ninguém esquecer o pedido.
create function privado.lembrar_agendados(momento timestamptz default now()) returns void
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
      || case when pedido.confirmado_em is not null and pedido.pagamento = 'pix' and pedido.pix_confirmado_em is null
        then '. O Pix ainda não foi confirmado.' else '.' end);
  end loop;
end $$;

-- A loja não quer esperar o lembrete. Vale para todos os aparelhos dela, inclusive o que imprime.
create function public.preparar_agora(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pedidos set lembrado_em = now()
  where id = p_id and empresa_id in (select public.minhas_empresas()) and status = 'recebido'
    and confirmado_em is not null and agendado_para is not null and lembrado_em is null;
  if not found then
    raise exception 'Este pedido já foi atualizado.';
  end if;
end $$;

create extension if not exists pg_cron;
select cron.schedule('lembrar-agendados', '*/5 * * * *', 'select privado.lembrar_agendados()');
select cron.schedule('limpar-registros', '17 6 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

-- --------------------------------------------------------- cartão fidelidade

alter table public.lojas
  add column fidelidade_pedidos smallint check (fidelidade_pedidos between 2 and 50),
  add column fidelidade_porcento smallint check (fidelidade_porcento between 1 and 90),
  add column fidelidade_desde timestamptz,
  add constraint lojas_fidelidade check (num_nulls(fidelidade_pedidos, fidelidade_porcento, fidelidade_desde) in (0, 3));

-- O prêmio é um cupom de uso único, ligado ao pedido que completou o cartão.
alter table public.cupons add column pedido_id uuid unique references public.pedidos (id) on delete cascade;
-- A posição deste pedido no cartão: 1, 2, 3...
alter table public.pedidos_cliente add column selo smallint;
create index pedidos_cliente_telefone on public.pedidos_cliente (telefone);

create function public.salvar_fidelidade(p_empresa_id uuid, p_pedidos integer, p_porcento integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if p_pedidos is null then
    update public.lojas set fidelidade_pedidos = null, fidelidade_porcento = null, fidelidade_desde = null where id = p_empresa_id;
    return;
  end if;
  if p_pedidos not between 2 and 50 then
    raise exception 'Escolha de 2 a 50 pedidos.';
  end if;
  if p_porcento is null or p_porcento not between 1 and 90 then
    raise exception 'Escolha um desconto de 1%% a 90%%.';
  end if;
  update public.lojas set fidelidade_pedidos = p_pedidos, fidelidade_porcento = p_porcento,
    fidelidade_desde = coalesce(fidelidade_desde, now())
  where id = p_empresa_id;
end $$;

-- Conta pelo celular de quem pediu, só pedidos do link que foram entregues.
create function privado.contar_selo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  loja public.lojas;
  fone text := (select telefone from public.pedidos_cliente where pedido_id = new.id);
  este integer;
begin
  select * into loja from public.lojas where id = new.empresa_id;
  if loja.fidelidade_pedidos is null or fone is null then
    return null;
  end if;
  -- Dois pedidos da mesma pessoa entregues juntos contam um por vez.
  perform pg_advisory_xact_lock(hashtextextended(loja.id::text || fone, 0));
  select case when exists (select 1 from public.cupons where pedido_id = p.id) then 0 else c.selo end into este
  from public.pedidos_cliente c join public.pedidos p on p.id = c.pedido_id
  where c.telefone = fone and c.selo is not null and p.empresa_id = loja.id and p.atualizado_em >= loja.fidelidade_desde
  order by p.atualizado_em desc, p.numero desc limit 1;
  este := coalesce(este, 0) + 1;
  update public.pedidos_cliente set selo = este where pedido_id = new.id;
  if este >= loja.fidelidade_pedidos then
    insert into public.cupons (loja_id, codigo, tipo, valor, limite, valido_ate, pedido_id)
    values (loja.id, 'FIEL' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8)), 'porcento', loja.fidelidade_porcento, 1,
      current_date + 60, new.id);
  end if;
  return null;
end $$;
create trigger pedido_conta_selo after update of status on public.pedidos
  for each row when (new.status = 'entregue' and old.status <> 'entregue' and new.origem = 'catalogo')
  execute function privado.contar_selo();

-- Os prêmios ficam fora da lista de cupons que a loja divulga.
create or replace function public.cupons_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return (
    select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
      'usos', privado.usos_do_cupom(c.id), 'vale', (privado.cupom_valido(c.loja_id, c.codigo)).id is not null
    ) order by c.criado_em desc), '[]')
    from public.cupons c where c.loja_id = p_empresa_id and c.pedido_id is null
  );
end $$;

-- ------------------------------------------------------------------ planilha

-- O que foi entregue no mês, para a loja passar ao contador. Sem nome nem contato de quem pediu.
create function public.planilha_vendas(p_empresa_id uuid, p_mes date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = p_empresa_id);
  inicio timestamp := date_trunc('month', p_mes::timestamp);
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'numero', p.numero, 'quando', to_char(p.atualizado_em at time zone tz, 'YYYY-MM-DD"T"HH24:MI'),
      'origem', p.origem, 'retirada', p.retirada, 'pagamento', p.pagamento,
      'total', c.valor_centavos, 'taxa', p.taxa_centavos, 'desconto', c.desconto_centavos, 'comissao', coalesce(k.valor_centavos, 0)
    ) order by p.atualizado_em, p.numero), '[]')
    from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    left join privado.comissoes k on k.pedido_id = p.id
    where p.empresa_id = p_empresa_id and p.status = 'entregue'
      and p.atualizado_em >= inicio at time zone tz and p.atualizado_em < (inicio + interval '1 month') at time zone tz
  );
end $$;

-- ------------------------------------------------- funções que já existiam

-- Mesmas regras de antes, agora com hora marcada.
drop function public.pedir;
create function public.pedir(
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

  -- O preço sai sempre do cadastro. Tamanho ou adicional que não existe deixa o preço nulo e derruba a linha.
  select jsonb_agg(to_jsonb(l)) into linhas from (
    select x.id as produto_id, x.nome, i.quantidade, nullif(trim(i.observacao), '') as observacao,
      nullif(concat_ws(', ', i.tamanho, nullif(array_to_string(i.adicionais, ', '), '')), '') as opcoes,
      case
        when jsonb_array_length(x.tamanhos) = 0 and i.tamanho is null then x.preco_centavos
        else (select (t ->> 'preco_centavos')::int from jsonb_array_elements(x.tamanhos) t where t ->> 'nome' = i.tamanho)
      end + extra.preco as preco
    from jsonb_to_recordset(p_itens)
      as i (produto_id uuid, quantidade integer, observacao text, tamanho text, adicionais text[])
    join public.produtos x on x.id = i.produto_id and x.loja_id = loja.id and x.disponivel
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

create or replace function public.acompanhar(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', p.numero, 'status', p.status, 'confirmado', p.confirmado_em is not null, 'pronto', p.pronto,
    'criado_em', p.criado_em, 'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone, 'loja_slug', l.slug,
    'entregador_nome', split_part(p.entregador_nome, ' ', 1), 'entregador_veiculo', p.entregador_veiculo,
    -- A foto só aparece enquanto a pessoa está com o pedido.
    'entregador_foto', case when p.status in ('aceito', 'na_loja', 'coletado')
      then (select foto from public.contas where id = p.entregador_id) end,
    'retirada', p.retirada, 'loja_endereco', case when p.retirada then p.loja_endereco end,
    'cupom', c.cupom, 'desconto_centavos', c.desconto_centavos, 'nota', c.nota, 'comentario', c.comentario,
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
      then jsonb_build_object('chave', l.chave_pix, 'nome', d.nome, 'cidade', d.cidade) end,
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

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo,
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

create or replace function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', 'Pedido cancelado', 'corpo', case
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
        'corpo', split_part(agora.entregador_nome, ' ', 1) || ' está indo até você.')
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

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.horarios_para_marcar, public.salvar_fidelidade, public.planilha_vendas, public.pedir, public.preparar_agora
from public, anon, authenticated;
grant execute on function public.salvar_fidelidade, public.planilha_vendas, public.preparar_agora to authenticated;
grant execute on function public.pedir, public.horarios_para_marcar to anon, authenticated;
