import { createClient } from "@supabase/supabase-js";

const url: string | undefined = import.meta.env.VITE_SUPABASE_URL;
const chave: string | undefined = import.meta.env.VITE_SUPABASE_KEY;

export const configurado = Boolean(url && chave);
// Sem configuração o App mostra as instruções e nunca chega a usar este cliente.
export const supabase = createClient(url || "http://localhost", chave || "ausente");

/** Chama uma função do banco e lança um Error com a mensagem em português que ela devolve. */
export async function chamar<T = void>(funcao: string, parametros: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(funcao, parametros);
  if (error) throw new Error(mensagemDeErro(error));
  return data as T;
}

export const urlDaFoto = (caminho: string) => supabase.storage.from("produtos").getPublicUrl(caminho).data.publicUrl;

export function mensagemDeErro(erro: { message: string; code?: string }) {
  if (/fetch|network/i.test(erro.message)) return "Sem conexão. Confira sua internet e tente de novo.";
  if (erro.code === "P0001" || erro.code === "42501") return erro.message;
  if (erro.code === "23505") return "Esse endereço já está em uso. Escolha outro.";
  if (erro.message.includes("lojas_slug_livre")) return "Esse link é reservado. Escolha outro.";
  if (erro.code === "23514") return "Algum campo está inválido. Confira os dados e tente de novo.";
  return "Não deu certo agora. Tente de novo em instantes.";
}
