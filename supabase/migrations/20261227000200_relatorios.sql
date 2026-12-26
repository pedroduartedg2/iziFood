-- Relatório da loja: melhores horários, dias da semana, o que não sai, clientes novos e quem sumiu.
-- Só dá para chamar de volta quem disse, na página do pedido, que quer receber ofertas daquela loja.

create table privado.novidades (
  loja_id uuid not null references public.lojas (id) on delete cascade,
  telefone text not null,
  aceitou_em timestamptz not null default now(),
  /** Quando a loja chamou pela última vez, para não insistir. */
  chamado_em timestamptz,
  primary key (loja_id, telefone)
);
alter table privado.novidades enable row level security;

-- Quem apaga os dados deixa de receber.
create function privado.esquecer_novidades() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from privado.novidades n using public.pedidos p
  where p.id = new.pedido_id and n.loja_id = p.empresa_id and n.telefone = old.telefone;
  return null;
end $$;
create trigger cliente_apagou_telefone after update of telefone on public.pedidos_cliente
for each row when (old.telefone is not null and new.telefone is null) execute function privado.esquecer_novidades();

create function public.querer_novidades(p_token uuid, p_quer boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  loja uuid;
  fone text;
begin
  select l.id, c.telefone into loja, fone
  from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
  join public.pedidos_cliente c on c.pedido_id = p.id join public.lojas l on l.id = p.empresa_id
  where k.token = p_token;
  if fone is null then
    raise exception 'Pedido não encontrado.';
  end if;
  if coalesce(p_quer, false) then
    insert into privado.novidades (loja_id, telefone) values (loja, fone) on conflict do nothing;
  else
    delete from privado.novidades where loja_id = loja and telefone = fone;
  end if;
end $$;

/** As 4 semanas que terminaram ontem: cada dia da semana aparece o mesmo número de vezes. */
create function privado.relatorio(p_empresa uuid, momento timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := (select privado.fuso(uf) from public.perfis where id = p_empresa);
  hoje date := (momento at time zone tz)::date;
  de timestamptz := (hoje - 28)::timestamp at time zone tz;
  ate timestamptz := hoje::timestamp at time zone tz;
begin
  return (
    with vendidos as (
      select p.id, p.origem, c.telefone, c.valor_centavos as valor,
        -- Marcado para depois conta na hora marcada, que é quando a cozinha trabalha.
        coalesce(p.agendado_para, p.criado_em) at time zone tz as quando
      from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
      where p.empresa_id = p_empresa and p.status = 'entregue' and p.atualizado_em >= de and p.atualizado_em < ate
    ),
    clientes as (select distinct telefone from vendidos where telefone is not null),
    saiu as (
      select distinct i.produto_id, i.nome, i.opcoes from vendidos v join public.pedido_itens i on i.pedido_id = v.id
    ),
    parados as (
      select x.nome from public.produtos x
      where x.loja_id = p_empresa and x.disponivel and x.criado_em < de
        -- O que foi dentro de um combo ou de uma pizza meio a meio também saiu.
        and not exists (select 1 from saiu s where s.produto_id = x.id or strpos(concat_ws(' ', s.nome, s.opcoes), x.nome) > 0)
    )
    select jsonb_build_object(
      'pedidos', (select count(*) from vendidos),
      'horas', (select coalesce(jsonb_agg(jsonb_build_object('hora', h, 'pedidos', n) order by h), '[]')
        from (select extract(hour from quando)::int as h, count(*) as n from vendidos group by 1) x),
      'dias', (select jsonb_agg(jsonb_build_object('dia', d, 'pedidos', coalesce(n, 0), 'total', coalesce(total, 0)) order by d)
        from generate_series(0, 6) d
        left join (select extract(dow from quando)::int as dow, count(*) as n, sum(valor) as total from vendidos group by 1) x on x.dow = d),
      'parados', (select coalesce(jsonb_agg(nome order by nome), '[]') from (select nome from parados order by nome limit 8) x),
      'parados_total', (select count(*) from parados),
      'clientes', (select count(*) from clientes),
      'novos', (select count(*) from clientes k where not exists (
        select 1 from public.pedidos_cliente c join public.pedidos p on p.id = c.pedido_id
        where c.telefone = k.telefone and p.empresa_id = p_empresa and p.status = 'entregue' and p.atualizado_em < de))
    )
  );
end $$;

/** Pediu 2 vezes ou mais e não pede há 3 semanas. Depois de 6 meses, a loja deixa a pessoa em paz. */
create function privado.sumidos(p_empresa uuid, momento timestamptz default now())
returns table (telefone text, nome text, pedidos bigint, ultimo timestamptz, preferido text, aceitou boolean, chamado_em timestamptz)
language sql stable security definer set search_path = '' as $$
  with deles as (
    select c.telefone, count(*) as pedidos, max(p.criado_em) as ultimo, array_agg(p.id) as ids,
      (array_agg(c.nome order by p.criado_em desc))[1] as nome
    from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
    where p.empresa_id = p_empresa and p.status = 'entregue' and c.telefone is not null
      and p.atualizado_em >= momento - interval '180 days'
    group by c.telefone
    having count(*) >= 2 and max(p.criado_em) < momento - interval '21 days'
  )
  select d.telefone, d.nome, d.pedidos, d.ultimo,
    (select x.nome from public.pedido_itens i join public.produtos x on x.id = i.produto_id and x.disponivel
      where i.pedido_id = any (d.ids) group by x.id, x.nome order by sum(i.quantidade) desc, x.nome limit 1),
    n.telefone is not null, n.chamado_em
  from deles d left join privado.novidades n on n.loja_id = p_empresa and n.telefone = d.telefone
  where not exists (select 1 from privado.clientes_bloqueados b where b.empresa_id = p_empresa and b.telefone = d.telefone)
    -- Um pedido a caminho agora mostra que a pessoa voltou.
    and not exists (select 1 from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
      where p.empresa_id = p_empresa and c.telefone = d.telefone and p.criado_em >= momento - interval '21 days' and p.status <> 'cancelado')
$$;

create function public.relatorio_da_loja(p_empresa_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  return privado.relatorio(p_empresa_id) || jsonb_build_object(
    'slug', (select slug from public.lojas where id = p_empresa_id),
    'sumidos', (select jsonb_build_object(
      'total', count(*),
      'aceitaram', count(*) filter (where s.aceitou),
      -- Quem já foi chamado neste mês não aparece de novo.
      'lista', coalesce((array_to_json((array_agg(jsonb_build_object('telefone', s.telefone, 'nome', s.nome, 'pedidos', s.pedidos,
          'ultimo', s.ultimo, 'preferido', s.preferido) order by s.pedidos desc, s.ultimo desc)
        filter (where s.aceitou and (s.chamado_em is null or s.chamado_em < now() - interval '30 days')))[1:30]))::jsonb, '[]')
    ) from privado.sumidos(p_empresa_id) s)
  );
end $$;

/** p_parar: a pessoa pediu para não receber mais. */
create function public.chamei_cliente(p_empresa_id uuid, p_telefone text, p_parar boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if p_parar then
    delete from privado.novidades where loja_id = p_empresa_id and telefone = p_telefone;
  else
    update privado.novidades set chamado_em = now() where loja_id = p_empresa_id and telefone = p_telefone;
  end if;
end $$;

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
    -- null: sem celular no pedido, não há para onde mandar.
    'novidades', case when c.telefone is not null and l.id is not null
      then exists (select 1 from privado.novidades n where n.loja_id = l.id and n.telefone = c.telefone) end,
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

revoke execute on function privado.esquecer_novidades, privado.relatorio, privado.sumidos, public.querer_novidades,
  public.relatorio_da_loja, public.chamei_cliente from public, anon, authenticated;
grant execute on function public.querer_novidades to anon, authenticated;
grant execute on function public.relatorio_da_loja, public.chamei_cliente to authenticated;
