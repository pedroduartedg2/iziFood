-- Plano anual: 12 meses pagos de uma vez. Ele não se renova sozinho: avisa antes, e ao vencer a loja para de receber pedidos.
-- Cada período é uma fatura com anual_de e anual_ate. Assim o Pix automático, a conferência e o recibo são os mesmos.

alter table public.faturas add column anual_de date, add column anual_ate date,
  add constraint faturas_anual check ((anual_de is null) = (anual_ate is null) and anual_ate >= anual_de - 1);
alter table public.faturas drop constraint faturas_empresa_id_mes_key;
create unique index faturas_do_mes on public.faturas (empresa_id, mes) where anual_de is null;
create unique index faturas_anual_aberta on public.faturas (empresa_id) where anual_de is not null and paga_em is null;
create index faturas_empresa on public.faturas (empresa_id);

alter table privado.cobranca add column anual_centavos integer not null default 149900 check (anual_centavos between 0 and 10000000); -- 0: não oferece
alter table privado.contratos
  add column anual_centavos integer check (anual_centavos between 0 and 10000000), -- renovação combinada. null: o valor padrão
  add column mensal_desde date; -- saiu do anual e voltou a pagar por mês

-- O último período pago. Vazio se a loja paga por mês. Período encerrado antes de começar tem anual_ate = anual_de - 1 e não conta.
create function privado.plano_anual(empresa uuid) returns public.faturas
language sql stable security definer set search_path = '' as $$
  select f.* from public.faturas f
  where f.empresa_id = empresa and f.anual_ate >= f.anual_de and f.paga_em is not null
    and not exists (select 1 from privado.contratos k where k.empresa_id = empresa and k.mensal_desde > f.anual_ate)
  order by f.anual_ate desc limit 1
$$;

create function privado.valor_anual(empresa uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select k.anual_centavos from privado.contratos k where k.empresa_id = empresa),
    nullif(c.anual_centavos, 0), (privado.plano_anual(empresa)).mensalidade_centavos, 0)
  from privado.cobranca c
$$;

-- Avisar que pagou a renovação reabre até o iziFood conferir, como nas outras faturas.
create function privado.anual_vencido(empresa uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((privado.plano_anual(empresa)).anual_ate < privado.hoje(), false)
    and not exists (select 1 from public.faturas f
      where f.empresa_id = empresa and f.anual_de is not null and f.paga_em is null and f.informada_em is not null)
$$;

create or replace function privado.em_atraso(empresa uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.faturas f, privado.cobranca c
    where f.empresa_id = empresa and f.anual_de is null and f.paga_em is null and f.informada_em is null
      and f.vence_em + c.tolerancia_dias < privado.hoje()
  ) or privado.anual_vencido(empresa)
$$;

-- O catálogo já fecha com em_atraso. Aqui param também o balcão, as mesas e os pedidos anotados.
create function privado.exigir_plano() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if privado.anual_vencido(new.empresa_id) then
    raise exception 'O plano anual da loja venceu. Quem é dono renova em Loja, Plano e faturas.';
  end if;
  return new;
end $$;
create trigger pedido_com_plano_em_dia before insert on public.pedidos for each row execute function privado.exigir_plano();

-- O mês tem mensalidade? Não, se o anual pega algum dia dele, ou se ele começou com o anual vencido.
create function privado.mes_tem_mensalidade(empresa uuid, m date) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.faturas f where f.empresa_id = empresa and f.paga_em is not null and f.anual_ate >= f.anual_de
      and f.anual_de < m + interval '1 month' and f.anual_ate >= m
  ) and (a.ultimo is null or coalesce(k.mensal_desde > a.ultimo and k.mensal_desde <= m, false))
  from (
    select max(f.anual_ate) as ultimo from public.faturas f
    where f.empresa_id = empresa and f.paga_em is not null and f.anual_ate >= f.anual_de and f.anual_ate < m
  ) a left join privado.contratos k on k.empresa_id = empresa
$$;

