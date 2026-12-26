-- A foto do item pode ser uma da galeria do próprio site, além das que a loja enviou para a pasta dela.
alter table public.produtos drop constraint produtos_check;
alter table public.produtos add constraint produtos_foto_check
  check (foto like loja_id::text || '/%' or foto ~ '^/(galeria|demonstracao)/[a-z0-9-]+\.webp$');
