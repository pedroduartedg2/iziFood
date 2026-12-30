// Por onde a pessoa chegou a cada loja. Fica no aparelho, vai junto da visita e do pedido, e não diz quem ela é.
import { gravarOrigem, lerOrigem } from "./aparelho";
import { chamar } from "./supabase";

export interface Origem {
  /** instagram, whatsapp, google... "izifood" é a lista de lojas do app; "direto", quem abriu o link sem passar por lugar nenhum. */
  fonte: string;
  meio?: string;
  campanha?: string;
  anuncio?: string;
  termo?: string;
}
export interface OrigemGuardada extends Origem {
  quando: number;
  /** A última visita já contada. */
  visto: number;
}

/** Quem clicou na campanha e só pediu dias depois ainda conta para ela. */
const VALE = 7 * 24 * 60 * 60 * 1000;
/** Abrir de novo dentro desse tempo é a mesma visita. */
const MESMA = 30 * 60 * 1000;

const APELIDOS: Record<string, string> = {
  ig: "instagram", insta: "instagram", fb: "facebook", msg: "facebook", an: "facebook", meta: "facebook",
  wpp: "whatsapp", zap: "whatsapp", whats: "whatsapp", wa: "whatsapp", tt: "tiktok", yt: "youtube", adwords: "google", googleads: "google",
};
/** O site de onde a pessoa veio, quando o navegador conta. */
const SITES: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, "instagram"], [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, "facebook"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "whatsapp"], [/(^|\.)tiktok\.com$/, "tiktok"], [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android/, "google"], [/(^|\.)bing\.com$/, "bing"], [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "x"],
  [/(^|\.)(telegram\.org|t\.me)$/, "telegram"], [/(^|\.)linktr\.ee$/, "linktree"],
];
/** Voltar do login ou do pagamento não é uma chegada. */
const DE_CASA = /(^|\.)(izifood\.app|localhost|supabase\.co|mercadopago\.com(\.br)?|mercadolibre\.com|vercel\.app)$|^accounts\.google\./;

const arrumar = (fonte: string) => {
  const f = fonte.trim().toLowerCase().replace(/^www\./, "");
  return APELIDOS[f] ?? SITES.find(([site]) => site.test(f))?.[1] ?? f;
};

function doSite(referencia: string): string | null {
  try {
    const host = new URL(referencia).hostname.replace(/^www\./, "") || new URL(referencia).pathname.replace(/\//g, "");
    return !host || DE_CASA.test(host) ? null : SITES.find(([site]) => site.test(host))?.[1] ?? host;
  } catch {
    return null;
  }
}

/** O navegador de dentro do Instagram ou do TikTok nem sempre conta de onde veio, mas diz o próprio nome. */
const doNavegador = (agente: string) => (/Instagram/.test(agente) ? "instagram" : /FBAN|FBAV|FB_IAB/.test(agente) ? "facebook"
  : /TikTok|musical_ly|BytedanceWebview/i.test(agente) ? "tiktok" : null);

/** null: não dá para saber, a pessoa só abriu o link. */
export function lerChegada(busca: string, referencia: string, agente: string): Origem | null {
  const q = new URLSearchParams(busca);
  const tem = (...nomes: string[]) => nomes.map((n) => q.get(n)?.trim()).find(Boolean);
  // Quando o anúncio não preenche um dado, o texto entre chaves chega como estava.
  const cheio = (valor?: string) => (valor && !/^\{\{?.*\}?\}$/.test(valor) ? valor : undefined);
  const clique = q.has("gclid") || q.has("gbraid") || q.has("wbraid") ? "google" : q.has("ttclid") ? "tiktok" : null;
  const campanha = cheio(tem("utm_campaign", "campanha"));
  const fonte = cheio(tem("utm_source", "ref", "src")) ?? clique ?? doSite(referencia) ?? doNavegador(agente) ?? (q.has("fbclid") ? "facebook" : null)
    ?? (campanha ? "link" : null);
  // O QR Code para comer no local.
  if (!fonte && q.has("local")) return { fonte: "mesa" };
  if (!fonte) return null;
  return {
    fonte: arrumar(fonte), campanha, meio: cheio(tem("utm_medium")) ?? (clique ? "cpc" : undefined),
    anuncio: cheio(tem("utm_content")), termo: cheio(tem("utm_term")),
  };
}

// Lido assim que o app abre, antes de o endereço mudar. Vale para uma loja só: a do link.
const daqui = /^\/(?:loja\/)?([^/]+)\/?$/.exec(window.location.pathname)?.[1];
let chegada: { slug: string; origem: Origem | null } | null = daqui
  ? { slug: decodeURIComponent(daqui), origem: lerChegada(window.location.search, document.referrer, navigator.userAgent) } : null;

const soVisita = (o: Origem) => o.fonte === "direto" || o.fonte === "izifood" || o.fonte === "mesa";
const mesma = (a: Origem, b: Origem) => a.fonte === b.fonte && a.campanha === b.campanha && a.anuncio === b.anuncio && a.meio === b.meio;

/**
 * Anota a visita à loja. Quem volta direto não apaga a campanha em que clicou antes.
 * Só conta como lista do iziFood, que paga comissão, quem tocou na loja na lista ou na busca. Voltar por "Peça de novo",
 * pela sacola ou pelo pedido mantém a origem de antes.
 */
export function visitou(slug: string, daLista: boolean) {
  const peloLink = chegada?.slug === slug ? chegada : null;
  chegada = null;
  const agora = Date.now();
  const antes = lerOrigem(slug);
  if (!daLista && !peloLink && antes) {
    if (agora - antes.visto < MESMA) return;
    gravarOrigem(slug, { ...antes, visto: agora });
    const { fonte, meio, campanha, anuncio, termo } = antes;
    return void chamar("visitar_loja", { p_slug: slug, p_origem: { fonte, meio, campanha, anuncio, termo } }).catch(() => {});
  }
  const nova: Origem = peloLink?.origem ?? { fonte: daLista ? "izifood" : "direto" };
  const sentou = nova.fonte === "mesa" && antes?.fonte !== "mesa";
  if (antes && !sentou && agora - antes.visto < MESMA && (soVisita(nova) || mesma(nova, antes))) return;
  const fica = antes && nova.fonte !== "mesa" && soVisita(nova) && !soVisita(antes) && agora - antes.quando < VALE;
  gravarOrigem(slug, fica ? { ...antes, visto: agora } : { ...nova, quando: agora, visto: agora });
  void chamar("visitar_loja", { p_slug: slug, p_origem: nova }).catch(() => {});
}

/** Conta de onde veio o pedido que acabou de ser feito. Se falhar duas vezes, a loja só fica sem saber a origem. */
export function anotarPedido(token: string, slug: string) {
  const o = lerOrigem(slug);
  const { fonte, meio, campanha, anuncio, termo }: Origem = o && (soVisita(o) || Date.now() - o.quando < VALE) ? o : { fonte: "direto" };
  const enviar = () => chamar("origem_do_meu_pedido", { p_token: token, p_origem: { fonte, meio, campanha, anuncio, termo } });
  void enviar().catch(() => setTimeout(() => void enviar().catch(() => {}), 3000));
}