-- Um mês antes de vencer, a renovação já fica pronta para pagar.
create function privado.preparar_renovacoes(so_empresa uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.faturas as f (empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em, anual_de, anual_ate)
  select k.empresa_id, date_trunc('month', a.anual_ate + 1)::date, 0, 0, 0, v.valor, a.anual_ate,
    a.anual_ate + 1, (a.anual_ate + 1 + interval '1 year')::date - 1
  from privado.contratos k
  join public.perfis p on p.id = k.empresa_id and p.situacao = 'aprovado'
  cross join lateral privado.plano_anual(k.empresa_id) a
  cross join lateral (select privado.valor_anual(k.empresa_id) as valor) v
  where (so_empresa is null or k.empresa_id = so_empresa) and a.anual_ate <= privado.hoje() + 30 and v.valor > 0
    and not exists (select 1 from public.lojas l where l.id = k.empresa_id and l.demonstracao)
  -- O valor pode ter mudado. Com um código Pix valendo, ele fica como está.
  on conflict (empresa_id) where anual_de is not null and paga_em is null do update set mensalidade_centavos = excluded.mensalidade_centavos,
    mes = excluded.mes, vence_em = excluded.vence_em, anual_de = excluded.anual_de, anual_ate = excluded.anual_ate
  where f.informada_em is null and f.mensalidade_centavos <> excluded.mensalidade_centavos
    and not exists (select 1 from privado.cobrancas_pix x where x.fatura_id = f.id and x.situacao in ('criando', 'esperando'))
$$;

create or replace function privado.fechar_faturas(so_empresa uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  config privado.cobranca;
  este_mes date := date_trunc('month', privado.hoje())::date;
  nova record;
begin
  perform privado.preparar_renovacoes(so_empresa);
  select * into config from privado.cobranca;
  for nova in
    insert into public.faturas (
      empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, whatsapp_centavos, vence_em
    )
    select c.empresa_id, m.mes, k.pedidos, k.vendas, k.comissao, v.mensalidade, w.whatsapp,
      greatest((m.mes + interval '1 month')::date + config.dia_vencimento - 1, privado.hoje() + 5)
    from privado.contratos c
    join public.perfis p on p.id = c.empresa_id
    cross join lateral (
      select g::date as mes from generate_series(
        date_trunc('month', c.cobrar_desde), este_mes - interval '1 month', interval '1 month') g
    ) m
    cross join lateral (
      select count(*)::int as pedidos, coalesce(sum(base_centavos), 0) as vendas,
        coalesce(sum(valor_centavos), 0) as comissao
      from privado.comissoes x where x.empresa_id = c.empresa_id and x.mes = m.mes
    ) k
    -- Mês que começou no período grátis não paga mensalidade.
    cross join lateral (
      select case when c.cobrar_desde <= m.mes and p.situacao = 'aprovado' and privado.mes_tem_mensalidade(c.empresa_id, m.mes)
        then (privado.preco(c.empresa_id, m.mes::timestamp at time zone 'America/Sao_Paulo')).mensalidade else 0 end
        as mensalidade
    ) v
    -- O mês que começou nos dias de teste também não paga os avisos no WhatsApp.
    cross join lateral (
      select case when p.situacao = 'aprovado' and exists (
        select 1 from privado.whatsapp_lojas z where z.loja_id = c.empresa_id and privado.fim_do_teste(z) <= m.mes
          and (z.desligada_em is null or privado.dia(z.desligada_em) >= m.mes)) then config.whatsapp_centavos else 0 end as whatsapp
    ) w
    where not exists (select 1 from public.lojas l where l.id = c.empresa_id and l.demonstracao)
      and (so_empresa is null or c.empresa_id = so_empresa) and k.comissao + v.mensalidade + w.whatsapp > 0
    on conflict (empresa_id, mes) where anual_de is null do nothing
    returning *
  loop
    perform privado.avisar_equipe(nova.empresa_id, 'fatura', 'Fatura do iziFood',
      'R$ ' || replace(to_char(nova.total_centavos / 100.0, 'FM999999990.00'), '.', ',')
      || ', vence em ' || to_char(nova.vence_em, 'DD/MM') || '.', null, 'dono');
  end loop;
end $$
;;

-- Dá baixa e manda o recibo. No anual, quem renova antes não perde dias, e quem paga depois começa a contar do pagamento.
create function privado.pagar_fatura(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.faturas;
begin
  update public.faturas set paga_em = now() where id = p_id and paga_em is null returning * into f;
  if f.id is null then
    return;
  end if;
  if f.anual_de is not null then
    f.anual_de := greatest(f.anual_de, coalesce(privado.dia(f.informada_em), privado.hoje()));
    update public.faturas set anual_de = f.anual_de, anual_ate = (f.anual_de + interval '1 year')::date - 1,
      mes = date_trunc('month', f.anual_de)::date
    where id = f.id returning * into f;
  end if;
  perform privado.avisar_equipe(f.empresa_id, 'fatura', 'Pagamento confirmado',
    case when f.anual_de is null then 'Recebemos sua fatura. Obrigado!' else privado.recibo_anual(f) end, null, 'dono');
end $$;

create function privado.recibo_anual(f public.faturas) returns text
language sql stable set search_path = '' as $$
  select 'Seu plano anual vale de ' || to_char(f.anual_de, 'DD/MM/YYYY') || ' até ' || to_char(f.anual_ate, 'DD/MM/YYYY')
    || '. A gente avisa antes de vencer. Obrigado!'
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
      perform privado.pagar_fatura(fatura.id);
      perform privado.avisar_admins('fatura_paga', case when fatura.anual_de is null then 'Fatura paga: ' else 'Plano anual pago: ' end || valor, loja || ', pelo Mercado Pago.');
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
end $$
;;

create or replace function public.admin_decidir_fatura(p_id uuid, p_paga boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  fatura public.faturas;
begin
  perform privado.exigir_admin();
  select * into fatura from public.faturas where id = p_id and paga_em is null and (p_paga or informada_em is not null) for update;
  if fatura.id is null then
    raise exception 'Esta fatura já foi atualizada.';
  end if;
  if p_paga then
    perform privado.pagar_fatura(fatura.id);
    return;
  end if;
  update public.faturas set informada_em = null where id = fatura.id;
  perform privado.avisar_equipe(fatura.empresa_id, 'fatura', 'Pagamento não encontrado',
    'O Pix da fatura não caiu na nossa conta. Confira e pague de novo.', null, 'dono');
end $$;

create or replace function privado.cuidar_das_faturas() returns void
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
  where f.anual_de is null and f.paga_em is null and f.informada_em is null and m.titulo is not null;
  perform privado.avisar_dos_anuais();
end $$
;;

-- Antes: 30, 15, 7, 3 e 1 dia, e no último. Depois: no dia seguinte e aos 3, 7, 15 e 30 dias.
create function privado.avisar_dos_anuais() returns void
language plpgsql security definer set search_path = '' as $$
declare
  a record;
begin
  for a in
    select k.empresa_id, p.nome, f.anual_ate, f.anual_ate - privado.hoje() as falta, privado.reais(privado.valor_anual(k.empresa_id)) as valor
    from privado.contratos k
    join public.perfis p on p.id = k.empresa_id and p.situacao = 'aprovado'
    cross join lateral privado.plano_anual(k.empresa_id) f
    where f.anual_ate - privado.hoje() in (30, 15, 7, 3, 1, 0, -1, -3, -7, -15, -30)
      and not exists (select 1 from public.lojas l where l.id = k.empresa_id and l.demonstracao)
      and not exists (select 1 from public.faturas x
        where x.empresa_id = k.empresa_id and x.anual_de is not null and x.paga_em is null and x.informada_em is not null)
  loop
    perform privado.avisar_equipe(a.empresa_id, 'anual',
      case
        when a.falta > 1 then 'Seu plano anual vence em ' || a.falta || ' dias'
        when a.falta = 1 then 'Seu plano anual vence amanhã'
        when a.falta = 0 then 'Seu plano anual vence hoje'
        when a.falta = -1 then 'Seu plano anual venceu'
        else 'Seu plano anual venceu há ' || -a.falta || ' dias'
      end,
      case
        when a.falta < 0 then 'Sua loja não recebe pedidos novos. Renove por ' || a.valor
          || ' em Loja, Plano e faturas, e ela volta assim que o pagamento for confirmado.'
        else 'Ele vale até ' || to_char(a.anual_ate, 'DD/MM/YYYY') || '. Sem renovar, a loja para de receber pedidos no dia seguinte. Renove por '
          || a.valor || ' em Loja, Plano e faturas. Os novos 12 meses só começam depois, e você não perde nenhum dia.'
      end, null, 'dono');
    if a.falta in (7, -1, -7) then
      perform privado.avisar_admins('anual_loja', a.nome || case when a.falta > 0 then ': plano anual vence em 7 dias'
        when a.falta = -1 then ': plano anual venceu' else ': plano anual venceu há 7 dias' end,
        'A loja ainda não renovou. Vale mandar uma mensagem.');
    end if;
  end loop;
end $$;

create or replace function privado.avisos_por_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Quem mexe no preço costuma corrigir em seguida. Só o último vale.
  delete from privado.emails e using novos n
  where n.tipo = 'preco' and e.tipo = 'preco' and e.usuario_id = n.usuario_id and e.enviado_em is null;

  insert into privado.emails (usuario_id, app, tipo, titulo, corpo, botao, proxima_em, vence_em)
  select n.usuario_id, n.app, n.tipo,
    case
      when n.tipo = 'cadastro' and p.situacao = 'aprovado' then case when n.empresa_id is null then 'Seu cadastro foi aprovado' else 'Sua loja foi aprovada' end
      else n.titulo end,
    case
      when n.tipo = 'cadastro' and p.situacao = 'aprovado' and n.empresa_id is null
        then 'Você já pode fazer entregas pelo iziFood. Abra o app, ligue os avisos no celular e fique online para receber as entregas da sua cidade.'
      when n.tipo = 'cadastro' and p.situacao = 'aprovado'
        then p.nome || ' já pode receber pedidos. Antes de divulgar o link, confira o horário, a taxa de entrega e o cardápio. E ligue os avisos no celular, para saber na hora quando chegar um pedido.'
      -- Sem o nome nem o bairro de quem pediu: o e-mail passa por outro serviço.
      when n.tipo = 'novo_pedido'
        then 'Abra o app para aceitar. Este e-mail só foi enviado porque nenhum celular da loja está com os avisos ligados.'
      else n.corpo end,
    case n.tipo
      when 'novo_pedido' then 'Ver o pedido' when 'novo_cadastro' then 'Ver o cadastro' when 'equipe' then 'Abrir o app'
      when 'fatura' then 'Ver a fatura' when 'anual' then case when n.titulo like '%venc%' then 'Renovar o plano' else 'Ver meu plano' end when 'preco' then 'Ver o preço novo' when 'whatsapp' then 'Conectar de novo'
      when 'cadastro' then case when n.empresa_id is null then 'Abrir o app' else 'Abrir minha loja' end
      else 'Ver a cobrança' end,
    now() + case n.tipo when 'preco' then interval '10 minutes' else interval '0' end,
    now() + case n.tipo when 'novo_pedido' then interval '20 minutes' else interval '2 days' end
  from novos n
  left join public.perfis p on p.id = coalesce(n.empresa_id, n.usuario_id)
  where not exists (select 1 from public.lojas l where l.id = n.empresa_id and l.demonstracao)
    and (
      n.pedido_id is null and n.tipo in ('cadastro', 'fatura', 'anual', 'anual_loja', 'preco', 'equipe', 'whatsapp', 'novo_cadastro', 'fatura_informada', 'fatura_recusada')
      -- Pedido novo só vai por e-mail se não houver outro jeito, para quem é dono e no máximo um por hora.
      or n.tipo = 'novo_pedido'
        and exists (select 1 from public.equipe e where e.empresa_id = n.empresa_id and e.usuario_id = n.usuario_id and e.papel = 'dono')
        and not exists (
          select 1 from public.equipe e join public.dispositivos d on d.usuario_id = e.usuario_id
          where e.empresa_id = n.empresa_id and (d.app is null or d.app in ('loja', 'cliente')))
        and not exists (
          select 1 from privado.emails m
          where m.usuario_id = n.usuario_id and m.tipo = 'novo_pedido' and m.criado_em > now() - interval '1 hour')
    );
  return null;
end $$
;;

create or replace function public.resumo_exclusao() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'impede', privado.impede_exclusao(auth.uid()),
    'entregador', exists (select 1 from public.perfis where id = auth.uid() and tipo = 'entregador'),
    'fecham', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome,
        'equipe', (select count(*) - 1 from public.equipe e where e.empresa_id = p.id),
        'deve', exists (select 1 from public.faturas f where f.empresa_id = p.id and f.anual_de is null and f.paga_em is null)
      ) order by p.criado_em)
      from public.perfis p where p.id in (select privado.lojas_so_de(auth.uid()))
    ), '[]'),
    'continuam', coalesce((
      select jsonb_agg(p.nome order by e.criado_em)
      from public.equipe e join public.perfis p on p.id = e.empresa_id
      where e.usuario_id = auth.uid() and p.id not in (select privado.lojas_so_de(auth.uid()))
    ), '[]')
  )
