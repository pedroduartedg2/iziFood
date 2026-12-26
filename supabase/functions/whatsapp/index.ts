// Avisos do pedido pelo número da própria loja, na API oficial do WhatsApp. As regras e o estado ficam no banco (migration avisos_no_whatsapp).
// GET e POST com x-hub-signature-256: a Meta. POST com x-segredo: o banco. Outros POST: o app, com { acao }.
// Segredos: META_APP_ID, META_APP_SECRET, META_CONFIG_ID e META_VERIFICACAO. Sem eles, o app diz que ainda não abriu.
import { createClient } from "npm:@supabase/supabase-js@2";

const VERSAO = "v24.0";
const META = `https://graph.facebook.com/${VERSAO}`;

const env = (nome: string) => {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta o segredo ${nome}`);
  return valor;
};
const configurado = () => ["META_APP_ID", "META_APP_SECRET", "META_CONFIG_ID", "META_VERIFICACAO"].every((n) => Deno.env.get(n));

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

class ErroDaMeta extends Error {
  constructor(public codigo: number, mensagem: string) {
    super(`Meta ${codigo}: ${mensagem}`);
  }
}
/** A permissão da loja caiu. */
const semAcesso = (erro: unknown) => erro instanceof ErroDaMeta && erro.codigo === 190;

async function meta<T>(caminho: string, acesso?: string, corpo?: unknown, method = corpo ? "POST" : "GET"): Promise<T> {
  const r = await fetch(`${META}/${caminho}`, {
    method,
    headers: { ...(acesso && { authorization: `Bearer ${acesso}` }), ...(corpo ? { "content-type": "application/json" } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroDaMeta(dados.error?.code ?? r.status, dados.error?.message ?? "sem resposta");
  return dados as T;
}

// ------------------------------------------------------------------------------------------------ enviar

interface Envio {
  loja: string;
  numero_id: string;
  acesso: string;
  para: string;
  por_id: boolean;
  numero: number;
}

async function enviar(token: string, texto: (e: Envio) => string) {
  const e = await rpc<Envio | null>("zap_reservar", { p_token: token });
  if (!e) return;
  try {
    await meta(`${e.numero_id}/messages`, e.acesso, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...(e.por_id ? { recipient: e.para } : { to: e.para }),
      type: "text",
      text: { body: texto(e) },
    });
  } catch (erro) {
    // Sem repetir: a página do pedido e a notificação do app continuam avisando.
    console.error("envio", erro);
    if (semAcesso(erro)) await rpc("zap_desligar", { p_loja: e.loja, p_conta: null, p_avisar: true });
  }
}

// ------------------------------------------------------------------------------------------------ a Meta

interface Mudanca {
  field: string;
  value: {
    metadata?: { phone_number_id: string };
    messages?: { from?: string; from_user_id?: string; text?: { body?: string } }[];
    statuses?: { status: string; errors?: { code: number; title?: string }[] }[];
    event?: string;
    waba_info?: { waba_id?: string };
  };
}

const utf8 = (texto: string) => new TextEncoder().encode(texto);

async function assinaturaVale(assinatura: string, corpo: string) {
  const assinado = assinatura.replace(/^sha256=/, "");
  if (!/^[0-9a-f]{64}$/i.test(assinado)) return false;
  const chave = await crypto.subtle.importKey("raw", utf8(env("META_APP_SECRET")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  // verify compara em tempo constante.
  return crypto.subtle.verify("HMAC", chave, Uint8Array.from(assinado.match(/../g)!, (b) => parseInt(b, 16)), utf8(corpo));
}

async function avisoDaMeta(req: Request) {
  const corpo = await req.text();
  if (!(await assinaturaVale(req.headers.get("x-hub-signature-256")!, corpo))) return responder(401, { erro: "assinatura inválida" });
  const { entry = [] } = JSON.parse(corpo) as { entry?: { id: string; changes?: Mudanca[] }[] };
  for (const { id, changes = [] } of entry) {
    for (const { field, value } of changes) {
      if (field === "account_update" && value.event === "PARTNER_REMOVED") {
        await rpc("zap_desligar", { p_loja: null, p_conta: value.waba_info?.waba_id ?? id, p_avisar: true });
      }
      if (field !== "messages") continue;
      for (const s of value.statuses ?? []) if (s.status === "failed") console.error("não chegou", s.errors?.map((e) => `${e.code} ${e.title ?? ""}`));
      for (const m of value.messages ?? []) {
        // Do que a pessoa escreve, só o código do pedido interessa. Nada da conversa é guardado.
        const para = m.from ?? m.from_user_id;
        if (!para || !value.metadata) continue;
        const token = await rpc<string | null>("zap_ouvir", {
          p_numero_id: value.metadata.phone_number_id, p_para: para, p_por_id: !m.from,
          p_codigo: /\bcódigo ([0-9A-F]{8})\b/i.exec(m.text?.body?.normalize("NFC") ?? "")?.[1].toUpperCase() ?? null,
        });
        if (token) await enviar(token, (e) => `Combinado! Avisamos aqui sobre o pedido nº ${e.numero}.`);
      }
    }
  }
  return responder(200, {});
}

function verificacao(p: URLSearchParams) {
  const certo = configurado() && p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === env("META_VERIFICACAO");
  return certo ? new Response(p.get("hub.challenge") ?? "") : new Response("não autorizado", { status: 403 });
}

// --------------------------------------------------------------------------------------------------- app

/** "+55 11 98888-7777" vira "11988887777". */
const nacional = (numero: string) => numero.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");

async function ligar(loja: string, codigo: string, conta: string) {
  const troca = new URLSearchParams({ client_id: env("META_APP_ID"), client_secret: env("META_APP_SECRET"), code: codigo });
  const { access_token } = await meta<{ access_token: string }>(`oauth/access_token?${troca}`);
  // A conta veio do navegador. Só responde aqui se esta permissão vale mesmo para ela.
  const { data } = await meta<{ data: { id: string; display_phone_number: string }[] }>(`${conta}/phone_numbers?fields=id,display_phone_number`, access_token);
  if (data.length !== 1) {
    return responder(422, { erro: data.length ? "Essa conta tem mais de um número. Fale com o iziFood para escolher." : "Não achei um número nessa conta. Tente de novo." });
  }
  const numero = nacional(data[0].display_phone_number);
  if (!/^\d{10,11}$/.test(numero)) return responder(422, { erro: "Use um número do Brasil, com DDD." });
  await meta(`${conta}/subscribed_apps`, access_token, {});
  const guardou = await rpc<boolean>("zap_guardar", { p_loja: loja, p_conta: conta, p_numero_id: data[0].id, p_numero: numero, p_acesso: access_token });
  return guardou ? responder(200, {}) : responder(409, { erro: "Esse número já está conectado a outra loja do iziFood." });
}

async function desligar(loja: string) {
  const conta = await rpc<{ conta: string; acesso: string } | null>("zap_acesso", { p_loja: loja });
  // Se a Meta não responder, desliga aqui do mesmo jeito.
  if (conta) await meta(`${conta.conta}/subscribed_apps`, conta.acesso, undefined, "DELETE").catch((erro) => console.error("desligar", erro));
  await rpc("zap_desligar", { p_loja: loja, p_conta: null, p_avisar: false });
  return responder(200, {});
}

async function pedidoDoApp(req: Request) {
  const { acao, empresa, codigo, conta } = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (acao === "status") {
    return responder(200, configurado() ? { ligado: true, app: env("META_APP_ID"), config: env("META_CONFIG_ID"), versao: VERSAO } : { ligado: false });
  }
  if (acao !== "ligar" && acao !== "desligar") return responder(400, { erro: "Pedido inválido." });
  const pessoa = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    ...semSessao,
    global: { headers: { authorization: req.headers.get("authorization") ?? "" } },
  });
  const { error } = await pessoa.rpc("pode_ligar_zap", { p_empresa_id: empresa });
  if (error) return responder(403, { erro: error.code === "P0001" ? error.message : "Só quem é dono da loja pode mudar isso." });
  if (acao === "desligar") return await desligar(String(empresa));
  if (!configurado()) return responder(503, { erro: "A conexão com o WhatsApp ainda não abriu." });
  if (typeof codigo !== "string" || !codigo || !/^\d{5,30}$/.test(String(conta))) return responder(400, { erro: "A conexão não terminou. Tente de novo." });
  try {
    return await ligar(String(empresa), codigo, String(conta));
  } catch (erro) {
    console.error("ligar", erro);
    return responder(502, { erro: "A Meta não confirmou a conexão. Tente de novo." });
  }
}

let segredo: string | undefined;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  try {
    if (req.method === "GET") return verificacao(new URL(req.url).searchParams);
    if (req.headers.has("x-hub-signature-256")) return await avisoDaMeta(req);
    if (req.headers.has("x-segredo")) {
      segredo ??= (await rpc<{ segredo: string }>("segredos_push")).segredo;
      if (!segredo || req.headers.get("x-segredo") !== segredo) return responder(401, { erro: "não autorizado" });
      const { token, texto } = (await req.json()) as { token: string; texto: string };
      await enviar(token, () => texto);
      return responder(200, {});
    }
    return await pedidoDoApp(req);
  } catch (erro) {
    console.error("whatsapp", erro);
    return responder(500, { erro: "Não deu certo agora. Tente de novo em instantes." });
  }
});
