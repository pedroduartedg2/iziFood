-- Freio contra enxurrada de pedidos falsos. O limite por telefone, dentro de pedir, cai trocando o número.
-- Este olha a rede de onde o pedido saiu. Pedido confirmado pela loja sai da conta.

create table privado.pedido_redes (
  pedido_id uuid primary key references public.pedidos (id) on delete cascade,
  rede inet not null,
  criado_em timestamptz not null default now()
);
alter table privado.pedido_redes enable row level security;
create index pedido_redes_rede on privado.pedido_redes (rede, criado_em);

/** A rede de quem chamou, ou null. No IPv6, uma casa inteira usa o mesmo /64. */
create function privado.rede_de_quem_chama() returns inet
language plpgsql stable set search_path = '' as $$
declare
  cabecalhos json;
  ip inet;
begin
  cabecalhos := nullif(current_setting('request.headers', true), '')::json;
  ip := trim(coalesce(cabecalhos ->> 'cf-connecting-ip', split_part(cabecalhos ->> 'x-forwarded-for', ',', 1)))::inet;
  return case when family(ip) = 6 then network(set_masklen(ip, 64)) else host(ip)::inet end;
exception when others then
  return null; -- sem endereço, o pedido segue: o freio nunca impede uma venda por engano dele
end $$;

create function privado.frear_pedidos() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  esta_rede inet := privado.rede_de_quem_chama();
begin
  if esta_rede is null then
    return null;
  end if;
  -- Um por vez em cada rede, para muitos ao mesmo tempo não passarem juntos.
  perform pg_advisory_xact_lock(hashtextextended('rede ' || esta_rede::text, 0));
  -- O endereço só serve para isto e não fica guardado.
  delete from privado.pedido_redes where criado_em < now() - interval '1 hour';
  if (
    select count(*) from privado.pedido_redes r join public.pedidos p on p.id = r.pedido_id
    where r.rede = esta_rede and r.criado_em > now() - interval '10 minutes' and p.status = 'recebido' and p.confirmado_em is null
  ) >= 10 then
    raise exception 'Muitos pedidos saíram da sua rede agora. Espere a loja confirmar e tente de novo em alguns minutos.';
  end if;
  insert into privado.pedido_redes (pedido_id, rede) values (new.id, esta_rede);
  return null;
end $$;

create trigger pedido_freia_rede after insert on public.pedidos
for each row when (new.origem = 'catalogo') execute function privado.frear_pedidos();

select cron.schedule('limpar-registros', '17 6 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  delete from privado.pedido_redes where criado_em < now() - interval '1 hour';
$$);

-- Tabela nova nasce fechada. Quem precisar dela entra com um grant escrito na migration.
-- Função continua nascendo aberta no Postgres: o teste seguranca_test acusa a que ficar aberta sem querer.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