$$
;;

-- --------------------------------------------------------------------- loja

create or replace function public.cobranca_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  perform privado.fechar_faturas(p_empresa_id);
  return (
    select jsonb_build_object(
      'mensalidade_centavos', p.mensalidade, 'comissao_bps', p.comissao,
      'gratis_ate', (select k.cobrar_desde - 1 from privado.contratos k
        where k.empresa_id = p_empresa_id and k.cobrar_desde > privado.hoje()),
      'mes', (select jsonb_build_object('pedidos', count(*), 'vendas_centavos', coalesce(sum(base_centavos), 0),
          'comissao_centavos', coalesce(sum(valor_centavos), 0))
        from privado.comissoes where empresa_id = p_empresa_id and mes = date_trunc('month', privado.hoje())::date),
      'em_atraso', privado.em_atraso(p_empresa_id),
      'anual', (select jsonb_build_object('de', a.anual_de, 'ate', a.anual_ate, 'dias', a.anual_ate - privado.hoje(),
          'vencido', privado.anual_vencido(p_empresa_id))
        from privado.plano_anual(p_empresa_id) a where a.id is not null),
      -- 0: não oferece. Só para loja aprovada, porque o período conta da aprovação.
      'anual_centavos', case when exists (select 1 from privado.contratos k where k.empresa_id = p_empresa_id)
        then privado.valor_anual(p_empresa_id) else 0 end,
      'pix', case when c.chave_pix is not null
        then jsonb_build_object('chave', c.chave_pix, 'nome', c.recebedor, 'cidade', c.cidade) end,
      'faturas', coalesce((
        select jsonb_agg(to_jsonb(f) || jsonb_build_object('vencida', f.paga_em is null and f.vence_em < privado.hoje())
          order by f.mes desc, f.anual_de desc nulls last)
        from public.faturas f where f.empresa_id = p_empresa_id), '[]'))
    from privado.cobranca c, privado.preco(p_empresa_id, now()) p
  );
