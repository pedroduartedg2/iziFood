import { createClient } from "@supabase/supabase-js";
import { CHAVE_PADRAO, URL_PADRAO } from "../projeto";

/** A volta do Google ou do link do e-mail deu errado. Lido antes de o Supabase limpar o endereço. */
export const VOLTA_COM_ERRO = /[#&?]error_code=(?!otp_expired)/.test(window.location.hash + window.location.search);

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL || URL_PADRAO,
  import.meta.env.VITE_SUPABASE_KEY || CHAVE_PADRAO,
);

/** Chama uma função do banco e lança um Error com a mensagem em português que ela devolve. */
export async function chamar<T = void>(funcao: string, parametros: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(funcao, parametros);
  if (error) throw new Error(mensagemDeErro(error));
  return data as T;
}

/** produtos: fotos e logos das lojas. pessoas: a foto de cada conta. cnh: privado, só abre com link temporário. */
export type Balde = BaldePublico | "cnh";
export type BaldePublico = "produtos" | "pessoas";

export const urlDaFoto = (caminho: string, balde: BaldePublico = "produtos") =>
  supabase.storage.from(balde).getPublicUrl(caminho).data.publicUrl;

export function mensagemDeErro(erro: { message: string; code?: string }) {
  if (/fetch|network/i.test(erro.message)) return "Sem conexão. Confira sua internet e tente de novo.";
  if (erro.code === "P0001" || erro.code === "42501") return erro.message;
  if (erro.code === "23505") return "Esse endereço já está em uso. Escolha outro.";
  if (erro.message.includes("lojas_slug_livre")) return "Esse link é reservado. Escolha outro.";
  if (erro.code === "23514") return "Algum campo está inválido. Confira os dados e tente de novo.";
  return "Não deu certo agora. Tente de novo em instantes.";
}
