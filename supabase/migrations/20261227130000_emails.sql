-- O que é importante também chega por e-mail, para quem ainda não ligou os avisos no celular.
-- A fila fica aqui, e a função emails envia pelo Resend. Sem a chave dele, a fila espera até vencer.

create table privado.emails (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  app text not null,
  tipo text not null,
  titulo text not null,
  corpo text not null,
  botao text not null,
  criado_em timestamptz not null default now(),
  proxima_em timestamptz not null default now(),
  vence_em timestamptz not null default now() + interval '2 days',
  tentativas integer not null default 0,
  enviado_em timestamptz
);
alter table privado.emails enable row level security;
create index emails_na_fila on privado.emails (proxima_em) where enviado_em is null;
create index emails_usuario on privado.emails (usuario_id, tipo);

-- ------------------------------------------------------------------- o que vira e-mail

create function privado.avisos_por_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Quem mexe no preço costuma corrigir em seguida. Só o último vale.
  delete from privado.emails e using novos n
  where n.tipo = 'preco' and e.tipo = 'preco' and e.usuario_id = n.usuario_id and e.enviado_em is null;

  insert into privado.emails (usuario_id, app, tipo, titulo, corpo, botao, proxima_em, vence_em)
  select n.usuario_id, n.app, n.tipo,
    case
      when n.tipo = 'cadastro' and p.situacao = 'aprovado' then case when n.empresa_id is null then 'Seu cadastro foi aprovado' else 'Sua loja foi aprovada' end
      else n.titulo end,
    case
      when n.tipo = 'cadastro' and p.situacao = 'aprovado' and n.empresa_id is null
        then 'Você já pode fazer entregas pelo iziFood. Abra o app, ligue os avisos no celular e fique online para receber as entregas da sua cidade.'
      when n.tipo = 'cadastro' and p.situacao = 'aprovado'
        then p.nome || ' já pode receber pedidos. Antes de divulgar o link, confira o horário, a taxa de entrega e o cardápio. E ligue os avisos no celular, para saber na hora quando chegar um pedido.'
      -- Sem o nome nem o bairro de quem pediu: o e-mail passa por outro serviço.
      when n.tipo = 'novo_pedido'
        then 'Abra o app para aceitar. Este e-mail só foi enviado porque nenhum celular da loja está com os avisos ligados.'
      else n.corpo end,
    case n.tipo
      when 'novo_pedido' then 'Ver o pedido' when 'novo_cadastro' then 'Ver o cadastro' when 'equipe' then 'Abrir o app'
      when 'fatura' then 'Ver a fatura' when 'preco' then 'Ver o preço novo' when 'whatsapp' then 'Conectar de novo'
      when 'cadastro' then case when n.empresa_id is null then 'Abrir o app' else 'Abrir minha loja' end
      else 'Ver a cobrança' end,
    now() + case n.tipo when 'preco' then interval '10 minutes' else interval '0' end,
    now() + case n.tipo when 'novo_pedido' then interval '20 minutes' else interval '2 days' end
  from novos n
  left join public.perfis p on p.id = coalesce(n.empresa_id, n.usuario_id)
  where not exists (select 1 from public.lojas l where l.id = n.empresa_id and l.demonstracao)
    and (
      n.pedido_id is null and n.tipo in ('cadastro', 'fatura', 'preco', 'equipe', 'whatsapp', 'novo_cadastro', 'fatura_informada', 'fatura_recusada')
      -- Pedido novo só vai por e-mail se não houver outro jeito, para quem é dono e no máximo um por hora.
      or n.tipo = 'novo_pedido'
        and exists (select 1 from public.equipe e where e.empresa_id = n.empresa_id and e.usuario_id = n.usuario_id and e.papel = 'dono')
        and not exists (
          select 1 from public.equipe e join public.dispositivos d on d.usuario_id = e.usuario_id
          where e.empresa_id = n.empresa_id and (d.app is null or d.app in ('loja', 'cliente')))
        and not exists (
          select 1 from privado.emails m
          where m.usuario_id = n.usuario_id and m.tipo = 'novo_pedido' and m.criado_em > now() - interval '1 hour')
    );
  return null;
