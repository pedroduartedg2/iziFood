import type { Session, User } from "@supabase/supabase-js";
import { CHAVE_PADRAO, URL_PADRAO } from "../projeto";
import { irAoGoogle } from "./google";
import { VERSAO_TERMOS } from "./legal";
import { chamar, supabase } from "./supabase";

export const PROVEDORES = { google: "Google", facebook: "Facebook", apple: "Apple" } as const;
export type Provedor = keyof typeof PROVEDORES;

/**
 * As entradas ligadas no Supabase, em Authentication > Sign In / Providers. Aparecem sozinhas.
 * Só com a confirmação de e-mail ligada: sem ela, alguém poderia criar antes uma conta com o e-mail
 * de outra pessoa, e a entrada pelo Google cairia nessa conta, com a senha de quem criou.
 */
export async function provedoresLigados(): Promise<Provedor[]> {
  try {
    const resposta = await fetch(`${import.meta.env.VITE_SUPABASE_URL || URL_PADRAO}/auth/v1/settings`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_KEY || CHAVE_PADRAO },
    });
    const s = (await resposta.json()) as { external?: Partial<Record<Provedor, boolean>>; mailer_autoconfirm?: boolean };
    if (s.mailer_autoconfirm !== false) return [];
    return (Object.keys(PROVEDORES) as Provedor[]).filter((p) => s.external?.[p]);
  } catch {
    return []; // continua a entrada por e-mail
  }
}

/** Sai do app e volta para o caminho dado, já com a conta aberta. Devolve false se não deu para sair. */
export async function entrarCom(provider: Provedor, volta: string) {
  if (provider === "google" && (await irAoGoogle(volta).catch(() => false))) return true;
  const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.origin + volta } });
  return !error;
}

export type Meio = Provedor | "email";
const ULTIMO = "ultimo-login";
const POR_EMAIL = /^(password|otp|recovery|invite|magiclink|email\/signup|email_change)$/;

/** Como a pessoa entrou nesta sessão. O Supabase escreve no próprio login se foi por e-mail ou por outra conta. */
function meioDa(sessao: Session): Meio | null {
  const corpo = sessao.access_token.split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/") ?? "";
  const { amr } = JSON.parse(atob(corpo)) as { amr?: { method: string; timestamp: number }[] };
  const jeito = amr?.filter((a) => a.method !== "token_refresh").sort((a, b) => b.timestamp - a.timestamp)[0]?.method;
  if (!jeito) return null;
  if (POR_EMAIL.test(jeito)) return "email";
  const conta = sessao.user.identities?.filter((i) => i.provider in PROVEDORES)
    .sort((a, b) => (b.last_sign_in_at ?? "").localeCompare(a.last_sign_in_at ?? ""))[0];
  return (conta?.provider as Provedor | undefined) ?? null;
}

/** Fica só neste aparelho, sem dizer de quem é a conta, para a pessoa lembrar por onde entra. */
export const ultimoMeio = () => {
  try {
    return localStorage.getItem(ULTIMO) as Meio | null;
  } catch {
    return null;
  }
};
export function acompanharLogin() {
  supabase.auth.onAuthStateChange((_, sessao) => {
    try {
      const meio = sessao && meioDa(sessao);
      if (meio) localStorage.setItem(ULTIMO, meio);
    } catch { /* sem isso, só não aparece a etiqueta */ }
  });
}

/** Na primeira entrada pelo Google, guarda o aceite dos termos e aproveita o nome. */
export async function completarConta(usuario: User) {
  const { provider } = usuario.app_metadata;
  if (!provider || provider === "email" || usuario.user_metadata.termos) return;
  const dados = usuario.user_metadata as { full_name?: string; name?: string };
  const nome = (dados.full_name ?? dados.name ?? "").trim().slice(0, 80);
  const conta = await chamar<{ nome: string | null; foto: string | null }>("minha_conta");
  if (!conta.nome && nome.length > 1) await chamar("salvar_conta", { p_nome: nome, p_foto: conta.foto });
  await supabase.auth.updateUser({ data: { termos: VERSAO_TERMOS } });
}
