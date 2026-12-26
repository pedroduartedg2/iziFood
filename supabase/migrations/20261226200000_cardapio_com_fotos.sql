-- O cardápio lido já entra com a foto da galeria. Quem garante que a foto é de lá ou da própria loja é a regra da tabela.
create or replace function public.adicionar_produtos(p_empresa_id uuid, p_itens jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  quantos integer;
begin
  perform privado.exigir_papel(p_empresa_id, 'gerente');
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 200 then
    raise exception 'Escolha de 1 a 200 itens.';
  end if;
  insert into public.produtos (loja_id, nome, descricao, categoria, preco_centavos, tamanhos, adicionais, foto, criado_em)
  select p_empresa_id, trim(x.i ->> 'nome'), nullif(trim(x.i ->> 'descricao'), ''), trim(x.i ->> 'categoria'), (x.i ->> 'preco_centavos')::int,
    coalesce(x.i -> 'tamanhos', '[]'), coalesce(x.i -> 'adicionais', '[]'), x.i ->> 'foto', now() + x.n * interval '1 millisecond'
  from jsonb_array_elements(p_itens) with ordinality x (i, n);
  get diagnostics quantos = row_count;
  return quantos;
end $$;
