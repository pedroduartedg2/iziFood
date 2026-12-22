import { supabase } from "./supabase";

const LADO = 900;

/** Reduz a foto no aparelho antes de enviar: uma foto de celular de 5 MB vira uns 100 KB. */
export async function enviarFoto(loja: string, arquivo: File): Promise<string> {
  let imagem: ImageBitmap;
  try {
    imagem = await createImageBitmap(arquivo);
  } catch {
    throw new Error("Não consegui abrir essa foto. Use uma imagem JPG ou PNG.");
  }
  const escala = Math.min(1, LADO / Math.max(imagem.width, imagem.height));
  const tela = document.createElement("canvas");
  tela.width = Math.round(imagem.width * escala);
  tela.height = Math.round(imagem.height * escala);
  const pincel = tela.getContext("2d")!;
  pincel.fillStyle = "#fff"; // PNG transparente ficaria preto em JPEG
  pincel.fillRect(0, 0, tela.width, tela.height);
  pincel.drawImage(imagem, 0, 0, tela.width, tela.height);
  const reduzida = await new Promise<Blob | null>((pronto) => tela.toBlob(pronto, "image/jpeg", 0.82));
  if (!reduzida) throw new Error("Não consegui preparar essa foto. Tente outra.");

  const caminho = `${loja}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage
    .from("produtos")
    .upload(caminho, reduzida, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (error) throw new Error("A foto não foi enviada. Confira sua internet e tente de novo.");
  return caminho;
}

/** Melhor esforço: se falhar, sobra um arquivo sem uso, e nada quebra para a loja. */
export const apagarFoto = (caminho: string) => supabase.storage.from("produtos").remove([caminho]);

export async function apagarFotosDaLoja(loja: string) {
  const pasta = supabase.storage.from("produtos");
  const { data, error } = await pasta.list(loja, { limit: 1000 });
  const falha = error ?? (data.length ? (await pasta.remove(data.map((f) => `${loja}/${f.name}`))).error : null);
  if (falha) throw new Error("As fotos da loja não foram apagadas. Confira sua internet e tente de novo.");
}
