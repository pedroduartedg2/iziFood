import { PAINEL_DEMO } from "./apps";
import { ehPronta } from "./galeria";
import { type Balde, type BaldePublico, supabase, urlDaFoto } from "./supabase";

const LADO = { produtos: 900, pessoas: 400 };

/** Uma foto de celular de 5 MB vira uns 100 KB, dependendo do lado maior. */
async function reduzir(arquivo: File, lado: number) {
  let imagem: ImageBitmap;
  try {
    imagem = await createImageBitmap(arquivo);
  } catch {
    throw new Error("Não consegui abrir essa foto. Use uma imagem JPG ou PNG.");
  }
  const escala = Math.min(1, lado / Math.max(imagem.width, imagem.height));
  const tela = document.createElement("canvas");
  tela.width = Math.round(imagem.width * escala);
  tela.height = Math.round(imagem.height * escala);
  const pincel = tela.getContext("2d")!;
  pincel.fillStyle = "#fff"; // PNG transparente ficaria preto em JPEG
  pincel.fillRect(0, 0, tela.width, tela.height);
  pincel.drawImage(imagem, 0, 0, tela.width, tela.height);
  imagem.close();
  return tela;
}

/** Para ler o que está escrito: maior que a foto de um produto, em base64 e sem o começo do endereço. */
export const fotoParaLer = async (arquivo: File) => (await reduzir(arquivo, 2000)).toDataURL("image/jpeg", 0.82).split(",")[1]!;

/** Para a IA melhorar: um pouco maior que a que vai para o cardápio. */
export const fotoParaMelhorar = async (arquivo: File) => (await reduzir(arquivo, 1280)).toDataURL("image/jpeg", 0.9).split(",")[1]!;

export function arquivoDeBase64(dados: string, tipo: string) {
  return new File([Uint8Array.from(atob(dados), (c) => c.charCodeAt(0))], "foto", { type: tipo });
}

/** A foto que já está no cardápio, de volta como arquivo. */
export async function baixarFoto(caminho: string) {
  const url = urlDaFoto(caminho);
  const inteira = /^data:([^;]+);base64,(.+)$/.exec(url);
  if (inteira) return arquivoDeBase64(inteira[2]!, inteira[1]!);
  const r = await fetch(url).catch(() => null);
  if (!r?.ok) throw new Error("Não consegui abrir a foto. Confira sua internet e tente de novo.");
  const blob = await r.blob();
  return new File([blob], "foto", { type: blob.type });
}

/** Reduz no aparelho antes de enviar. */
export async function enviarFoto(dono: string, arquivo: File, balde: BaldePublico = "produtos"): Promise<string> {
  const tela = await reduzir(arquivo, LADO[balde]);
  if (PAINEL_DEMO) return tela.toDataURL("image/jpeg", 0.7);
  const reduzida = await new Promise<Blob | null>((pronto) => tela.toBlob(pronto, "image/jpeg", 0.82));
  if (!reduzida) throw new Error("Não consegui preparar essa foto. Tente outra.");

  const caminho = `${dono}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage
    .from(balde)
    .upload(caminho, reduzida, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (error) throw new Error("A foto não foi enviada. Confira sua internet e tente de novo.");
  return caminho;
}

const LIMITE_CNH = 5 * 1024 * 1024;

export async function enviarCnh(dono: string, arquivo: File): Promise<string> {
  if (await arquivo.slice(0, 5).text() !== "%PDF-") throw new Error("Esse arquivo não é um PDF. Envie o PDF da CNH digital, não uma foto.");
  if (arquivo.size > LIMITE_CNH) throw new Error("Esse PDF passa de 5 MB. Exporte a CNH de novo no app do governo.");
  const caminho = `${dono}/${crypto.randomUUID()}.pdf`;
  const { error } = await supabase.storage.from("cnh").upload(caminho, arquivo, { contentType: "application/pdf", cacheControl: "0" });
  if (error) throw new Error("A CNH não foi enviada. Confira sua internet e tente de novo.");
  return caminho;
}

/** Fica só a CNH que vale. Limpa também o que sobrou de um envio que falhou no meio. */
export async function manterSoEstaCnh(dono: string, caminho: string) {
  const pasta = supabase.storage.from("cnh");
  const { data } = await pasta.list(dono, { limit: 1000 });
  const sobras = (data ?? []).map((f) => `${dono}/${f.name}`).filter((c) => c !== caminho);
  if (sobras.length) await pasta.remove(sobras);
}

/** Melhor esforço: se falhar, sobra um arquivo sem uso, e nada quebra. As da galeria são do site e ficam. */
export const apagarFoto = async (caminho: string, balde: Balde = "produtos") => { if (!ehPronta(caminho)) await supabase.storage.from(balde).remove([caminho]); };

/** Todos os arquivos de uma loja ou de uma pessoa. */
export async function apagarFotosDe(dono: string, balde: Balde) {
  const pasta = supabase.storage.from(balde);
  const { data, error } = await pasta.list(dono, { limit: 1000 });
  const falha = error ?? (data.length ? (await pasta.remove(data.map((f) => `${dono}/${f.name}`))).error : null);
  if (falha) throw new Error("Os arquivos não foram apagados. Confira sua internet e tente de novo.");
}
