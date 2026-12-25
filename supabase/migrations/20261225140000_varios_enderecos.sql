-- Mais de um endereço por pessoa, cada um com um apelido. O endereço das colunas continua sendo o último usado,
-- que é o que um aparelho com o app antigo aberto lê e grava.

-- Só entra o que conhecemos, no formato certo. Formato errado para tudo.
create function privado.conferir_enderecos(lista jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  e jsonb;
  certo jsonb;
  saida jsonb := '[]';
begin
  if jsonb_typeof(lista) is distinct from 'array' or jsonb_array_length(lista) > 50 then
    raise exception 'Dá para guardar até 50 endereços.' using errcode = '23514';
  end if;
  for e in select * from jsonb_array_elements(lista) loop
    certo := jsonb_build_object(
      'id', (e ->> 'id')::uuid,
      'apelido', trim(coalesce(e ->> 'apelido', '')),
      'endereco', trim(coalesce(e ->> 'endereco', '')),
      'bairro', trim(coalesce(e ->> 'bairro', '')),
      'cidade', nullif(e ->> 'cidade', ''),
      'complemento', trim(coalesce(e ->> 'complemento', '')));
    if certo ->> 'id' is null or length(certo ->> 'apelido') > 30 or length(certo ->> 'endereco') not between 3 and 200
      or length(certo ->> 'bairro') > 60 or length(certo ->> 'cidade') > 80 or length(certo ->> 'complemento') > 200 then
      raise exception 'Confira o endereço.' using errcode = '23514';
    end if;
    -- Latitude e longitude, só quando a pessoa disse que estava lá.
    if jsonb_typeof(e -> 'ponto') = 'array' then
      if jsonb_array_length(e -> 'ponto') <> 2 or not coalesce(
        (e -> 'ponto' ->> 0)::numeric between -90 and 90 and (e -> 'ponto' ->> 1)::numeric between -180 and 180, false) then
        raise exception 'Confira o local do endereço.' using errcode = '23514';
      end if;
      certo := certo || jsonb_build_object('ponto',
        jsonb_build_array(round((e -> 'ponto' ->> 0)::numeric, 5), round((e -> 'ponto' ->> 1)::numeric, 5)));
    end if;
    saida := saida || jsonb_build_array(certo);
  end loop;
  return saida;
end $$;
revoke execute on function privado.conferir_enderecos from public, anon, authenticated;

alter table privado.clientes add column enderecos jsonb not null default '[]';

drop function public.guardar_entrega(text, text, text, text, text, text);
create function public.guardar_entrega(
  p_nome text, p_telefone text, p_endereco text, p_bairro text, p_cidade text, p_complemento text,
  p_enderecos jsonb default null -- null, do app antigo, não mexe na lista
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  lista jsonb;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  if p_enderecos is not null then
    lista := privado.conferir_enderecos(p_enderecos);
  end if;
  insert into privado.clientes as c (id, nome, telefone, endereco, bairro, cidade, complemento, enderecos)
  values (auth.uid(), trim(p_nome), p_telefone, coalesce(trim(p_endereco), ''),
    coalesce(trim(p_bairro), ''), nullif(p_cidade, ''), coalesce(trim(p_complemento), ''), coalesce(lista, '[]'))
  on conflict (id) do update set nome = excluded.nome, telefone = excluded.telefone, endereco = excluded.endereco,
    bairro = excluded.bairro, cidade = excluded.cidade, complemento = excluded.complemento,
    enderecos = coalesce(lista, c.enderecos);
  -- Quem ainda não disse o nome na conta fica com este.
  if privado.nome_da_conta(auth.uid()) is null then
    insert into public.contas (id, nome) values (auth.uid(), trim(p_nome))
    on conflict (id) do update set nome = excluded.nome;
  end if;
end $$;
revoke execute on function public.guardar_entrega from public, anon, authenticated;
grant execute on function public.guardar_entrega to authenticated;
