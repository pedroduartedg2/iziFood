-- Os segredos do push nascem no servidor e ficam no Vault. Ninguém precisa copiar chave.

select vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text, 'push_segredo');

-- Só a função enviar-push usa. Na primeira vez ela manda o par de chaves que gerou, e vale o primeiro que chegar.
create function public.segredos_push(p_chaves jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_chaves is not null then
    perform pg_advisory_xact_lock(hashtextextended('push_chaves', 0));
    if not exists (select 1 from vault.decrypted_secrets where name = 'push_chaves') then
      perform vault.create_secret(p_chaves::text, 'push_chaves');
    end if;
  end if;
  return jsonb_build_object(
    'segredo', (select decrypted_secret from vault.decrypted_secrets where name = 'push_segredo'),
    'chaves', (select decrypted_secret::jsonb from vault.decrypted_secrets where name = 'push_chaves'));
end $$;

-- A parte pública, que o navegador pede para ligar as notificações.
create function public.chave_push() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret::jsonb ->> 'publica' from vault.decrypted_secrets where name = 'push_chaves'
$$;

revoke execute on function public.segredos_push, public.chave_push from public, anon, authenticated;
grant execute on function public.segredos_push to service_role;
grant execute on function public.chave_push to authenticated;
