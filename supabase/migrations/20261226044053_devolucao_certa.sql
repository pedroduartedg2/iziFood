-- A devolução inteira sem cancelamento avisa a loja, e a do cartão diz quanto tempo o banco leva.

create or replace function public.mp_resultado(p_id uuid, p_situacao text, p_mp_id text default null, p_codigo text default null, p_vence_em timestamptz default null, p_motivo text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c privado.cobrancas_pix;
  pedido public.pedidos;
  fatura public.faturas;
  valor text;
  loja text;
begin
  -- Mesma ordem de travas de quem pede: primeiro o pedido ou a fatura, depois a cobrança.
  select f.* into fatura from public.faturas f
  where f.id = (select x.fatura_id from privado.cobrancas_pix x where x.id = p_id) for update;
  select p.* into pedido from public.pedidos p
  where p.id = (select x.pedido_id from privado.cobrancas_pix x where x.id = p_id) for update;
  select * into c from privado.cobrancas_pix where id = p_id for update;
  if c.id is null or c.situacao = p_situacao and p_situacao <> 'esperando' or c.situacao = 'devolvida'
    or c.situacao in ('paga', 'nao_devolvida') and p_situacao not in ('devolvida', 'nao_devolvida')
    or c.situacao in ('vencida', 'cancelada', 'recusada') and p_situacao not in ('paga', 'devolvida') then
    return;
  end if;
  update privado.cobrancas_pix set situacao = p_situacao, mp_id = coalesce(p_mp_id, mp_id),
    -- No cartão, esperar sem código é estar em análise.
    codigo = case when p_situacao = 'esperando' then case when c.credito then p_codigo else coalesce(p_codigo, codigo) end end,
    motivo = left(p_motivo, 80),
    vence_em = coalesce(p_vence_em, vence_em), conferida_em = now()
  where id = p_id;
  valor := 'R$ ' || replace(to_char(c.centavos / 100.0, 'FM999990.00'), '.', ',');

  if fatura.id is not null then
    if p_situacao = 'paga' then
      select p.nome into loja from public.perfis p where p.id = fatura.empresa_id;
      if fatura.paga_em is not null then
        perform privado.avisar_admins('fatura_paga', loja || ' pagou a fatura duas vezes',
          'Caiu também um Pix de ' || valor || '. Devolva pelo app do Mercado Pago.');
        return;
      end if;
      update public.faturas set paga_em = now() where id = fatura.id;
      perform privado.avisar_admins('fatura_paga', 'Fatura paga: ' || valor, loja || ', pelo Mercado Pago.');
      perform privado.avisar_equipe(fatura.empresa_id, 'fatura', 'Pagamento confirmado', 'Recebemos sua fatura. Obrigado!', null, 'dono');
    end if;
  elsif p_situacao = 'nao_devolvida' then
    update public.pedidos set pix_automatico = false where id = pedido.id;
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', case when c.credito then 'Devolva o cartão do pedido nº ' else 'Devolva o Pix do pedido nº ' end || pedido.numero,
      'O Mercado Pago não deixou devolver ' || valor || '. Pode faltar saldo. Devolva pelo app do Mercado Pago.', pedido.id, 'dono');
  elsif p_situacao = 'devolvida' and pedido.status <> 'cancelado' then
    -- Ninguém cancelou, e voltou tudo: a loja pode estar entregando de graça sem saber.
    perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'O pagamento do pedido nº ' || pedido.numero || ' voltou inteiro',
      valor || ' voltaram para quem pagou, e o pedido não foi cancelado. Se não foi você que devolveu, combine o pagamento com a pessoa.', pedido.id, 'dono');
  elsif p_situacao = 'recusada' then
    if c.situacao = 'esperando' and c.codigo is null and not privado.cobranca_sobrou(c, pedido) then
      perform privado.recado_ao_cliente(pedido.id, 'O cartão não foi aprovado', 'Toque para tentar outro cartão ou pagar de outro jeito.');
    end if;
  elsif p_situacao = 'paga' then
    if c.credito and pedido.status = 'entregue' then
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ' pago duas vezes',
        'Caiu também ' || valor || ' no cartão pelo app. Devolva pelo app do Mercado Pago.', pedido.id);
      return;
    end if;
    if pedido.origem = 'balcao' and pedido.pago_em is not null then
      -- Quem atendeu já tinha recebido de outro jeito. Não dá para saber qual dos dois devolver.
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', 'Pedido nº ' || pedido.numero || ' pago duas vezes',
        'Caiu também um Pix de ' || valor || '. Devolva pelo app do Mercado Pago.', pedido.id);
      return;
    end if;
    update public.pedidos set pix_automatico = true,
      pix_confirmado_em = case when privado.falta_pagar_pix(pedido) or c.credito and status <> 'cancelado' then now() else pix_confirmado_em end,
      pago_em = case when origem = 'balcao' and status <> 'cancelado' then now() else pago_em end,
      pagamento = case when status = 'cancelado' then pagamento when c.credito then 'credito' else 'pix' end, atualizado_em = now()
    where id = pedido.id;
    if privado.falta_pagar_pix(pedido) or c.credito and pedido.status <> 'cancelado' then
      perform privado.registrar(pedido.id, 'pix_confirmado');
      perform privado.avisar_equipe(pedido.empresa_id, 'pix', case when c.credito then 'Cartão aprovado: ' else 'Pix recebido: ' end || valor,
        'Pedido nº ' || pedido.numero || case when pedido.origem = 'balcao' then ', do balcão.'
          when pedido.agendado_para is not null and pedido.lembrado_em is null then ', com hora marcada.'
          -- A pessoa tinha trocado para pagar na entrega, e o cartão passou no último segundo.
          when pedido.pagamento = 'cartao' then '. Já está pago: não cobre na entrega.'
          else '. Já pode preparar.' end, pedido.id);
    end if;
  end if;
