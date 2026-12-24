-- A fatura das lojas passa a ser paga e baixada sozinha, com a conta do Mercado Pago de quem opera o iziFood.
-- Usa as mesmas cobranças do Pix automático. Sem o segredo MP_ACCESS_TOKEN, a loja paga na chave Pix e avisa, como antes.

alter table privado.cobrancas_pix
  alter column pedido_id drop not null,
  add column fatura_id uuid references public.faturas (id) on delete cascade,
  add constraint cobrancas_pix_de_uma_coisa check (num_nonnulls(pedido_id, fatura_id) = 1);
create unique index cobrancas_pix_fatura_aberta on privado.cobrancas_pix (fatura_id) where situacao in ('criando', 'esperando');
create index on privado.cobrancas_pix (fatura_id);

-- Fatura aberta não impede a loja de trocar ou desligar a conta dela.
create or replace function privado.tem_cobranca_aberta(p_loja uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.cobrancas_pix
    where loja_id = p_loja and pedido_id is not null and situacao in ('criando', 'esperando'))
$$;

create function privado.avisar_admins(p_tipo text, p_titulo text, p_corpo text) returns void
language sql security definer set search_path = '' as $$
  insert into public.avisos (usuario_id, tipo, titulo, corpo)
  select id, p_tipo, p_titulo, p_corpo from privado.administradores
$$;

-- Mesma conversa de pedir_cobranca, para o dono pagar a fatura.
create function public.pedir_cobranca_fatura(p_fatura uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  fatura public.faturas;
  aberta privado.cobrancas_pix;
  criar boolean := false;
  conferir boolean := false;
begin
  select * into fatura from public.faturas
  where id = p_fatura and empresa_id in (select public.minhas_empresas('dono')) for update;
  if fatura.id is null then
    raise exception 'Fatura não encontrada.';
  end if;
  if fatura.paga_em is not null then
    return jsonb_build_object('situacao', 'paga');
  end if;

  select * into aberta from privado.cobrancas_pix c where c.fatura_id = fatura.id and c.situacao in ('criando', 'esperando');
  if aberta.id is null then
    -- Muitas tentativas no mesmo dia: algo está errado, e o Pix na chave continua valendo.
    if (select count(*) from privado.cobrancas_pix c
      where c.fatura_id = fatura.id and c.criada_em > now() - interval '1 day') >= 10 then
      return jsonb_build_object('situacao', 'manual');
    end if;
    insert into privado.cobrancas_pix (fatura_id, loja_id, mp_usuario, centavos)
    values (fatura.id, fatura.empresa_id, 'izifood', fatura.total_centavos)
    returning * into aberta;
    criar := true;
  elsif aberta.situacao = 'criando' then
    criar := aberta.conferida_em < now() - interval '30 seconds';
  else
    conferir := aberta.conferida_em < now() - interval '5 seconds';
  end if;
  if criar or conferir then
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
    'fechar', case when f.id is not null then f.paga_em is not null else not privado.falta_pagar_pix(p) end,
    'devolver', f.id is null and p.status = 'cancelado')
  from privado.cobrancas_pix c
  left join public.pedidos p on p.id = c.pedido_id
  left join public.faturas f on f.id = c.fatura_id
  where c.id = p_id or c.mp_id = p_mp_id
$$;

create or replace function public.mp_resultado(
  p_id uuid, p_situacao text, p_mp_id text default null, p_codigo text default null, p_vence_em timestamptz default null
) returns void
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
    or c.situacao in ('vencida', 'cancelada') and p_situacao not in ('paga', 'devolvida') then
    return;
  end if;
  update privado.cobrancas_pix set situacao = p_situacao, mp_id = coalesce(p_mp_id, mp_id),
    codigo = case when p_situacao = 'esperando' then coalesce(p_codigo, codigo) end,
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
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Devolva o Pix do pedido nº ' || pedido.numero,
      'O Mercado Pago não deixou devolver ' || valor || '. Pode faltar saldo. Devolva pelo app do Mercado Pago.', pedido.id, 'dono');
  elsif p_situacao = 'paga' then
    if pedido.origem = 'balcao' and pedido.pago_em is not null then
      -- Quem atendeu já tinha recebido de outro jeito. Não dá para saber qual dos dois devolver.
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ' pago duas vezes',
        'Caiu também um Pix de ' || valor || '. Devolva pelo app do Mercado Pago.', pedido.id);
      return;
    end if;
    update public.pedidos set pix_automatico = true,
      pix_confirmado_em = case when privado.falta_pagar_pix(pedido) then now() else pix_confirmado_em end,
      pago_em = case when origem = 'balcao' and status <> 'cancelado' then now() else pago_em end,
      pagamento = case when status <> 'cancelado' then 'pix' else pagamento end, atualizado_em = now()
    where id = pedido.id;
    if privado.falta_pagar_pix(pedido) then
      perform privado.registrar(pedido.id, 'pix_confirmado');
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pix recebido: ' || valor,
        'Pedido nº ' || pedido.numero || case when pedido.origem = 'balcao' then ', do balcão.'
          when pedido.agendado_para is not null and pedido.lembrado_em is null then ', com hora marcada.'
          else '. Já pode preparar.' end, pedido.id);
    end if;
  end if;
