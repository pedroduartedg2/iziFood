import { GOOGLE_PADRAO } from "../projeto";

/**
 * Entrar pelo Google sem passar pelo endereço do Supabase. A tela do Google mostra o endereço para onde
 * ela volta, então a volta é no próprio iziFood, que troca o comprovante do Google pela conta.
 * Cada endereço precisa estar em Authorized redirect URIs, no Google Cloud. Nos outros, vale o caminho do Supabase.
 */
const CLIENTE: string = import.meta.env.VITE_GOOGLE_CLIENTE
  || (/^((loja|entrega|vendas)\.)?izifood\.app$/.test(window.location.host) ? GOOGLE_PADRAO : "");
const VOLTA = "/entrar/google";
const GUARDADO = "izifood:google";

type Ida = { estado: string; nonce: string; volta: string };
/** Comprovante do Google, ou null quando a volta não vale: a pessoa desistiu ou o pedido não saiu daqui. */
export type Chegada = { comprovante: string; nonce: string } | null;

const sorteio = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Devolve false se este endereço não usa este caminho. */
export async function irAoGoogle(volta: string) {
  if (!CLIENTE) return false;
  const ida: Ida = { estado: sorteio(), nonce: sorteio(), volta };
  // O Google recebe só o resumo do nonce, e o Supabase confere com o original.
  const resumo = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ida.nonce));
  localStorage.setItem(GUARDADO, JSON.stringify(ida));
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: CLIENTE,
    redirect_uri: window.location.origin + VOLTA,
    response_type: "id_token",
    scope: "openid email profile",
    nonce: Array.from(new Uint8Array(resumo), (b) => b.toString(16).padStart(2, "0")).join(""),
    state: ida.estado,
    prompt: "select_account",
    hl: "pt-BR",
  })}`);
  return true;
}

/** undefined quando a página não abriu pela volta do Google. Tira o comprovante do endereço antes de tudo. */
function chegar(): Chegada | undefined {
  if (window.location.pathname !== VOLTA || !window.location.hash) return undefined;
  const veio = new URLSearchParams(window.location.hash.slice(1));
  let ida: Ida | null = null;
  try {
    ida = JSON.parse(localStorage.getItem(GUARDADO) ?? "null") as Ida | null;
    localStorage.removeItem(GUARDADO);
  } catch { /* guardado estragado vale como nenhum */ }
  window.history.replaceState(null, "", ida?.volta ?? "/");
  const comprovante = veio.get("id_token");
  return comprovante && ida && veio.get("state") === ida.estado ? { comprovante, nonce: ida.nonce } : null;
}
export const CHEGADA = chegar();