end $$;

create or replace function privado.novidade_do_pedido(antes public.pedidos, agora public.pedidos) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when agora.status <> antes.status and agora.status = 'cancelado' then jsonb_build_object('fim', true,
      'titulo', case agora.fim_automatico when 'sem_resposta' then 'A loja não respondeu' when 'sem_pagamento' then 'Pedido cancelado, faltou pagar' else 'Pedido cancelado' end, 'corpo', case
        when agora.fim_automatico = 'sem_resposta' then agora.loja_nome || ' não respondeu a tempo. Nada foi cobrado, e você pode pedir em outra loja.'
        when agora.fim_automatico = 'sem_pagamento' then 'O tempo para pagar acabou. Se ainda quiser, é só pedir de novo.'
        when agora.motivo is not null then concat_ws(' ', privado.texto_do_motivo(agora.motivo), case
          when agora.pix_automatico and agora.pagamento = 'credito' then 'O valor volta sozinho para o seu cartão. O banco pode levar até duas faturas para mostrar.'
          when agora.pix_automatico then 'O valor volta sozinho para você.'
          when agora.pix_informado_em is not null or agora.pix_confirmado_em is not null then 'Fale com ' || agora.loja_nome || ' para receber o valor de volta.'
          else 'Nada foi cobrado.' end)
        when agora.pix_automatico and agora.pagamento = 'credito' then 'O valor volta sozinho para o seu cartão. O banco pode levar até duas faturas para mostrar.'
        when agora.pix_automatico then 'O Pix volta sozinho para a sua conta.'
        when agora.pagamento = 'credito' and agora.pix_confirmado_em is not null then 'Fale com ' || agora.loja_nome || ' para receber o valor de volta.'
        when agora.pix_informado_em is not null or agora.pix_confirmado_em is not null
          then 'Fale com ' || agora.loja_nome || ' para receber o Pix de volta.'
        when agora.confirmado_em is not null then agora.loja_nome || ' cancelou o pedido. Se tiver dúvida, fale com a loja.'
        else agora.loja_nome || ' não pôde aceitar. Nada será cobrado.' end)
    when agora.status <> antes.status and agora.status = 'entregue' then
      jsonb_build_object('fim', true, 'titulo', case when agora.retirada then 'Pedido retirado' else 'Pedido entregue' end, 'corpo', 'Bom apetite!')
    when agora.status <> antes.status and agora.status = 'nao_entregue' then
      jsonb_build_object('fim', true, 'titulo', 'Não conseguimos entregar', 'corpo', 'Fale com ' || agora.loja_nome || ' para resolver.')
    when agora.status <> antes.status and agora.status = 'coletado' then
      jsonb_build_object('fim', false, 'titulo', 'Saiu para entrega',
        'corpo', coalesce(split_part(agora.entregador_nome, ' ', 1), agora.loja_nome) || ' está indo até você.'
          || coalesce(' Na entrega, diga o código ' || case when agora.entregador_id is not null then (select e.codigo from privado.codigos_entrega e where e.pedido_id = agora.id) end || '.', ''))
    when agora.retirada and agora.pronto and not antes.pronto then
      jsonb_build_object('fim', false, 'titulo', 'Pedido pronto', 'corpo', 'Pode buscar em ' || agora.loja_nome || '.')
    when antes.confirmado_em is null and agora.confirmado_em is not null then case
      when agora.pagamento = 'pix' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta o Pix',
          'corpo', 'Toque para pagar e ' || agora.loja_nome || ' começar a preparar.')
      when agora.pagamento = 'credito' and agora.pix_confirmado_em is null then
        jsonb_build_object('fim', false, 'titulo', 'Pedido aceito, falta pagar',
          'corpo', 'Toque para colocar o cartão e ' || agora.loja_nome || ' começar a preparar.')
      else jsonb_build_object('fim', false, 'titulo', 'Pedido aceito', 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando.' || privado.frase_da_previsao(agora) else ' prepara para o horário marcado.' end) end
    when antes.pix_confirmado_em is null and agora.pix_confirmado_em is not null then
      jsonb_build_object('fim', false, 'titulo', case agora.pagamento when 'credito' then 'Pagamento aprovado' else 'Pix recebido' end, 'corpo', agora.loja_nome
        || case when agora.agendado_para is null then ' está preparando seu pedido.' || privado.frase_da_previsao(agora) else ' prepara para o horário marcado.' end)
  end
$$;