end $$;

-- O Mercado Pago recusou a conta do iziFood. As lojas ainda pagam na chave Pix. Um aviso por dia basta.
create function public.mp_fatura_recusada() returns void
language sql security definer set search_path = '' as $$
  select privado.avisar_admins('fatura_recusada', 'O Pix automático das faturas parou',
    'O Mercado Pago recusou a sua conta. Confira o MP_ACCESS_TOKEN no Supabase e se a conta tem chave Pix.')
  where not exists (select 1 from public.avisos where tipo = 'fatura_recusada' and criado_em > now() - interval '1 day')
$$;

-- Confirmada à mão com um código aberto: fecha o código, para a loja não pagar de novo.
create function privado.acertar_pix_fatura() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c uuid := (select id from privado.cobrancas_pix where fatura_id = new.id and situacao in ('criando', 'esperando'));
begin
  if c is not null then
    perform privado.chamar_pix(jsonb_build_object('cobrancas', jsonb_build_array(c)));
  end if;
  return null;
end $$;
create trigger fatura_acerta_pix after update of paga_em on public.faturas
  for each row when (new.paga_em is not null and old.paga_em is null) execute function privado.acertar_pix_fatura();

create or replace function privado.conferir_cobrancas() returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids jsonb;
begin
  -- Nunca virou código, então ninguém pagou.
  update privado.cobrancas_pix set situacao = 'cancelada'
  where situacao = 'criando' and mp_id is null and conferida_em < now() - interval '5 minutes';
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

-- ------------------------------------------------------------------- fechar e lembrar

-- Uma vez por dia, de manhã. Antes a fatura só fechava quando alguém abria a cobrança.
create function privado.cuidar_das_faturas() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.fechar_faturas();
  perform privado.avisar_equipe(f.empresa_id, 'fatura', m.titulo,
    'R$ ' || replace(to_char(f.total_centavos / 100.0, 'FM999999990.00'), '.', ',') || '. ' || m.corpo, null, 'dono')
  from public.faturas f
  cross join privado.cobranca c
  cross join lateral (select privado.hoje() - f.vence_em as atraso) d
  cross join lateral (select
    case
      when d.atraso = c.tolerancia_dias + 1 then 'Seu catálogo fechou'
      when d.atraso = c.tolerancia_dias then 'Último dia para pagar a fatura'
      when d.atraso = 0 then 'A fatura do iziFood vence hoje'
      when d.atraso = -3 then 'A fatura do iziFood vence em 3 dias'
    end as titulo,
    case
      when d.atraso = c.tolerancia_dias + 1 then 'Pague a fatura em Loja, Plano e faturas, e ele abre de novo.'
      when d.atraso = c.tolerancia_dias then 'Amanhã o catálogo fecha até o pagamento. Pague em Loja, Plano e faturas.'
      else 'Pague com Pix em Loja, Plano e faturas.'
    end as corpo) m
  where f.paga_em is null and f.informada_em is null and m.titulo is not null;
end $$;
select cron.schedule('cuidar-das-faturas', '7 12 * * *', 'select privado.cuidar_das_faturas()'); -- 9h07 em Brasília

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.pedir_cobranca_fatura, public.mp_fatura_recusada from public, anon, authenticated;
grant execute on function public.pedir_cobranca_fatura to authenticated;
grant execute on function public.mp_fatura_recusada to service_role;
