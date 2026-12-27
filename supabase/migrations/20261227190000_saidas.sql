-- Uma saída com vários pedidos: a loja manda tudo junto e sabe quem levou cada um.

-- Só quando a própria loja entrega. Quem usa o app fica em entregador_nome.
alter table public.pedidos add column levado_por text check (char_length(levado_por) between 1 and 40);

/** Marca que os pedidos saíram juntos e devolve os que ficaram de fora. p_quem: o nome de quem levou, se a loja quiser dizer. */
create function public.sair_em_grupo(p_ids uuid[], p_quem text default null) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  quem text := nullif(left(btrim(p_quem), 40), '');
  um uuid;
  feitos uuid[] := '{}';
  motivo text;
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 50 then
    raise exception 'Escolha de 1 a 50 pedidos.';
  end if;
  for um in select id from public.pedidos where id = any (p_ids) and empresa_id in (select public.minhas_empresas()) order by empresa_id, numero for update loop
    begin
      perform public.sair_para_entrega(um);
      update public.pedidos set levado_por = quem where id = um;
      feitos := feitos || um;
    exception when raise_exception then
      motivo := sqlerrm;
    end;
  end loop;
  -- Nada saiu: a loja lê o motivo, em vez de uma lista.
  if cardinality(feitos) = 0 then
    raise exception '%', coalesce(motivo, 'Estes pedidos já foram atualizados.');
  end if;
  return array(select x from unnest(p_ids) x where x <> all (feitos));
end $$;

/** Chama os entregadores do app para vários pedidos de uma vez. */
create function public.chamar_em_grupo(p_ids uuid[], p_so_fixos boolean default false) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  um uuid;
  feitos uuid[] := '{}';
  motivo text;
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 50 then
    raise exception 'Escolha de 1 a 50 pedidos.';
  end if;
  for um in select id from public.pedidos where id = any (p_ids) and empresa_id in (select public.minhas_empresas()) and not retirada order by empresa_id, numero for update loop
    begin
      perform public.chamar_entregador(um, p_so_fixos);
      feitos := feitos || um;
    exception when raise_exception then
      motivo := sqlerrm;
    end;
  end loop;
  if cardinality(feitos) = 0 then
    raise exception '%', coalesce(motivo, 'Estes pedidos já foram atualizados.');
  end if;
  return array(select x from unnest(p_ids) x where x <> all (feitos));
end $$;

revoke execute on function public.sair_em_grupo, public.chamar_em_grupo from public, anon, authenticated;
grant execute on function public.sair_em_grupo, public.chamar_em_grupo to authenticated;