end $$;
create trigger avisos_email after insert on public.avisos
  referencing new table as novos for each statement execute function privado.avisos_por_email();

-- Chegou o cadastro: a pessoa sabe que deu certo e o que acontece agora.
create function privado.email_do_cadastro() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  loja boolean := tg_table_name = 'equipe';
  quem uuid;
  perfil public.perfis;
begin
  if loja then
    quem := new.usuario_id;
    select * into perfil from public.perfis where id = new.empresa_id;
  else
    quem := new.entregador_id;
    select * into perfil from public.perfis where id = new.entregador_id;
  end if;
  if perfil.situacao = 'pendente' then
    insert into privado.emails (usuario_id, app, tipo, titulo, corpo, botao)
    values (quem, case when loja then 'loja' else 'entregador' end, 'recebido', 'Recebemos o seu cadastro',
      case when loja
        then perfil.nome || ' está em análise. Você recebe outro e-mail quando for aprovada. Enquanto isso, já dá para montar o cardápio.'
        else 'Estamos conferindo os seus dados. Você recebe outro e-mail quando o cadastro for aprovado.' end,
      case when loja then 'Montar o cardápio' else 'Abrir o app' end);
  end if;
  return null;
end $$;
create trigger equipe_email after insert on public.equipe
  for each row when (new.papel = 'dono') execute function privado.email_do_cadastro();
create trigger documentos_email after insert on privado.entregador_documentos
  for each row execute function privado.email_do_cadastro();

-- ------------------------------------------------------------------------------ enviar

-- Entrega os próximos da fila e já marca a tentativa seguinte, cada vez mais longe. Sem e-mail confirmado, espera.
create function public.emails_da_vez()
returns table (id bigint, para text, app text, tipo text, titulo text, corpo text, botao text)
language sql security definer set search_path = '' as $$
  with vez as (
    select e.id, u.email from privado.emails e join auth.users u on u.id = e.usuario_id
    where e.enviado_em is null and e.proxima_em <= now() and e.vence_em > now() and u.email_confirmed_at is not null
    order by e.tipo <> 'novo_pedido', e.id limit 20
    for update of e skip locked
  )
  update privado.emails e set tentativas = e.tentativas + 1, proxima_em = now() + interval '3 minutes' * power(2, least(e.tentativas, 7))
  from vez where e.id = vez.id
  returning e.id, vez.email::text, e.app, e.tipo, e.titulo, e.corpo, e.botao
$$;

create function public.email_enviado(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  update privado.emails set enviado_em = now() where id = p_id
$$;

create function privado.mandar_emails() returns void
language plpgsql security definer set search_path = '' as $$
declare
  url text;
  segredo text;
begin
  if not exists (
    select 1 from privado.emails e join auth.users u on u.id = e.usuario_id
    where e.enviado_em is null and e.proxima_em <= now() and e.vence_em > now() and u.email_confirmed_at is not null
  ) then
    return;
  end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into segredo from vault.decrypted_secrets where name = 'push_segredo';
  if url is not null and segredo is not null then
    perform net.http_post(
      url := regexp_replace(url, '/enviar-push/?$', '/emails'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-segredo', segredo),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  end if;
end $$;

revoke execute on function privado.avisos_por_email, privado.email_do_cadastro, privado.mandar_emails, public.emails_da_vez, public.email_enviado
  from public, anon, authenticated;
grant execute on function public.emails_da_vez, public.email_enviado to service_role;

select cron.schedule('mandar-emails', '* * * * *', 'select privado.mandar_emails()');
select cron.schedule('limpar-emails', '27 6 * * *', $$delete from privado.emails where criado_em < now() - interval '7 days'$$);
