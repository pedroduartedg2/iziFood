-- Cada pessoa apaga a própria conta, e quem pediu apaga os próprios dados.
-- Os pedidos encerrados ficam sem os dados da pessoa: valores e itens para a loja, trajeto e taxa para o entregador.

-- Quem pediu e apagou os dados fica sem telefone e endereço. Entrega concluída pode ficar sem entregador.
alter table public.pedidos_cliente alter column telefone drop not null, alter column endereco drop not null;
alter table public.pedidos drop constraint pedidos_check;
alter table public.pedidos add constraint pedidos_com_entregador
  check (status not in ('aceito', 'na_loja', 'coletado') or entregador_id is not null);

-- Loja encerrada só continua existindo enquanto alguma cobrança ou entrega depender dela.
alter table public.perfis drop constraint perfis_situacao_check;
alter table public.perfis add constraint perfis_situacao_check
  check (situacao in ('pendente', 'aprovado', 'bloqueado', 'encerrado'));
-- A comissão já devida não some junto com o pedido.
alter table privado.comissoes drop constraint comissoes_pedido_id_fkey;

-- ------------------------------------------------------------------- cliente

-- Apaga o que é da pessoa nos pedidos encerrados e devolve quais foram. O link do pedido deixa de abrir.
create function public.apagar_meus_dados(p_tokens uuid[]) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  alvos uuid[];
  tokens uuid[];
begin
  if cardinality(p_tokens) > 50 then
    raise exception 'Apague até 50 pedidos por vez.';
  end if;
  select array_agg(p.id), array_agg(k.token) into alvos, tokens
  from public.pedido_links k join public.pedidos p on p.id = k.pedido_id
  where k.token = any (p_tokens) and p.status in ('entregue', 'nao_entregue', 'cancelado');

  update public.pedido_itens set observacao = null where pedido_id = any (alvos);
  update public.pedidos_cliente c set nome = 'Dados apagados', telefone = null, endereco = null,
    complemento = null, observacao = null,
    -- O resumo tem as observações escritas pela pessoa.
    itens = (select string_agg(i.quantidade || 'x ' || i.nome || coalesce(' - ' || i.opcoes, ''), E'\n' order by i.id)
      from public.pedido_itens i where i.pedido_id = c.pedido_id)
  where pedido_id = any (alvos);
  delete from public.avisos where pedido_id = any (alvos); -- têm o nome
  delete from public.pedido_links where pedido_id = any (alvos);
  return coalesce(tokens, '{}');
end $$;

-- --------------------------------------------------------------------- conta

-- Lojas que fecham junto com a conta: as que não têm outro dono.
create function privado.lojas_so_de(quem uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select e.empresa_id from public.equipe e
  where e.usuario_id = quem and e.papel = 'dono' and not exists (
    select 1 from public.equipe o where o.empresa_id = e.empresa_id and o.papel = 'dono' and o.usuario_id <> quem
  )
$$;

create function privado.impede_exclusao(quem uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from privado.administradores where id = quem)
      and (select count(*) from privado.administradores) = 1
      then 'Só a sua conta administra o iziFood. Libere outra antes de excluir esta.'
    when exists (select 1 from public.pedidos where entregador_id = quem and status in ('aceito', 'na_loja', 'coletado'))
      then 'Você tem uma entrega em andamento. Termine antes de excluir a conta.'
    else (
      select 'A loja ' || p.loja_nome || ' tem pedido em andamento. Termine ou cancele antes de excluir a conta.'
      from public.pedidos p
      where p.empresa_id in (select privado.lojas_so_de(quem))
        and p.status not in ('entregue', 'nao_entregue', 'cancelado')
      limit 1
    )
  end
$$;

-- O que vai acontecer, para a pessoa ver antes de confirmar.
create function public.resumo_exclusao() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'impede', privado.impede_exclusao(auth.uid()),
    'entregador', exists (select 1 from public.perfis where id = auth.uid() and tipo = 'entregador'),
    'fecham', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome,
        'equipe', (select count(*) - 1 from public.equipe e where e.empresa_id = p.id),
        'deve', exists (select 1 from public.faturas f where f.empresa_id = p.id and f.paga_em is null)
      ) order by p.criado_em)
      from public.perfis p where p.id in (select privado.lojas_so_de(auth.uid()))
    ), '[]'),
    'continuam', coalesce((
      select jsonb_agg(p.nome order by e.criado_em)
      from public.equipe e join public.perfis p on p.id = e.empresa_id
      where e.usuario_id = auth.uid() and p.id not in (select privado.lojas_so_de(auth.uid()))
    ), '[]')
  )
$$;

-- Tira o que sobrou das lojas encerradas quando ninguém mais precisa.
create function privado.limpar_encerradas() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.pedidos p using public.perfis l
  where l.id = p.empresa_id and l.situacao = 'encerrado' and p.entregador_id is null;
  delete from public.perfis l where l.situacao = 'encerrado'
    and not exists (select 1 from public.pedidos where empresa_id = l.id)
    and not exists (select 1 from public.faturas where empresa_id = l.id)
    and not exists (select 1 from privado.comissoes where empresa_id = l.id);