end $$;

-- A loja que paga por mês escolhe o anual. Enquanto não pagar, nada muda para ela.
create function public.pedir_anual(p_empresa_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  contrato privado.contratos;
  aberta public.faturas;
  valor integer;
  inicio date;
begin
  perform privado.exigir_papel(p_empresa_id, 'dono');
  select * into contrato from privado.contratos where empresa_id = p_empresa_id for update;
  if contrato.empresa_id is null or exists (select 1 from public.lojas where id = p_empresa_id and demonstracao) then
    raise exception 'O plano anual fica disponível depois que a loja for aprovada.';
  end if;
  if (privado.plano_anual(p_empresa_id)).id is not null then
    raise exception 'Sua loja já está no plano anual.';
  end if;
  valor := privado.valor_anual(p_empresa_id);
  if valor = 0 then
    raise exception 'O plano anual não está disponível agora.';
  end if;
  inicio := greatest(privado.hoje(), contrato.cobrar_desde);
  select * into aberta from public.faturas where empresa_id = p_empresa_id and anual_de is not null and paga_em is null for update;
  if aberta.id is null then
    insert into public.faturas (empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em, anual_de, anual_ate)
    values (p_empresa_id, date_trunc('month', inicio)::date, 0, 0, 0, valor, privado.hoje(), inicio, (inicio + interval '1 year')::date - 1)
    returning * into aberta;
  elsif aberta.informada_em is null and not exists (
    -- Com um código Pix valendo, o valor não pode mudar.
    select 1 from privado.cobrancas_pix x where x.fatura_id = aberta.id and x.situacao in ('criando', 'esperando')
  ) then
    update public.faturas set mensalidade_centavos = valor, vence_em = privado.hoje(), mes = date_trunc('month', inicio)::date,
      anual_de = inicio, anual_ate = (inicio + interval '1 year')::date - 1
    where id = aberta.id;
  end if;
  return aberta.id;
end $$;

-- -------------------------------------------------------------------- admin

-- comeca: o dia que a tela sugere para os próximos 12 meses.
create function privado.resumo_anual(empresa uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('de', a.anual_de, 'ate', a.anual_ate, 'dias', a.anual_ate - privado.hoje(), 'pago_centavos', a.mensalidade_centavos,
    'valor_centavos', privado.valor_anual(empresa), 'comeca', greatest(a.anual_ate + 1, k.cobrar_desde, privado.hoje()))
  from privado.contratos k left join lateral privado.plano_anual(empresa) a on true
  where k.empresa_id = empresa
$$;

create or replace function public.admin_cobranca() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  perform privado.fechar_faturas();
  return (
    select to_jsonb(c) - 'unica' || jsonb_build_object(
      'mensalidade_centavos', p.mensalidade, 'comissao_bps', p.comissao,
      'recebido_centavos', (select coalesce(sum(total_centavos), 0) from public.faturas where paga_em is not null),
      'mes_comissao_centavos', (select coalesce(sum(valor_centavos), 0) from privado.comissoes
        where mes = date_trunc('month', privado.hoje())::date),
      'anuais', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'nome', l.nome, 'anual', a.anual) order by a.anual ->> 'ate', l.nome)
        from privado.contratos k join public.perfis l on l.id = k.empresa_id and l.situacao <> 'encerrado'
        cross join lateral (select privado.resumo_anual(k.empresa_id) as anual) a where a.anual ->> 'ate' is not null), '[]'),
      'faturas', coalesce((
        select jsonb_agg(x.linha) from (
          select to_jsonb(f) || jsonb_build_object('nome', l.nome, 'telefone', l.telefone,
            'vencida', f.paga_em is null and f.vence_em < privado.hoje()) as linha
          from public.faturas f join public.perfis l on l.id = f.empresa_id
          -- O anual que ninguém pagou não é dívida.
          where f.anual_de is null or f.paga_em is not null and f.total_centavos > 0 or f.informada_em is not null
          -- Primeiro quem avisou que pagou, depois as abertas, por fim as pagas.
          order by f.paga_em is not null, f.informada_em is null, f.vence_em, l.nome limit 300
        ) x), '[]'))
    from privado.cobranca c, privado.preco(null, now()) p
  );
