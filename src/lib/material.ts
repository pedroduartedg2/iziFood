import type { Local } from "./cidadeDemo";
import { chamar, supabase } from "./supabase";

export interface Material { id: string; titulo: string; arquivo: string }
/** analise: o iziFood ainda confere. cardapio: aprovada, sem itens. pronta: ainda sem pedido entregue. */
export type Fase = "analise" | "cardapio" | "pronta" | "vendendo" | "bloqueada";
export interface LojaTrazida extends Local { nome: string; criado_em: string; fase: Fase }
/** codigo null: quem opera o iziFood e não é representante. */
export interface Area { nome: string | null; codigo: string | null; lojas: LojaTrazida[]; cidades: Local[]; materiais: Material[] }

const balde = () => supabase.storage.from("material");

/** O link abre só por 1 hora, para não valer depois que alguém repassa. */
export async function linkDoMaterial(arquivo: string) {
  const { data } = await balde().createSignedUrl(arquivo, 3600);
  return data?.signedUrl ?? "";
}

export async function baixarMaterial({ arquivo, titulo }: Material) {
  const { data, error } = await balde().download(arquivo);
  if (error) throw new Error("Não deu para baixar agora. Confira sua internet e tente de novo.");
  return new File([data], `${titulo}.pdf`, { type: "application/pdf" });
}

/** "1 Apresentação para a loja.pdf" vira "Apresentação para a loja". */
export const tituloDoArquivo = (nome: string) =>
  nome.normalize("NFC").replace(/\.pdf$/i, "").replace(/^\d+[\s._-]+/, "").trim().slice(0, 80);

/** Mesmo título troca o PDF que já estava lá. */
export async function enviarMaterial(pdf: File) {
  if (await pdf.slice(0, 5).text() !== "%PDF-") throw new Error(`${pdf.name} não é um PDF.`);
  if (pdf.size > 20 * 1024 * 1024) throw new Error(`${pdf.name} passa de 20 MB.`);
  const caminho = `${crypto.randomUUID()}.pdf`;
  const { error } = await balde().upload(caminho, pdf, { contentType: "application/pdf", cacheControl: "0" });
  if (error) throw new Error(`${pdf.name} não foi enviado. Confira sua internet e tente de novo.`);
  try {
    const antigo = await chamar<string | null>("admin_guardar_material", { p_titulo: tituloDoArquivo(pdf.name), p_arquivo: caminho });
    if (antigo) await balde().remove([antigo]);
  } catch (e) {
    await balde().remove([caminho]);
    throw e;
  }
}

export async function apagarMaterial(id: string) {
  const antigo = await chamar<string | null>("admin_apagar_material", { p_id: id });
  if (antigo) await balde().remove([antigo]);
}
