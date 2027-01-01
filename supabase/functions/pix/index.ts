// Tudo que fala com o Mercado Pago passa por aqui. As regras e o estado ficam no banco (migrations pix_automatico, fatura_automatica, cartao_no_app, cartao_guardado, pagar_ao_fechar e renovacao_automatica).
// GET com ?code: a loja voltou da autorização. POST com x-signature: aviso do Mercado Pago.
// POST com x-segredo: o banco. Outros POST: o app, com { acao }.
import { createClient } from "npm:@supabase/supabase-js@2";

const MERCADO_PAGO = "https://api.mercadopago.com";
const SITE = "https://izifood.app";

const env = (nome: string) => {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta o segredo ${nome}`);
  return valor;
};
const configurado = () => Boolean(Deno.env.get("MP_CLIENT_ID") && Deno.env.get("MP_CLIENT_SECRET"));
/** Cadastrado no Mercado Pago como URL de redirecionamento e de notificações. */
const endereco = () => `${env("SUPABASE_URL")}/functions/v1/pix`;

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const responder = (status: number, corpo: unknown) => Response.json(corpo, { status, headers: cors });
const semSessao = { auth: { persistSession: false, autoRefreshToken: false } };
const banco = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), semSessao);

async function rpc<T = void>(funcao: string, parametros: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await banco.rpc(funcao, parametros);
  if (error) throw new Error(`${funcao}: ${error.message}`);
  return data as T;
}

interface Acesso {
  access_token: string;
  refresh_token: string;
}
interface Conta {
  mp_usuario: string;
  acesso: Acesso;
}
interface Cobranca {
  id: string;
  mp_id: string | null;
  situacao: string;
  centavos: number;
  loja: string;
  mp_usuario: string;
  /** Vazio quando a cobrança é da fatura da loja. */
  numero: number | null;
  /** Mês da fatura. Ela cai na conta de quem opera o iziFood, e não na da loja. */
  fatura: string | null;
  vencida: boolean | null;
  /** O pedido não espera mais este pagamento. */
  fechar: boolean;
  /** O pedido foi cancelado: o que caiu volta para quem pagou. */
  devolver: boolean;
  /** A loja ainda não viu o pedido: o cartão só reserva o valor. */
  reservar: boolean;
  /** A loja aceitou, e o valor reservado já pode ser cobrado. */
  capturar: boolean;
  /** Quanto já voltou, porque a loja tirou algum item. */
  devolvido: number;
  /** Cartão de crédito. O resto é Pix. */
  credito: boolean;
  loja_nome: string | null;
  criada_em: string;
  /** E-mail da conta de quem pediu para guardar este cartão. */
  guardar: string | null;
  /** Pago com um cartão que já estava guardado. */
  guardado: { cliente: string; bandeira: string } | null;
}
/** O que o formulário do Mercado Pago entrega no navegador. O número do cartão nunca passa por aqui, e nada disto é guardado. */
interface Cartao {
  token: string;
  /** Os dois vêm vazios quando o cartão já estava guardado. */
  bandeira: string;
  email: string;
  documento?: { type: string; number: string };
  /** Identifica o navegador para a análise de fraude deles. */
  aparelho?: string;
}
/** ate: com quanto a cobrança fica. tentar: falso logo depois de uma tentativa. null: não há diferença para devolver. */
type Parte = { ate: number; centavos: number; tentar: boolean } | null;
interface Ordem {
  id: string;
  status: string;
  status_detail: string;
  external_reference?: string;
  transactions?: {
    payments?: {
      id?: string;
      status?: string;
      status_detail?: string;
      refunded_amount?: string;
      date_of_expiration?: string;
      payment_method?: { qr_code?: string; transaction_security?: { url?: string } };
    }[];
    refunds?: { amount?: string; status?: string }[];
  };
}

/** O Mercado Pago entendeu o pedido e disse não. Tentar igual de novo não adianta. */
class Recusado extends Error {
  constructor(readonly status: number, readonly texto: string) {
    super(`Mercado Pago ${status}: ${texto.slice(0, 300)}`);
  }
}

interface Opcoes {
  acesso?: string;
  /** Repetir com a mesma chave não cobra de novo. */
  chave?: string;
  corpo?: unknown;
  aparelho?: string;
  metodo?: "DELETE" | "PUT";
}
async function mercadoPago<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  const resposta = await fetch(MERCADO_PAGO + caminho, {
    method: opcoes.metodo ?? (opcoes.chave || opcoes.corpo ? "POST" : "GET"),
    headers: {
      "content-type": "application/json",
      ...(opcoes.acesso && { authorization: `Bearer ${opcoes.acesso}` }),
      ...(opcoes.chave && { "x-idempotency-key": opcoes.chave }),
      ...(opcoes.aparelho && { "x-meli-session-id": opcoes.aparelho }),
    },
    body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (resposta.ok) return await resposta.json();
  const texto = await resposta.text();
  // 408, 409, 423 e 429 passam com o tempo, como os erros do lado deles.
  if (resposta.status >= 500 || [408, 409, 423, 429].includes(resposta.status)) {
    throw new Error(`Mercado Pago ${resposta.status}: ${texto.slice(0, 300)}`);
  }
  throw new Recusado(resposta.status, texto);
}

/** Conversa em nome de quem recebe. Se o acesso não vale mais, a ligação da loja cai e o dono é avisado. */
async function comoConta<T>(c: Cobranca, conta: Conta, caminho: string, opcoes: Opcoes = {}): Promise<T> {
  try {
    return await mercadoPago<T>(caminho, { acesso: conta.acesso.access_token, ...opcoes });
  } catch (erro) {
    if (erro instanceof Recusado && erro.status === 401 && !c.fatura) {
      await rpc("mp_conta_caiu", { p_loja: c.loja, p_mp_usuario: c.mp_usuario });
    }
    throw erro;
  }
}

async function contaDa(c: Pick<Cobranca, "loja" | "mp_usuario" | "fatura">): Promise<Conta | null> {
  if (c.fatura) {
    const access_token = Deno.env.get("MP_ACCESS_TOKEN");
    return access_token ? { mp_usuario: c.mp_usuario, acesso: { access_token, refresh_token: "" } } : null;
  }
  const conta = await rpc<Conta | null>("mp_conta", { p_loja: c.loja });
  return conta?.mp_usuario === c.mp_usuario ? conta : null; // a loja pode ter trocado de conta
}

/** Quanto já voltou para quem pagou, somando o que está a caminho. */
const jaVoltou = (o: Ordem) => {
  const centavos = (valor?: string) => Math.round(Number(valor ?? 0) * 100) || 0;
  const lista = (o.transactions?.refunds ?? []).filter((r) => !/fail|cancel|reject/.test(r.status ?? ""));
  return Math.max(lista.reduce((soma, r) => soma + centavos(r.amount), 0), centavos(o.transactions?.payments?.[0]?.refunded_amount));
};

/** null: ainda não dá para dizer nada novo. */
function situacaoDa(o: Ordem): string | null {
  if (o.status === "refunded" || o.status_detail === "refunded") return "devolvida";
  if (o.status === "processed") return "paga";
  if (o.status_detail === "expired") return "vencida";
  if (o.status === "canceled" || o.status === "failed") return "cancelada";
  return o.status === "action_required" ? "esperando" : null;
}

/** O banco aprovou e segurou o valor. Falta cobrar ou liberar, em até 5 dias. */
const soReservada = (o: Ordem) => o.status === "action_required" && o.status_detail === "waiting_capture";

/** No cartão, o banco pode aprovar na hora, recusar, pedir uma confirmação da pessoa ou deixar em análise. */
function situacaoDoCartao(o: Ordem): string | null {
  if (soReservada(o)) return "reservada";
  if (["failed", "expired"].includes(o.status) || /expired/.test(o.status_detail)) return "recusada";
  if (["processing", "in_review", "created"].includes(o.status)) return "esperando";
  return situacaoDa(o);
}

async function registrar(c: Cobranca, o: Ordem) {
  const voltou = jaVoltou(o);
  if (voltou || /refund/.test(o.status + o.status_detail)) {
    const { payments, refunds } = o.transactions ?? {};
    console.log("devolução", c.id, o.status, o.status_detail, payments?.[0]?.refunded_amount, JSON.stringify(refunds?.map((r) => [r.amount, r.status])));
  }
  // Voltou só a parte do item que faltou: o resto continua pago.
  if (c.situacao === "paga" && (voltou ? voltou < c.centavos : c.devolvido && !c.devolver)) return "paga";
  const pagamento = o.transactions?.payments?.[0];
  if (c.credito) {
    const situacao = situacaoDoCartao(o);
    if (!situacao) return null;
    const confirmar = pagamento?.payment_method?.transaction_security?.url;
    await rpc("mp_resultado", {
      p_id: c.id, p_situacao: situacao, p_mp_id: o.id,
      p_codigo: o.status === "action_required" && confirmar?.startsWith("https://") ? confirmar : null,
      p_motivo: situacao === "recusada" ? (pagamento?.status_detail ?? o.status_detail) : null,
    });
    return situacao;
  }
  const codigo = pagamento?.payment_method?.qr_code ?? null;
  const situacao = situacaoDa(o);
  if (!situacao || (situacao === "esperando" && !codigo && !c.mp_id)) return null;
  await rpc("mp_resultado", {
    p_id: c.id, p_situacao: situacao, p_mp_id: o.id, p_codigo: codigo, p_vence_em: pagamento?.date_of_expiration ?? null,
  });
  return situacao;
}

/** false: o cliente não ficou com um código para pagar. */
async function criar(id: string): Promise<boolean> {
  const c = await rpc<Cobranca>("mp_cobranca", { p_id: id });
  try {
    const conta = await contaDa(c);
    if (!conta) throw new Error("Conta desligada no meio do caminho");
    const valor = (c.centavos / 100).toFixed(2);
    let ordem = await comoConta<Ordem>(c, conta, "/v1/orders", { chave: c.id, corpo: {
      type: "online",
      processing_mode: "automatic",
      external_reference: c.id,
      description: c.fatura ? `Fatura iziFood ${c.fatura}` : `Pedido ${c.numero}`,
      total_amount: valor,
      // O Mercado Pago exige um e-mail, e quem pede no iziFood não informa o seu. Este endereço não recebe mensagens.
      payer: { email: `${c.fatura ? "fatura" : "pedido"}-${c.id}@${new URL(SITE).host}` },
      transactions: {
        payments: [{ amount: valor, payment_method: { id: "pix", type: "bank_transfer" }, expiration_time: c.fatura ? "P1D" : "PT1H" }],
      },
    } });
    // Eles podem criar primeiro e montar o código um instante depois.
    for (let i = 0; !(await registrar(c, ordem)); i++) {
      if (i === 4) throw new Error(`Sem código: ${ordem.status} ${ordem.status_detail}`);
      await new Promise((r) => setTimeout(r, 1000));
      ordem = await comoConta<Ordem>(c, conta, `/v1/orders/${ordem.id}`);
    }
  } catch (erro) {
    console.error("criar cobrança", c.id, erro);
    // Um "não" encerra a tentativa. Queda de rede fica para a próxima, com a mesma referência.
    if (erro instanceof Recusado) {
      await rpc("mp_resultado", { p_id: c.id, p_situacao: "cancelada" });
      if (c.fatura) await rpc("mp_fatura_recusada");
    }
    return false;
  }
  // O pedido pode ter sido cancelado enquanto o código nascia.
  if ((await rpc<Cobranca>("mp_cobranca", { p_id: id })).fechar) await acertar(id);
  return true;
}

/** Na fatura do cartão aparece o nome da loja: compra que a pessoa reconhece não vira contestação. */
const nomeNaFatura = (loja: string | null) =>
  (loja ?? "").normalize("NFD").replace(/[^A-Za-z0-9 ]/g, "").replace(/ +/g, " ").trim().slice(0, 13).trim() || "iziFood";

async function criarNoCartao(id: string, cartao: Cartao) {
  const c = await rpc<Cobranca>("mp_cobranca", { p_id: id });
  const conta = await contaDa(c);
  if (!conta) return void (await rpc("mp_resultado", { p_id: id, p_situacao: "cancelada" }));
  const valor = (c.centavos / 100).toFixed(2);
  const enviar = () => comoConta<Ordem>(c, conta, "/v1/orders", {
    chave: c.id,
    aparelho: cartao.aparelho,
    corpo: {
      type: "online",
      processing_mode: "automatic",
      capture_mode: c.reservar ? "manual" : "automatic_async",
      external_reference: c.id,
      description: `Pedido ${c.numero}`,
      total_amount: valor,
      payer: c.guardado ? { customer_id: c.guardado.cliente } : { email: cartao.email, ...(cartao.documento && { identification: cartao.documento }) },
      // Se a compra parecer arriscada, o banco confirma com a pessoa. Confirmada, a fraude deixa de ser da loja.
      config: { online: { transaction_security: { validation: "on_fraud_risk", liability_shift: "required" } } },
      transactions: {
        payments: [{
          amount: valor,
          payment_method: {
            id: c.guardado?.bandeira ?? cartao.bandeira, type: "credit_card", token: cartao.token, installments: 1, statement_descriptor: nomeNaFatura(c.loja_nome),
          },
        }],
      },
    },
  });
  try {
    // Caiu a conexão: a mesma chave traz a resposta da primeira vez, sem cobrar de novo.
    const ordem = await enviar().catch((erro) => {
      if (erro instanceof Recusado) throw erro;
      return enviar();
    });
    const situacao = await registrar(c, ordem);
    // O pagamento já está resolvido: se não der para guardar, a pessoa só digita de novo na próxima.
    if (c.guardar && situacao !== "recusada") await guardarCartao(c, conta, cartao).catch((erro) => console.error("guardar cartão", id, erro));
  } catch (erro) {
    if (!(erro instanceof Recusado)) return void console.error("cartão sem resposta", id, erro); // acertar pergunta depois
    // 402: a cobrança existe, e o cartão não passou.
    const ordem = erro.status === 402 ? ordemRecusada(erro.texto) ?? (await procurar(c, conta).catch(() => null)) : null;
    if (ordem && (await registrar(c, ordem))) return;
    if (erro.status !== 402) console.error("cartão", id, erro);
    await rpc("mp_resultado", { p_id: id, p_situacao: erro.status === 401 ? "cancelada" : "recusada" });
  }
  if ((await rpc<Cobranca>("mp_cobranca", { p_id: id })).fechar) await acertar(id);
}

interface CartaoDeles {
  id: string;
  last_four_digits: string;
  expiration_month: number;
  expiration_year: number;
  payment_method?: { id?: string; payment_type_id?: string };
  security_code?: { length?: number };
}

// Guardar é um extra: por aqui, um erro nunca desliga a conta da loja, como faz comoConta.
async function guardarCartao(c: Cobranca, conta: Conta, cartao: Cartao) {
  const cliente = await clienteDeles(c, conta);
  const novo = await mercadoPago<CartaoDeles>(`/v1/customers/${cliente}/cards`, { acesso: conta.acesso.access_token, corpo: { token: cartao.token } });
  await rpc("mp_guardar_cartao", {
    p_cobranca: c.id, p_cliente: cliente, p_cartao: String(novo.id), p_bandeira: novo.payment_method?.id ?? cartao.bandeira,
    p_final: novo.last_four_digits, p_mes: novo.expiration_month, p_ano: novo.expiration_year, p_digitos: novo.security_code?.length === 4 ? 4 : 3,
  });
}

/** O cadastro da pessoa na conta da loja. Quem já tem um é reconhecido pelo e-mail. */
async function clienteDeles(c: Cobranca, conta: Conta): Promise<string> {
  const acesso = conta.acesso.access_token;
  try {
    return (await mercadoPago<{ id: string }>("/v1/customers", { acesso, corpo: { email: c.guardar } })).id;
  } catch (erro) {
    if (!(erro instanceof Recusado) || erro.status !== 400) throw erro;
    const { results } = await mercadoPago<{ results?: { id: string }[] }>(`/v1/customers/search?${new URLSearchParams({ email: c.guardar! })}`, { acesso });
    if (!results?.[0]) throw erro;
    return results[0].id;
  }
}

/** A pessoa apagou o cartão, excluiu a conta ou o pagamento não passou. */
async function apagarCartao(id: string) {
  const k = await rpc<{ loja: string; mp_usuario: string; cliente: string; cartao: string } | null>("mp_cartao_apagar", { p_id: id });
  if (!k) return;
  const conta = await contaDa({ ...k, fatura: null });
  if (!conta) return;
  try {
    await mercadoPago(`/v1/customers/${k.cliente}/cards/${k.cartao}`, { acesso: conta.acesso.access_token, metodo: "DELETE" });
  } catch (erro) {
    // 404: já não está lá.
    if (!(erro instanceof Recusado && erro.status === 404)) throw erro;
  }
  await rpc("mp_cartao_apagado", { p_id: id });
}

function ordemRecusada(texto: string): Ordem | null {
  try {
    const { data } = JSON.parse(texto) as { data?: Ordem };
    return data?.id && data.status ? data : null;
  } catch {
    return null;
  }
}

/** A resposta se perdeu: procura pela nossa referência. */
async function procurar(c: Cobranca, conta: Conta): Promise<Ordem | null> {
  const criada = new Date(c.criada_em).getTime();
  const busca = new URLSearchParams({
    begin_date: new Date(criada - 3600_000).toISOString(),
    end_date: new Date(criada + 86400_000).toISOString(),
    external_reference: c.id,
  });
  const { data } = await comoConta<{ data?: Ordem[] }>(c, conta, `/v1/orders?${busca}`);
  return data?.find((o) => o.external_reference === c.id) ?? null;
}

/** Deixa a cobrança igual ao que aconteceu: confere, fecha o que sobrou aberto e devolve o que não era para receber. */
async function acertar(id: string) {
  const c = await rpc<Cobranca | null>("mp_cobranca", { p_id: id });
  if (!c || (!c.mp_id && !c.credito)) return;
  const conta = await contaDa(c);
  if (!conta) {
    // Sem acesso não dá para perguntar. Encerra só o que já não muda mais.
    if (c.situacao === "reservada") return void (await rpc("mp_resultado", { p_id: id, p_situacao: "cancelada" })); // o banco libera sozinho
    if (c.situacao === "paga") {
      const parte = await rpc<Parte>("mp_reservar_parte", { p_id: id });
      if (parte) await rpc("mp_parte_feita", { p_id: id, p_ate: parte.ate, p_ok: false });
    }
    if (c.situacao === "paga" && c.devolver) await rpc("mp_resultado", { p_id: id, p_situacao: "nao_devolvida" });
    else if (c.vencida) await rpc("mp_resultado", { p_id: id, p_situacao: "vencida" });
    else if (!c.mp_id) await rpc("mp_resultado", { p_id: id, p_situacao: "cancelada" });
    return;
  }
  if (!c.mp_id) {
    const achada = await procurar(c, conta);
    // Dois minutos depois de criada e ninguém conhece: a cobrança não chegou lá.
    if (!achada) {
      if (Date.now() - new Date(c.criada_em).getTime() < 120_000) return;
      return void (await rpc("mp_resultado", { p_id: id, p_situacao: "cancelada" }));
    }
    c.mp_id = achada.id;
  }
  const caminho = `/v1/orders/${c.mp_id}`;
  let ordem: Ordem;
  try {
    ordem = await comoConta<Ordem>(c, conta, caminho);
  } catch (erro) {
    // O iziFood trocou de conta: o código da antiga não é mais visto daqui.
    if (!(c.fatura && c.vencida && erro instanceof Recusado)) throw erro;
    return void (await rpc("mp_resultado", { p_id: id, p_situacao: "vencida" }));
  }
  let semCobrar = false;
  if (soReservada(ordem) && c.capturar) {
    try {
      ordem = await comoConta<Ordem>(c, conta, `${caminho}/capture`, { chave: `${c.id}-cobrar` });
    } catch (erro) {
      console.error("cobrar a reserva", c.id, erro);
      if (!(erro instanceof Recusado)) throw erro; // a rotina de 5 em 5 minutos tenta de novo
      // Não vai ser cobrada: libera, e a loja recebe de outro jeito.
      ordem = await comoConta<Ordem>(c, conta, caminho);
      semCobrar = soReservada(ordem);
    }
  }
  if (ordem.status === "action_required" && (c.fechar || c.vencida || semCobrar)) {
    try {
      ordem = await comoConta<Ordem>(c, conta, `${caminho}/cancel`, { chave: `${c.id}-cancelar` });
    } catch {
      ordem = await comoConta<Ordem>(c, conta, caminho); // pagou no último segundo
    }
  }
  if (ordem.status === "charged_back" || ordem.transactions?.payments?.[0]?.status === "charged_back") {
    return void (await rpc("mp_contestada", { p_id: id }));
  }
  const situacao = await registrar(c, ordem);
  if (situacao !== "paga") return;
  // Entre reservar e cobrar, o pedido pode ter mudado.
  if (c.capturar) Object.assign(c, await rpc<Cobranca>("mp_cobranca", { p_id: id }));
  const pagamento = ordem.transactions?.payments?.[0]?.id;
  const voltou = jaVoltou(ordem);
  // A loja tirou um item depois de pago. A chave leva o total que sobra: repetir não devolve duas vezes.
  for (let i = 0; i < 5; i++) {
    const parte = await rpc<Parte>("mp_reservar_parte", { p_id: id });
    if (!parte) break;
    // O Mercado Pago pode dizer "tente mais tarde" e devolver mesmo assim. O que já consta lá não é pedido de novo.
    let ok = voltou >= c.centavos - parte.ate;
    if (!ok && !parte.tentar) return; // a rotina de 5 em 5 minutos confere de novo
    try {
      if (pagamento && !ok) {
        const transactions = [{ id: pagamento, amount: (parte.centavos / 100).toFixed(2) }];
        await comoConta(c, conta, `${caminho}/refund`, { chave: `${c.id}-ate-${parte.ate}`, corpo: { transactions } });
        ok = true;
      }
    } catch (erro) {
      console.error("devolver parte", c.id, erro);
      if (!(erro instanceof Recusado)) throw erro;
    }
    await rpc("mp_parte_feita", { p_id: id, p_ate: parte.ate, p_ok: ok });
    c.devolvido = c.centavos - parte.ate;
  }
  if (!c.devolver) return;
  try {
    // Sem o valor, volta tudo o que ainda não voltou.
    const corpo = c.devolvido && pagamento ? { transactions: [{ id: pagamento }] } : undefined;
    await comoConta(c, conta, `${caminho}/refund`, { chave: `${c.id}-devolver`, corpo });
    await rpc("mp_resultado", { p_id: id, p_situacao: "devolvida" });
  } catch (erro) {
    console.error("devolver", c.id, erro);
    if (erro instanceof Recusado) await rpc("mp_resultado", { p_id: id, p_situacao: "nao_devolvida" });
    else throw erro;
  }
}

async function acertarTodas(ids: string[]) {
  const falhas = (await Promise.allSettled(ids.map(acertar))).filter((r) => r.status === "rejected");
  for (const { reason } of falhas) console.error("acertar", reason);
  return { conferidas: ids.length, falhas: falhas.length };
}

// --------------------------------------------------------------------------------------- renovação automática

// A loja que usa o iziFood paga o que deve no cartão, todo mês, por uma assinatura na conta de quem opera o iziFood.
const contaDoIzifood = () => env("MP_ACCESS_TOKEN");
/** A chave pública da mesma aplicação. Ela vai para o navegador, que monta o formulário do cartão. */
const chaveDoIzifood = () => (Deno.env.get("MP_ACCESS_TOKEN") && Deno.env.get("MP_PUBLIC_KEY")) || null;

interface Renovacao {
  id: string;
  mp_id: string | null;
  situacao: "criando" | "ativa" | "cancelando" | "encerrada";
  dia: string;
  criada_em: string;
  /** O que está em aberto para a próxima cobrança, e as faturas que isso paga. */
  centavos: number;
  faturas: string[];
  pausar: boolean;
  inicial: number;
  devolver: { id: string; pagamento: string; centavos: number }[];
}
interface Assinatura {
  id: string;
  status: string;
  external_reference?: string | number;
  next_payment_date?: string;
  auto_recurring?: { transaction_amount?: number | string };
}
interface Debito {
  id: string | number;
  status: string;
  transaction_amount: number | string;
  payment?: { id?: string | number; status?: string };
}
const emCentavos = (valor?: number | string) => Math.round(Number(valor ?? 0) * 100) || 0;
/** O dia no Brasil. */
const diaDe = (data?: string) =>
  data && !Number.isNaN(Date.parse(data)) ? new Date(data).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : null;
const mudarAssinatura = (id: string, corpo: unknown) =>
  mercadoPago<Assinatura>(`/preapproval/${id}`, { acesso: contaDoIzifood(), metodo: "PUT", corpo });

const marcarRenovacao = (r: Renovacao, a: Assinatura, faturas: string[], final?: string | null) =>
  rpc("renovacao_marcar", {
    p_id: r.id, p_mp_id: a.id, p_dia: diaDe(a.next_payment_date), p_centavos: emCentavos(a.auto_recurring?.transaction_amount), p_faturas: faturas, p_final: final ?? null,
  });

/** null: deu certo, ou ainda não dá para saber. Um texto: o que dizer para a pessoa. */
async function cadastrarCartao(id: string, cartao: Cartao, final: string | null): Promise<string | null> {
  const r = await rpc<Renovacao>("renovacao_ver", { p_id: id });
  try {
    if (r.mp_id) {
      await mudarAssinatura(r.mp_id, { card_token_id: cartao.token });
      await rpc("renovacao_trocar", { p_id: id, p_final: final });
      await acertarRenovacao(id).catch((erro) => console.error("acertar renovação", id, erro));
      return null;
    }
    const a = await mercadoPago<Assinatura>("/preapproval", { acesso: contaDoIzifood(), chave: r.id, corpo: {
      reason: "Plano iziFood",
      external_reference: r.id,
      payer_email: cartao.email,
      card_token_id: cartao.token,
      auto_recurring: {
        frequency: 1, frequency_type: "months", currency_id: "BRL",
        start_date: `${r.dia}T12:00:00.000-03:00`, transaction_amount: r.inicial / 100,
      },
      back_url: SITE,
      status: "authorized",
    } });
    await marcarRenovacao(r, a, r.faturas, final);
    return null;
  } catch (erro) {
    console.error("cadastrar cartão", id, erro);
    if (!(erro instanceof Recusado)) return r.mp_id ? "Não deu certo agora. Tente de novo em instantes." : null; // a rotina procura a resposta
    if (!r.mp_id) await rpc("renovacao_encerrar", { p_id: id });
    return /CC_VAL|validation has failed|rejected/i.test(erro.texto)
      ? "O banco não aprovou este cartão. Confira os dados ou tente outro."
      : "O cartão não pôde ser cadastrado. Confira os dados e o e-mail, ou tente outro cartão.";
  }
}

/** A resposta da criação se perdeu: procura pela nossa referência entre as mais novas. */
async function procurarAssinatura(id: string): Promise<Assinatura | null> {
  const { results } = await mercadoPago<{ results?: Assinatura[] }>("/preapproval/search?sort=date_created:desc&limit=50", { acesso: contaDoIzifood() });
  return results?.find((a) => String(a.external_reference) === id) ?? null;
}

async function debitosDa(assinatura: string) {
  const todos: Debito[] = [];
  for (let total = 1; todos.length < total && todos.length < 300;) {
    const busca = new URLSearchParams({ preapproval_id: assinatura, limit: "15", offset: String(todos.length) });
    const { results, paging } = await mercadoPago<{ results?: Debito[]; paging?: { total?: number } }>(`/authorized_payments/search?${busca}`, { acesso: contaDoIzifood() });
    if (!results?.length) break;
    todos.push(...results);
    total = paging?.total ?? 0;
  }
  return todos;
}

/** null: ainda vai ser cobrado, ou já foi resolvido de outro jeito. */
function situacaoDoDebito(d: Debito) {
  const pago = d.payment?.status;
  if (pago === "approved") return "paga";
  if (pago === "pending" || pago === "authorized" || pago === "in_process") return "andando";
  return pago === "rejected" || pago === "cancelled" || d.status === "recycling" ? "recusada" : null;
}

/** Registra o que foi cobrado, devolve o que passou da conta e deixa o valor da próxima cobrança certo. */
async function acertarRenovacao(id: string) {
  let r = await rpc<Renovacao | null>("renovacao_ver", { p_id: id });
  if (!r) return;
  if (!r.mp_id) {
    const achada = await procurarAssinatura(id);
    if (!achada) {
      // Três minutos depois e ninguém conhece: o pedido não chegou lá.
      if (Date.now() - new Date(r.criada_em).getTime() > 180_000) await rpc("renovacao_encerrar", { p_id: id });
      return;
    }
    await marcarRenovacao(r, achada, []);
    r.mp_id = achada.id;
  }
  const assinatura = r.mp_id;
  let a: Assinatura;
  try {
    a = await mercadoPago<Assinatura>(`/preapproval/${assinatura}`, { acesso: contaDoIzifood() });
  } catch (erro) {
    // O iziFood trocou de conta no Mercado Pago, e a assinatura ficou na antiga.
    if (erro instanceof Recusado && [403, 404].includes(erro.status)) return void (await rpc("renovacao_encerrar", { p_id: id }));
    throw erro;
  }
  for (const d of await debitosDa(assinatura)) {
    const situacao = situacaoDoDebito(d);
    if (!situacao) continue;
    await rpc("renovacao_debito", {
      p_id: id, p_mp_id: String(d.id), p_situacao: situacao, p_centavos: emCentavos(d.transaction_amount),
      p_pagamento: d.payment?.id ? String(d.payment.id) : null,
    });
  }
  r = await rpc<Renovacao>("renovacao_ver", { p_id: id });
  for (const d of r.devolver) {
    await mercadoPago(`/v1/payments/${d.pagamento}/refunds`, { acesso: contaDoIzifood(), chave: `${d.id}-devolver`, corpo: { amount: d.centavos / 100 } });
    await rpc("renovacao_devolvida", { p_mp_id: d.id });
  }
  if (r.situacao === "encerrada") return;
  if (r.situacao === "cancelando") {
    if (a.status !== "cancelled") await mudarAssinatura(assinatura, { status: "cancelled" });
    return void (await rpc("renovacao_encerrar", { p_id: id }));
  }
  if (a.status === "cancelled") return void (await rpc("renovacao_encerrar", { p_id: id }));
  if (r.pausar) {
    if (a.status === "authorized") a = { ...a, ...(await mudarAssinatura(assinatura, { status: "paused" })) };
  } else if (a.status === "paused") {
    a = { ...a, ...(await mudarAssinatura(assinatura, { status: "authorized" })) };
  }
  // Pausada não aceita mudar o valor.
  if (!r.pausar && r.centavos > 0 && emCentavos(a.auto_recurring?.transaction_amount) !== r.centavos) {
    a = { ...a, ...(await mudarAssinatura(assinatura, { auto_recurring: { transaction_amount: r.centavos / 100, currency_id: "BRL" } })) };
  }
  await marcarRenovacao(r, a, r.faturas);
}

// ------------------------------------------------------------------------------------------- ligar a conta

const base64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const utf8 = (texto: string) => new TextEncoder().encode(texto);

type Ligacao = { loja: string; verificador: string } | null;

async function linkParaLigar(estado: string) {
  const ligacao = await rpc<Ligacao>("mp_abrir_ligacao", { p_estado: estado });
  const url = new URL("https://auth.mercadopago.com/authorization");
  url.search = new URLSearchParams({
    response_type: "code",
    platform_id: "mp",
    client_id: env("MP_CLIENT_ID"),
    redirect_uri: endereco(),
    state: estado,
    code_challenge: base64url(await crypto.subtle.digest("SHA-256", utf8(ligacao!.verificador))),
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

async function guardarAcesso(loja: string, corpo: Record<string, string>) {
  const r = await mercadoPago<Acesso & { user_id: number; expires_in: number; public_key?: string }>("/oauth/token", {
    corpo: { client_id: env("MP_CLIENT_ID"), client_secret: env("MP_CLIENT_SECRET"), ...corpo },
  });
  return rpc<boolean>("mp_guardar_conta", {
    p_loja: loja,
    p_mp_usuario: String(r.user_id),
    p_acesso: { access_token: r.access_token, refresh_token: r.refresh_token },
    p_vence_em: new Date(Date.now() + r.expires_in * 1000).toISOString(),
    p_chave_publica: r.public_key ?? null,
  });
}

async function voltaDaAutorizacao(dados: URLSearchParams) {
  let fim = "erro";
  try {
    const code = dados.get("code");
    const estado = dados.get("state") ?? "";
    // A ligação serve uma vez só, também quando a pessoa desiste no meio.
    const ligacao = /^[0-9a-f-]{36}$/.test(estado)
      ? await rpc<Ligacao>("mp_abrir_ligacao", { p_estado: estado, p_usar: true }) : null;
    if (ligacao && code) {
      const guardou = await guardarAcesso(ligacao.loja, {
        grant_type: "authorization_code", code, redirect_uri: endereco(), code_verifier: ligacao.verificador,
      });
      fim = guardou ? "ligado" : "aberto";
    }
  } catch (erro) {
    console.error("ligar conta", erro);
  }
  return new Response(null, { status: 302, headers: { location: `${SITE}/painel/mercado-pago?fim=${fim}` } });
}

async function renovar(loja: string) {
  const conta = await rpc<Conta | null>("mp_conta", { p_loja: loja });
  if (!conta) return;
  try {
    await guardarAcesso(loja, { grant_type: "refresh_token", refresh_token: conta.acesso.refresh_token });
  } catch (erro) {
    console.error("renovar", loja, erro);
    // Recusado: a permissão foi tirada. O resto o banco tenta de novo amanhã.
    if (erro instanceof Recusado && /(invalid|expired)_grant/.test(erro.message)) {
      await rpc("mp_conta_caiu", { p_loja: loja, p_mp_usuario: conta.mp_usuario });
    }
  }
}

// ------------------------------------------------------------------------------------- aviso do Mercado Pago

async function assinaturaVale(req: Request, id: string) {
  const partes = new Map((req.headers.get("x-signature") ?? "").split(",").map((p) => {
    const [nome, ...resto] = p.split("=");
    return [nome.trim(), resto.join("=").trim()];
  }));
  const pedido = req.headers.get("x-request-id");
  const texto = `${id ? `id:${id.toLowerCase()};` : ""}${pedido ? `request-id:${pedido};` : ""}ts:${partes.get("ts")};`;
  const assinado = partes.get("v1") ?? "";
  if (!/^[0-9a-f]{64}$/i.test(assinado)) return false;
  const chave = await crypto.subtle.importKey("raw", utf8(env("MP_WEBHOOK_SECRET")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  // verify compara em tempo constante.
  return crypto.subtle.verify("HMAC", chave, Uint8Array.from(assinado.match(/../g)!, (b) => parseInt(b, 16)), utf8(texto));
}

async function avisoDoMercadoPago(req: Request, id: string) {
  if (!(await assinaturaVale(req, id))) return responder(401, { erro: "assinatura inválida" });
  // Só o número interessa: o que aconteceu é sempre perguntado de volta a eles.
  const c = id ? await rpc<Cobranca | null>("mp_cobranca", { p_mp_id: id }) : null;
  if (c) await acertar(c.id);
  return responder(200, {});
}

// -------------------------------------------------------------------------------------------------- app

interface Resposta {
  id?: string;
  situacao: string;
  codigo?: string;
  motivo?: string;
  criar?: boolean;
  conferir?: boolean;
}

/** guardar: guarda na conta de quem está pagando. guardado: paga com este, e o token só traz o código de segurança. */
interface CartaoDoApp extends Cartao {
  guardar?: boolean;
  guardado?: string;
}

function lerCartao(x: unknown): CartaoDoApp | null {
  const c = x as Partial<CartaoDoApp> | null;
  const texto = (v: unknown, regra: RegExp) => typeof v === "string" && regra.test(v);
  if (!c || !texto(c.token, /^[\w-]{8,100}$/)) return null;
  const aparelho = texto(c.aparelho, /^[\w:.-]{5,200}$/) && { aparelho: c.aparelho };
  if (texto(c.guardado, /^[0-9a-f-]{36}$/)) return { token: c.token!, bandeira: "", email: "", guardado: c.guardado, ...aparelho };
  if (!texto(c.bandeira, /^[a-z_]{2,30}$/) || !texto(c.email, /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/)) return null;
  const { type, number } = c.documento ?? {};
  return {
    token: c.token!, bandeira: c.bandeira!, email: c.email!.slice(0, 200),
    ...(texto(type, /^[A-Z]{2,10}$/) && texto(number, /^[0-9A-Z]{5,20}$/) && { documento: { type: type!, number: number! } }),
    ...aparelho, guardar: c.guardar === true,
  };
}

async function pedidoDoApp(req: Request) {
  const corpo = (await req.json().catch(() => ({}))) as {
    acao?: string; empresa?: string; token?: string; pedido?: string; fatura?: string; cartao?: unknown; final?: string;
  };
  if (corpo.acao === "estado") return responder(200, { disponivel: configurado(), faturas: Boolean(Deno.env.get("MP_ACCESS_TOKEN")), cartao: chaveDoIzifood() });
  if (!configurado()) return responder(503, { erro: "O Pix automático ainda não está disponível." });

  // As permissões são conferidas no banco, com o login de quem chamou. O cliente entra pelo token do pedido.
  const pessoa = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    ...semSessao,
    global: { headers: { authorization: req.headers.get("authorization") ?? "" } },
  });
  const comoPessoa = async <T>(funcao: string, parametros: Record<string, unknown>): Promise<{ data?: T; recusa?: Response }> => {
    const { data, error } = await pessoa.rpc(funcao, parametros);
    if (!error) return { data: data as T };
    if (error.code === "P0001" || error.code === "42501") return { recusa: responder(400, { erro: error.message }) };
    throw new Error(`${funcao}: ${error.message}`);
  };

  if (corpo.acao === "ligar") {
    const { data, recusa } = await comoPessoa<string>("ligar_mercado_pago", { p_empresa_id: corpo.empresa });
    return recusa ?? responder(200, { url: await linkParaLigar(data!) });
  }
  if (corpo.acao === "renovar") {
    const cartao = lerCartao(corpo.cartao);
    if (!cartao?.email) return responder(400, { erro: "Confira os dados do cartão e tente de novo." });
    if (!chaveDoIzifood()) return responder(503, { erro: "A renovação automática ainda não está disponível." });
    const { data, recusa } = await comoPessoa<string>("ligar_renovacao", { p_empresa_id: corpo.empresa });
    if (recusa) return recusa;
    const erro = await cadastrarCartao(data!, cartao, /^\d{4}$/.test(corpo.final ?? "") ? corpo.final! : null);
    return erro ? responder(400, { erro }) : responder(200, {});
  }
  if (corpo.acao === "cartao") {
    const cartao = corpo.cartao ? lerCartao(corpo.cartao) : null;
    if (corpo.cartao && !cartao) return responder(400, { erro: "Confira os dados do cartão e tente de novo." });
    const ver = (criar: boolean) => comoPessoa<Resposta>("pedir_cobranca_cartao", {
      p_token: corpo.token ?? null, p_criar: criar,
      ...(criar && { p_guardar: cartao?.guardar ?? false, p_cartao: cartao?.guardado ?? null }),
    });
    let r = await ver(Boolean(cartao));
    if (r.data?.conferir) {
      await acertar(r.data.id!).catch((erro) => console.error("conferir", erro));
      r = await ver(false);
    } else if (r.data?.criar) {
      await criarNoCartao(r.data.id!, cartao!);
      r = await ver(false);
    }
    return r.recusa ?? responder(200, { situacao: r.data!.situacao, codigo: r.data!.codigo, motivo: r.data!.motivo });
  }
  if (corpo.acao !== "cobrar") return responder(400, { erro: "Pedido inválido." });

  if (corpo.fatura && !Deno.env.get("MP_ACCESS_TOKEN")) return responder(200, { situacao: "manual" });
  const pedir = () => corpo.fatura
    ? comoPessoa<Resposta>("pedir_cobranca_fatura", { p_fatura: corpo.fatura })
    : comoPessoa<Resposta>("pedir_cobranca", { p_token: corpo.token ?? null, p_pedido: corpo.pedido ?? null });
  let r = await pedir();
  if (r.data?.conferir) {
    await acertar(r.data.id!).catch((erro) => console.error("conferir", erro));
    r = await pedir(); // se o código venceu, esta chamada já pede um novo
  }
  if (r.data?.criar) {
    if (!(await criar(r.data.id!))) {
      const foiParaLoja = await rpc<boolean>("mp_sem_codigo", { p_id: r.data.id! });
      return responder(200, { situacao: foiParaLoja ? "fechada" : "manual" });
    }
    r = await pedir();
  }
  return r.recusa ?? responder(200, { situacao: r.data!.situacao, codigo: r.data!.codigo });
}

let segredo: string | undefined;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const { searchParams } = new URL(req.url);
  try {
    if (req.method === "GET") return await voltaDaAutorizacao(searchParams);
    if (req.headers.has("x-signature")) return await avisoDoMercadoPago(req, searchParams.get("data.id") ?? "");
    if (req.headers.has("x-segredo")) {
      segredo ??= (await rpc<{ segredo: string }>("segredos_push")).segredo;
      if (!segredo || req.headers.get("x-segredo") !== segredo) return responder(401, { erro: "não autorizado" });
      const corpo = (await req.json()) as { cobrancas?: string[]; renovar?: string; apagar_cartoes?: string[]; renovacoes?: string[] };
      if (corpo.renovar) await renovar(corpo.renovar);
      for (const id of corpo.apagar_cartoes ?? []) await apagarCartao(id).catch((erro) => console.error("apagar cartão", id, erro));
      for (const id of corpo.renovacoes ?? []) await acertarRenovacao(id).catch((erro) => console.error("renovação", id, erro));
      return responder(200, corpo.cobrancas ? await acertarTodas(corpo.cobrancas) : {});
    }
    return await pedidoDoApp(req);
  } catch (erro) {
    console.error("pix", erro);
    return responder(500, { erro: "Não deu certo agora. Tente de novo em instantes." });
  }
});
