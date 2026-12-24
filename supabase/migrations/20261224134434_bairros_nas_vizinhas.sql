-- Nas cidades vizinhas a loja também pode cobrar por bairro, como na dela.
-- [{"cidade": "Carangola", "uf": "MG", "preco_centavos": 1500, "bairros": [{"nome": "Centro", "preco_centavos": 1500}]}]
-- "bairros" é opcional. Com ele, preco_centavos guarda a menor taxa e quem é de outro bairro não pede.

create or replace function public.cidades_validas(lista jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(lista) <> 'array' then false else
    jsonb_array_length(lista) <= 30
    and not exists (
      select 1 from jsonb_array_elements(lista) c
      where jsonb_typeof(c) <> 'object'
        or jsonb_typeof(c -> 'cidade') is distinct from 'string'
        or length(c ->> 'cidade') not between 2 and 60
        or c ->> 'cidade' <> trim(c ->> 'cidade')
        or jsonb_typeof(c -> 'uf') is distinct from 'string'
        or c ->> 'uf' !~ '^[A-Z]{2}$'
        or jsonb_typeof(c -> 'preco_centavos') is distinct from 'number'
        or c ->> 'preco_centavos' !~ '^[0-9]{1,7}$'
        or case when not public.opcoes_validas(coalesce(c -> 'bairros', '[]')) then true else
          (c ->> 'preco_centavos')::int <> (
            select min((b ->> 'preco_centavos')::int) from jsonb_array_elements(c -> 'bairros') b)
        end
    )
    and jsonb_array_length(lista) = (
      select count(distinct public.chave_cidade(c ->> 'cidade', c ->> 'uf')) from jsonb_array_elements(lista) c)
  end
$$;

create or replace function privado.destino(loja public.lojas, dono public.perfis, p_cidade text, p_bairro text)
returns privado.destino_entrega
language plpgsql stable set search_path = '' as $$
declare
  d privado.destino_entrega;
  bairros jsonb;
begin
  if p_cidade is null or p_cidade = dono.cidade_chave then
    d.cidade := dono.cidade;
    d.uf := dono.uf;
    d.taxa := loja.taxa_centavos;
    d.resumo := trim(p_bairro);
    bairros := loja.bairros;
  else
    select c ->> 'cidade', c ->> 'uf', (c ->> 'preco_centavos')::int, c -> 'bairros'
      into d.cidade, d.uf, d.taxa, bairros
    from jsonb_array_elements(loja.cidades) c
    where public.chave_cidade(c ->> 'cidade', c ->> 'uf') = p_cidade;
    if d.cidade is null then
      raise exception 'Esta loja não entrega nessa cidade.';
    end if;
    -- destino_bairro guarda até 80 letras: se faltar espaço, quem encurta é o bairro.
    d.resumo := left(trim(p_bairro), 78 - length(d.cidade)) || ', ' || d.cidade;
  end if;
  if jsonb_array_length(bairros) > 0 then
    d.taxa := (select (b ->> 'preco_centavos')::int from jsonb_array_elements(bairros) b
      where b ->> 'nome' = trim(p_bairro));
  end if;
  return d;
end $$;
