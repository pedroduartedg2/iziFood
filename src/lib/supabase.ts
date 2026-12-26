import { createClient, FunctionsHttpError } from "@supabase/supabase-js";
import { CHEGADA } from "./google"; // antes do cliente do Supabase, que também lê o endereço
import { PAINEL_DEMO } from "./apps";
import { CHAVE_PADRAO, URL_PADRAO } from "../projeto";

let erroNaVolta = CHEGADA === null || /[#&?]error_code=(?!otp_expired)/.test(window.location.hash + window.location.search);
/** A volta do Google ou do link do e-mail deu errado. Lido antes de o Supabase limpar o endereço. */
export const voltouComErro = () => erroNaVolta;

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL || URL_PADRAO,
  import.meta.env.VITE_SUPABASE_KEY || CHAVE_PADRAO,
  // Na demonstração do painel nada sai daqui, nem a conta de quem estiver logado neste navegador.
  PAINEL_DEMO ? {
    global: { fetch: async (...pedido) => (await import("./servidorDemo")).responder(...pedido) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  } : undefined,
);

/** Há um login guardado neste aparelho. Ainda pode ter vencido: serve só para escolher o que mostrar enquanto confere. */
export const temSessao = () => PAINEL_DEMO !== null || Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k));

/** Troca o comprovante do Google pela conta. Roda antes da primeira tela, para ela já abrir com a pessoa dentro. */
export async function concluirEntrada() {
  if (!CHEGADA) return;
  const demora = new Promise<false>((r) => setTimeout(r, 12_000, false));
  const troca = supabase.auth.signInWithIdToken({ provider: "google", token: CHEGADA.comprovante, nonce: CHEGADA.nonce });
  erroNaVolta = !(await Promise.race([troca.then(({ error }) => !error, () => false), demora]));
}

/** Chama uma função do banco e lança um Error com a mensagem em português que ela devolve. */
export async function chamar<T = void>(funcao: string, parametros: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(funcao, parametros);
  if (error) throw new Error(mensagemDeErro(error));
  return data as T;
}

/** produtos: fotos e logos das lojas. pessoas: a foto de cada conta. cnh: privado, só abre com link temporário. material: privado, do representante. */
export type Balde = BaldePublico | "cnh" | "material";
export type BaldePublico = "produtos" | "pessoas";

/** Nas lojas de demonstração, a foto é do próprio site ou está inteira aqui. */
export const urlDaFoto = (caminho: string, balde: BaldePublico = "produtos") =>
  /^(\/|data:)/.test(caminho) ? caminho : supabase.storage.from(balde).getPublicUrl(caminho).data.publicUrl;

export function mensagemDeErro(erro: { message: string; code?: string }) {
  if (/fetch|network/i.test(erro.message)) return "Sem conexão. Confira sua internet e tente de novo.";
  if (erro.code === "P0001" || erro.code === "42501") return erro.message;
  if (erro.code === "23505") return "Esse endereço já está em uso. Escolha outro.";
  if (erro.message.includes("lojas_slug_livre")) return "Esse link é reservado. Escolha outro.";
  if (erro.code === "23514") return "Algum campo está inválido. Confira os dados e tente de novo.";
  return "Não deu certo agora. Tente de novo em instantes.";
}

/** O servidor respondeu que não. Sem internet é outro erro. */
export class Recusa extends Error {}

/** Uma das funções do servidor. Lança um Error com a mensagem em português que ela devolve. */
export async function chamarFuncao<T>(funcao: string, corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(funcao, { body: corpo });
  if (!error) return data as T;
  if (!(error instanceof FunctionsHttpError)) throw new Error("Sem conexão. Confira sua internet e tente de novo.");
  const { erro } = (await error.context.json().catch(() => ({}))) as { erro?: string };
  throw new Recusa(erro ?? "Não deu certo agora. Tente de novo em instantes.");
}
