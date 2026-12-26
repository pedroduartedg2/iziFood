-- Quem opera o iziFood vê o dia de uma olhada, acha o pedido parado antes de alguém reclamar e abre um pedido pelo número.
-- Nome, endereço e telefone de quem pediu ficam de fora: só a loja e quem entrega aparecem.

create index pedidos_do_dia on public.pedidos (criado_em);

create function public.admin_hoje() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  inicio timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  perform privado.exigir_admin();
  return (
    with hoje as (
      select p.status, c.valor_centavos as valor
      from public.pedidos p
      join public.pedidos_cliente c on c.pedido_id = p.id
      left join public.lojas l on l.id = p.empresa_id
      where p.criado_em >= inicio and not coalesce(l.demonstracao, false)
    ), parados as (
      select p.id, p.numero, p.loja_nome, p.loja_telefone, p.entregador_nome, p.entregador_telefone, s.situacao, s.desde
      from public.pedidos p
      left join public.lojas l on l.id = p.empresa_id
      cross join lateral (
        select
          case when p.status = 'recebido' then 'sem_resposta' when p.status = 'buscando' then 'sem_entregador'
            when p.status = 'coletado' then 'na_rua' else 'sem_coleta' end as situacao,
          case when p.status = 'recebido' then coalesce(p.lembrado_em, p.criado_em) else p.atualizado_em end as desde,
          case when p.status = 'recebido' then 5 when p.status = 'buscando' then 15 when p.status = 'coletado' then 60 else 30 end as limite
      ) s
      where p.status in ('recebido', 'buscando', 'aceito', 'na_loja', 'coletado') and p.origem <> 'balcao'
        and not coalesce(l.demonstracao, false)
        -- Já aceito, é a cozinha trabalhando. Marcado para depois só conta quando chega a hora.
        and (p.status <> 'recebido' or (p.confirmado_em is null and (p.agendado_para is null or p.lembrado_em is not null)))
        and s.desde < now() - make_interval(mins => s.limite)
      order by s.desde limit 20
    )
    select jsonb_build_object(
      'pedidos', (select count(*) from hoje where status <> 'cancelado'),
      'cancelados', (select count(*) from hoje where status = 'cancelado'),
      'vendas_centavos', (select coalesce(sum(valor), 0) from hoje where status not in ('cancelado', 'nao_entregue')),
      'lojas_abertas', (select count(*) from public.lojas l join public.perfis d on d.id = l.id
        where d.situacao = 'aprovado' and not l.demonstracao and privado.aberta_agora(l, d)),
      'lojas', (select count(*) from public.lojas l join public.perfis d on d.id = l.id where d.situacao = 'aprovado' and not l.demonstracao),
      'entregadores_online', (select count(*) from public.perfis e where e.tipo = 'entregador' and e.situacao = 'aprovado' and e.online),
      'parados', (select coalesce(jsonb_agg(to_jsonb(x) order by x.desde), '[]') from parados x)
    )
  );
end $$;

create function public.admin_pedido(p_numero bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  return (
    select jsonb_build_object(
      'numero', p.numero, 'status', p.status, 'pronto', p.pronto, 'origem', p.origem, 'retirada', p.retirada,
      'pagamento', p.pagamento, 'pago_no_app', p.pix_confirmado_em is not null, 'valor_centavos', c.valor_centavos, 'taxa_centavos', p.taxa_centavos,
      'loja_nome', p.loja_nome, 'loja_telefone', p.loja_telefone,
      'entregador_nome', p.entregador_nome, 'entregador_telefone', p.entregador_telefone,
      'motivo', p.motivo, 'fim_automatico', p.fim_automatico,
      'criado_em', p.criado_em, 'confirmado_em', p.confirmado_em, 'atualizado_em', p.atualizado_em
    )
    from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.numero = p_numero
  );
end $$;

revoke execute on function public.admin_hoje, public.admin_pedido from public, anon, authenticated;
grant execute on function public.admin_hoje, public.admin_pedido to authenticated;
