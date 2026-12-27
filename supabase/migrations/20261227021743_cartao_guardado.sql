-- Quem tem conta pode guardar o cartão e, na próxima compra na mesma loja, digitar só o código de segurança.
-- O cartão fica no Mercado Pago, na conta da loja que recebeu. Aqui ficam só a bandeira, o final, a validade e o código deles.
-- Só vale depois que o pagamento é aprovado. Apagado aqui, a função pix apaga lá também.

create table privado.cartoes (
  id uuid primary key default gen_random_uuid(),
  dono uuid references auth.users (id) on delete set null, -- null: falta apagar no Mercado Pago
  loja_id uuid not null references privado.contas_mp (loja_id) on delete cascade, -- a conta saiu, o cartão não serve mais
  cobranca_id uuid references privado.cobrancas_pix (id) on delete set null, -- o pagamento em que foi guardado
  confirmado boolean not null default false,
  mp_cliente text not null check (length(mp_cliente) <= 100),
  mp_cartao text not null check (length(mp_cartao) <= 100),
  bandeira text not null check (bandeira ~ '^[a-z_]{2,30}$'),
  final text not null check (final ~ '^[0-9]{4}$'),
  vence date not null, -- primeiro dia do mês seguinte ao da validade
  digitos smallint not null default 3 check (digitos in (3, 4)), -- do código de segurança
  criado_em timestamptz not null default now(),
  unique (loja_id, mp_cartao)
);
create index cartoes_dono on privado.cartoes (dono);
create index cartoes_cobranca on privado.cartoes (cobranca_id);
alter table privado.cartoes enable row level security;

alter table privado.cobrancas_pix
  add column guardar_para uuid references auth.users (id) on delete set null, -- quem pediu para guardar o cartão
  add column cartao_id uuid references privado.cartoes (id) on delete set null; -- pago com um cartão guardado
create index cobrancas_pix_guardar on privado.cobrancas_pix (guardar_para) where guardar_para is not null;
create index cobrancas_pix_cartao on privado.cobrancas_pix (cartao_id) where cartao_id is not null;

-- ------------------------------------------------------------- quem é dono do cartão

-- Com o token de um pedido, só os que servem na loja dele. mp vai para o navegador, que pede ao Mercado Pago para usar aquele cartão.
create function public.meus_cartoes(p_token uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'mp', c.mp_cartao, 'bandeira', c.bandeira, 'final', c.final, 'digitos', c.digitos,
    'validade', to_char(c.vence - 1, 'MM/YY'), 'vencido', c.vence <= current_date, 'loja', p.nome
  ) order by c.criado_em desc), '[]')
  from privado.cartoes c join public.perfis p on p.id = c.loja_id
  where c.dono = auth.uid() and c.confirmado
    and (p_token is null or c.vence > current_date and c.loja_id = (
      select x.empresa_id from public.pedido_links k join public.pedidos x on x.id = k.pedido_id where k.token = p_token))
$$;