end $$;

create function privado.encerrar_loja(p_id uuid, p_dono uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  tem_cobranca boolean := exists (select 1 from public.faturas where empresa_id = p_id)
    or exists (select 1 from privado.comissoes where empresa_id = p_id);
  loja public.perfis;
begin
  select * into loja from public.perfis where id = p_id;
  delete from public.avisos a using public.pedidos p where a.pedido_id = p.id and p.empresa_id = p_id;
  delete from public.avisos where empresa_id = p_id;
  insert into public.avisos (usuario_id, tipo, titulo, corpo)
  select usuario_id, 'equipe', loja.nome || ' saiu do iziFood', 'A loja foi encerrada por quem é dono.'
  from public.equipe where empresa_id = p_id and usuario_id <> p_dono;

  delete from public.pedido_links k using public.pedidos p where k.pedido_id = p.id and p.empresa_id = p_id;
  delete from public.pedido_itens i using public.pedidos p where i.pedido_id = p.id and p.empresa_id = p_id;
  delete from public.pedidos_cliente c using public.pedidos p where c.pedido_id = p.id and p.empresa_id = p_id;
  update public.pedidos set loja_telefone = '', loja_endereco = '' where empresa_id = p_id;

  delete from public.lojas where id = p_id;
  delete from public.equipe where empresa_id = p_id;
  delete from public.entregadores_fixos where empresa_id = p_id;
  delete from privado.convites where empresa_id = p_id;
  -- Quem tem cobrança registrada mantém o contato, para a fatura ter dono.
  update public.perfis set situacao = 'encerrado',
    telefone = case when tem_cobranca then telefone else '0000000000' end,
    endereco = case when tem_cobranca then endereco else 'Apagado' end
  where id = p_id;
end $$;

create function public.excluir_minha_conta() returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := auth.uid();
  fecham uuid[];
  impede text;
begin
  if eu is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  -- Trava os donos, para dois não saírem ao mesmo tempo, e os cadastros, para não entrar pedido no meio.
  perform 1 from privado.administradores order by id for update;
  perform 1 from public.equipe
  where papel = 'dono' and empresa_id in (select empresa_id from public.equipe where usuario_id = eu)
  order by empresa_id, usuario_id for update;
  fecham := array(select privado.lojas_so_de(eu));
  perform 1 from public.perfis where id = eu or id = any (fecham) order by id for update;
  impede := privado.impede_exclusao(eu);
  if impede is not null then
    raise exception '%', impede;
  end if;

  -- Avisos de outras pessoas que citam o nome de quem está saindo.
  delete from public.avisos a using public.perfis p
  where (p.id = eu or p.id = any (fecham)) and a.tipo = 'novo_cadastro'
    and a.corpo = p.nome || ', ' || p.cidade || ' - ' || p.uf;
  delete from public.avisos a using public.entregadores_fixos f, public.perfis p
  where f.entregador_id = eu and p.id = eu and a.empresa_id = f.empresa_id and a.tipo = 'equipe'
    and a.corpo = p.nome || ' aceitou seu convite.';
  delete from public.avisos a using public.equipe e
  where e.usuario_id = eu and a.empresa_id = e.empresa_id and a.tipo = 'equipe'
    and starts_with(a.corpo, e.nome || ' entrou como ');
  delete from public.avisos where pedido_id in (
    select id from public.pedidos where entregador_id = eu
    union select pedido_id from public.pedido_eventos where autor_id = eu and tipo = 'desistencia'
  );

  perform privado.encerrar_loja(x, eu) from unnest(fecham) x;
  update public.pedidos set entregador_id = null, entregador_nome = null, entregador_telefone = null,
    entregador_veiculo = null, entregador_placa = null
  where entregador_id = eu;
  update public.pedido_eventos set autor_id = null where autor_id = eu;
  -- Leva junto o perfil de entregador, a equipe, os avisos, os aparelhos e o login.
  delete from auth.users where id = eu;
  perform privado.limpar_encerradas();
end $$;

-- --------------------------------------------------------------------- admin

create or replace function public.admin_perfis() returns table (
  id uuid, tipo public.tipo_perfil, situacao text, nome text, telefone text, cidade text, uf text,
  endereco text, veiculo text, placa text, criado_em timestamptz, loja_slug text, vinculos text[],
  mensalidade_centavos integer, comissao_bps integer, preco_proprio boolean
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
        from privado.precos x where x.empresa_id = p.id order by x.id desc limit 1), false)
    from public.perfis p
    left join public.lojas l on l.id = p.id
    cross join lateral privado.preco(p.id, now()) v
    where p.situacao <> 'encerrado'
    order by p.criado_em desc
    limit 500;
end $$;

revoke execute on all functions in schema privado from public, anon, authenticated;
revoke execute on function public.apagar_meus_dados, public.resumo_exclusao, public.excluir_minha_conta
from public, anon, authenticated;
grant execute on function public.apagar_meus_dados to anon, authenticated;
grant execute on function public.resumo_exclusao, public.excluir_minha_conta to authenticated;