end $$;

drop function public.admin_salvar_cobranca(integer, integer, integer, integer, integer, text, text, text);
create function public.admin_salvar_cobranca(
  p_mensalidade_centavos integer, p_comissao_bps integer, p_dias_gratis integer, p_dia_vencimento integer,
  p_tolerancia_dias integer, p_chave_pix text, p_recebedor text, p_cidade text, p_anual_centavos integer default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  antes record;
begin
  perform privado.exigir_admin();
  update privado.cobranca set dias_gratis = p_dias_gratis, dia_vencimento = p_dia_vencimento,
    tolerancia_dias = p_tolerancia_dias, chave_pix = nullif(trim(p_chave_pix), ''),
    recebedor = nullif(trim(p_recebedor), ''), cidade = nullif(trim(p_cidade), ''),
    anual_centavos = coalesce(p_anual_centavos, anual_centavos);
  select * into antes from privado.preco(null, now());
  if (antes.mensalidade, antes.comissao) is distinct from (p_mensalidade_centavos, p_comissao_bps) then
    insert into privado.precos (mensalidade_centavos, comissao_bps, criado_em)
    values (p_mensalidade_centavos, p_comissao_bps, now());
    perform privado.avisar_equipe(c.empresa_id, 'preco', 'O preço do iziFood mudou', 'Veja em Loja, Plano e faturas.', null, 'dono')
    from privado.contratos c;
  end if;
end $$;

-- O iziFood já recebeu por fora: registra os 12 meses, ou a renovação deles.
create function public.admin_salvar_anual(p_empresa_id uuid, p_de date, p_centavos integer, p_renovacao_centavos integer default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ate date := (p_de + interval '1 year')::date - 1;
  outro date;
  f public.faturas;
begin
  perform privado.exigir_admin();
  perform 1 from privado.contratos where empresa_id = p_empresa_id for update;
  if not found then
    raise exception 'Aprove a loja antes de colocar no plano anual.';
  end if;
  if p_de is null or ate < privado.hoje() or p_de > privado.hoje() + 400 then
    raise exception 'Confira o dia em que o plano começa. Os 12 meses não podem já ter acabado.';
  end if;
  if p_centavos is null or p_centavos not between 0 and 10000000 or p_renovacao_centavos not between 1 and 10000000 then
    raise exception 'Confira os valores do plano anual.';
  end if;
  select max(x.anual_ate) into outro from public.faturas x
  where x.empresa_id = p_empresa_id and x.paga_em is not null and x.anual_ate >= x.anual_de and x.anual_de <= ate and x.anual_ate >= p_de;
  if outro is not null then
    raise exception 'Esta loja já tem plano anual até %. A renovação começa no dia seguinte.', to_char(outro, 'DD/MM/YYYY');
  end if;
  update privado.contratos k set anual_centavos = nullif(p_renovacao_centavos, c.anual_centavos)
  from privado.cobranca c where k.empresa_id = p_empresa_id;

  -- A cobrança que estava aberta vira esta, e o código Pix dela deixa de valer.
  update public.faturas set mensalidade_centavos = p_centavos, anual_de = p_de, anual_ate = ate,
    mes = date_trunc('month', p_de)::date, paga_em = now()
  where empresa_id = p_empresa_id and anual_de is not null and paga_em is null returning * into f;
  if f.id is null then
    insert into public.faturas (empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em, anual_de, anual_ate, paga_em)
    values (p_empresa_id, date_trunc('month', p_de)::date, 0, 0, 0, p_centavos, p_de, p_de, ate, now()) returning * into f;
  end if;
  perform privado.avisar_equipe(p_empresa_id, 'fatura', 'Pagamento confirmado', privado.recibo_anual(f), null, 'dono');
end $$;

-- Encerra hoje o anual, ou só a renovação que ainda não começou. Sem outro período, a loja volta a pagar por mês.
create function public.admin_encerrar_anual(p_empresa_id uuid, p_devolvido_centavos integer default 0) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.faturas;
begin
  perform privado.exigir_admin();
  perform 1 from privado.contratos where empresa_id = p_empresa_id for update;
  f := privado.plano_anual(p_empresa_id);
  if f.id is null then
    raise exception 'Esta loja não está no plano anual.';
  end if;
  if p_devolvido_centavos is null or p_devolvido_centavos not between 0 and f.mensalidade_centavos then
    raise exception 'O valor devolvido não pode passar do que a loja pagou.';
  end if;
  update public.faturas set mensalidade_centavos = mensalidade_centavos - p_devolvido_centavos,
    anual_ate = least(anual_ate, greatest(anual_de, privado.hoje()) - 1)
  where id = f.id;
  f := privado.plano_anual(p_empresa_id);
  if f.anual_ate >= privado.hoje() then
    perform privado.avisar_equipe(p_empresa_id, 'anual', 'Renovação cancelada',
      'Seu plano anual continua até ' || to_char(f.anual_ate, 'DD/MM/YYYY') || '.', null, 'dono');
    return;
  end if;
  update privado.contratos set mensal_desde = privado.hoje(), anual_centavos = null where empresa_id = p_empresa_id;
  perform privado.avisar_equipe(p_empresa_id, 'anual', 'Seu plano agora é mensal', 'Veja o valor em Loja, Plano e faturas.', null, 'dono');
end $$;

drop function public.admin_perfis();
create function public.admin_perfis() returns table (id uuid, tipo public.tipo_perfil, situacao text, nome text, telefone text, cidade text, uf text, endereco text, veiculo text, placa text, criado_em timestamptz, loja_slug text, vinculos text[], mensalidade_centavos integer, comissao_bps integer, preco_proprio boolean, pendencia text, nota numeric, avaliacoes integer, demonstracao boolean, representante jsonb, anual jsonb)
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
      privado.pendencia_entregador(p.id), n.media, n.total, coalesce(l.demonstracao, false),
      (select jsonb_build_object('email', i.email, 'nome', coalesce(r.nome, i.nome), 'no_cadastro', i.no_cadastro)
        from privado.indicacoes i left join privado.representantes r on r.email = i.email where i.loja_id = p.id),
      privado.resumo_anual(p.id)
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
end $$
;;

revoke execute on function
  privado.plano_anual, privado.valor_anual, privado.anual_vencido, privado.exigir_plano, privado.mes_tem_mensalidade,
  privado.preparar_renovacoes, privado.pagar_fatura, privado.recibo_anual, privado.resumo_anual, privado.avisar_dos_anuais,
  public.pedir_anual, public.admin_salvar_cobranca, public.admin_salvar_anual, public.admin_encerrar_anual, public.admin_perfis
from public, anon, authenticated;
grant execute on function
  public.pedir_anual, public.admin_salvar_cobranca, public.admin_salvar_anual, public.admin_encerrar_anual, public.admin_perfis
to authenticated;