create function public.apagar_cartao(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update privado.cartoes set dono = null where id = p_id and dono = auth.uid()
$$;

-- ----------------------------------------------------------------------- pagamento

drop function public.pedir_cobranca_cartao(uuid, boolean);

-- O cartão tem outra conversa: sem dados, só conta como está. Com p_criar, abre uma tentativa.
-- pronto: pode digitar o cartão. verificar: o banco pediu uma confirmação, em codigo. analise: esperando a resposta.
-- p_guardar: guarda o cartão na conta de quem chamou, se o pagamento passar. p_cartao: paga com um que já está guardado.
create function public.pedir_cobranca_cartao(p_token uuid, p_criar boolean default false, p_guardar boolean default false, p_cartao uuid default null) returns jsonb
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
  if p_cartao is not null and not exists (
    select 1 from privado.cartoes c
    where c.id = p_cartao and c.dono = auth.uid() and c.confirmado and c.vence > current_date and c.loja_id = pedido.empresa_id
  ) then
    raise exception 'Este cartão não está mais guardado. Digite os dados dele.';
  end if;
  insert into privado.cobrancas_pix (pedido_id, loja_id, mp_usuario, centavos, credito, guardar_para, cartao_id)
  select pedido.id, pedido.empresa_id, m.mp_usuario, c.valor_centavos, true,
    case when p_guardar and p_cartao is null then auth.uid() end, p_cartao
  from public.pedidos_cliente c, privado.contas_mp m where c.pedido_id = pedido.id and m.loja_id = pedido.empresa_id
  returning * into aberta;
  return jsonb_build_object('id', aberta.id, 'situacao', 'criando', 'criar', true, 'conferir', false);
end $$;

-- ------------------------------------------------------- só a função pix usa daqui em diante

create or replace function public.mp_cobranca(p_id uuid default null, p_mp_id text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'mp_id', c.mp_id, 'situacao', c.situacao, 'centavos', c.centavos,
    'loja', c.loja_id, 'mp_usuario', c.mp_usuario, 'numero', p.numero, 'fatura', to_char(f.mes, 'MM/YYYY'),
    'vencida', c.vence_em < now(),
    'fechar', case when f.id is not null then f.paga_em is not null else privado.cobranca_sobrou(c, p) end,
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

create function public.mp_guardar_cartao(p_cobranca uuid, p_cliente text, p_cartao text, p_bandeira text, p_final text, p_mes integer, p_ano integer, p_digitos integer) returns void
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
    case when c.situacao in ('criando', 'esperando', 'paga') and not exists (
      select 1 from privado.cartoes x where x.dono = c.guardar_para and x.loja_id = c.loja_id and x.confirmado and x.mp_cartao <> p_cartao
        and (x.bandeira, x.final, x.vence) = (p_bandeira, p_final, validade)) then c.guardar_para end,
    c.loja_id, c.id, c.situacao = 'paga', p_cliente, p_cartao, p_bandeira, p_final, validade, p_digitos
  where exists (select 1 from privado.contas_mp m where m.loja_id = c.loja_id and m.mp_usuario = c.mp_usuario)
  on conflict (loja_id, mp_cartao) do update set dono = excluded.dono, vence = excluded.vence,
    confirmado = excluded.confirmado or k.confirmado and k.dono is not distinct from excluded.dono,
    cobranca_id = excluded.cobranca_id
  where excluded.dono is not null;
end $$;

create function public.mp_cartao_apagar(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('loja', c.loja_id, 'mp_usuario', m.mp_usuario, 'cliente', c.mp_cliente, 'cartao', c.mp_cartao)
  from privado.cartoes c join privado.contas_mp m on m.loja_id = c.loja_id where c.id = p_id and c.dono is null
$$;

create function public.mp_cartao_apagado(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from privado.cartoes where id = p_id and dono is null
$$;

-- -------------------------------------------------------------------------- rotinas

-- Aprovou: o cartão passa a valer. Não aprovou: não fica guardado.
create function privado.confirmar_cartao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.situacao = 'paga' then
    update privado.cartoes set confirmado = true where cobranca_id = new.id and not confirmado and dono is not null;
  elsif new.situacao in ('recusada', 'cancelada', 'vencida') then
    update privado.cartoes set dono = null where cobranca_id = new.id and not confirmado and dono is not null;
  end if;
  return null;
end $$;
create trigger cobranca_confirma_cartao after update of situacao on privado.cobrancas_pix
  for each row when (new.guardar_para is not null and new.situacao is distinct from old.situacao) execute function privado.confirmar_cartao();

-- Vale também quando a pessoa exclui a conta.
create function privado.apagar_no_mercado_pago() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.chamar_pix(jsonb_build_object('apagar_cartoes', jsonb_build_array(new.id)));
  return null;
end $$;
create trigger cartao_apagado after insert or update of dono on privado.cartoes
  for each row when (new.dono is null) execute function privado.apagar_no_mercado_pago();

-- Rede de segurança: o que não deu para apagar na hora, e o que esperou um dia por um pagamento que não veio.
create function privado.varrer_cartoes() returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids jsonb;
begin
  update privado.cartoes set dono = null where dono is not null and not confirmado and criado_em < now() - interval '1 day';
  select jsonb_agg(id) into ids from (select id from privado.cartoes where dono is null order by random() limit 30) x;
  if ids is not null then
    perform privado.chamar_pix(jsonb_build_object('apagar_cartoes', ids));
  end if;
end $$;
select cron.schedule('apagar-cartoes', '23 * * * *', 'select privado.varrer_cartoes()');

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function
  public.meus_cartoes, public.apagar_cartao, public.pedir_cobranca_cartao, public.mp_guardar_cartao, public.mp_cartao_apagar, public.mp_cartao_apagado
from public, anon, authenticated;
grant execute on function public.meus_cartoes, public.apagar_cartao to authenticated;
grant execute on function public.pedir_cobranca_cartao to anon, authenticated;
grant execute on function public.mp_guardar_cartao, public.mp_cartao_apagar, public.mp_cartao_apagado to service_role;
