-- O topo da página da loja mostra quantas notas de cada estrela e em quanto tempo o pedido costuma chegar.

-- De 5 a 1 estrela. A partir de 5 notas, como a média: com menos dá para adivinhar quem deu.
create function privado.notas_da_loja(p_loja uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when count(*) >= 5 then jsonb_build_array(
    count(*) filter (where c.nota = 5), count(*) filter (where c.nota = 4), count(*) filter (where c.nota = 3),
    count(*) filter (where c.nota = 2), count(*) filter (where c.nota = 1)) end
  from public.pedidos p join public.pedidos_cliente c on c.pedido_id = p.id
  where p.empresa_id = p_loja and c.nota is not null
$$;

-- Do pedido até a entrega, nas últimas 30. Fica de fora quem foi buscar, quem marcou horário e o que passou de 3 horas,
-- que costuma ser pedido finalizado depois.
create function privado.tempo_da_loja(p_loja uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with ultimas as (
    select extract(epoch from atualizado_em - criado_em) / 60 as minutos
    from public.pedidos
    where empresa_id = p_loja and status = 'entregue' and origem = 'catalogo' and not retirada and agendado_para is null
      and atualizado_em > now() - interval '90 days' and atualizado_em - criado_em < interval '3 hours'
    order by atualizado_em desc limit 30
  ), faixa as (
    select count(*) as total,
      greatest(10, round(percentile_cont(0.25) within group (order by minutos) / 5) * 5) as de,
      round(percentile_cont(0.75) within group (order by minutos) / 5) * 5 as ate
    from ultimas
  )
  select case when total >= 5 then jsonb_build_object('de', de, 'ate', greatest(ate, de + 10)) end from faixa
$$;

create or replace function public.ver_loja(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'nome', p.nome, 'descricao', l.descricao, 'categoria', l.categoria, 'logo', l.logo, 'cor', l.cor,
    'cidade', p.cidade, 'uf', p.uf, 'taxa_centavos', l.taxa_centavos, 'bairros', l.bairros,
    'cidades', l.cidades,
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

-- Loja de demonstração não vende: não recebe fatura.
create or replace function privado.fechar_faturas(so_empresa uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  config privado.cobranca;
  este_mes date := date_trunc('month', privado.hoje())::date;
  nova record;
begin
  select * into config from privado.cobranca;
  for nova in
    insert into public.faturas (
      empresa_id, mes, pedidos, vendas_centavos, comissao_centavos, mensalidade_centavos, vence_em
    )
    select c.empresa_id, m.mes, k.pedidos, k.vendas, k.comissao, v.mensalidade,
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
      select case when c.cobrar_desde <= m.mes and p.situacao = 'aprovado'
        then (privado.preco(c.empresa_id, m.mes::timestamp at time zone 'America/Sao_Paulo')).mensalidade else 0 end
        as mensalidade
    ) v
    where not exists (select 1 from public.lojas l where l.id = c.empresa_id and l.demonstracao)
      and (so_empresa is null or c.empresa_id = so_empresa) and k.comissao + v.mensalidade > 0
    on conflict (empresa_id, mes) do nothing
    returning *
  loop
    perform privado.avisar_equipe(nova.empresa_id, 'fatura', 'Fatura do iziFood',
      'R$ ' || replace(to_char(nova.total_centavos / 100.0, 'FM999999990.00'), '.', ',')
      || ', vence em ' || to_char(nova.vence_em, 'DD/MM') || '.', null, 'dono');
  end loop;
end $$;

revoke execute on function privado.notas_da_loja, privado.tempo_da_loja from public, anon, authenticated;
