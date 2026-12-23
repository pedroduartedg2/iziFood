import { type Balde, supabase } from "./supabase";

const LADO = { produtos: 900, pessoas: 400 };

/** Reduz a foto no aparelho antes de enviar: uma foto de celular de 5 MB vira uns 100 KB. */
export async function enviarFoto(dono: string, arquivo: File, balde: Balde = "produtos"): Promise<string> {
  let imagem: ImageBitmap;
  try {
    imagem = await createImageBitmap(arquivo);
  } catch {
    throw new Error("Não consegui abrir essa foto. Use uma imagem JPG ou PNG.");
  }
  const escala = Math.min(1, LADO[balde] / Math.max(imagem.width, imagem.height));
  const tela = document.createElement("canvas");
  tela.width = Math.round(imagem.width * escala);
  tela.height = Math.round(imagem.height * escala);
  const pincel = tela.getContext("2d")!;
  pincel.fillStyle = "#fff"; // PNG transparente ficaria preto em JPEG
  pincel.fillRect(0, 0, tela.width, tela.height);
  pincel.drawImage(imagem, 0, 0, tela.width, tela.height);
  const reduzida = await new Promise<Blob | null>((pronto) => tela.toBlob(pronto, "image/jpeg", 0.82));
  if (!reduzida) throw new Error("Não consegui preparar essa foto. Tente outra.");

  const caminho = `${dono}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage
    .from(balde)
    .upload(caminho, reduzida, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (error) throw new Error("A foto não foi enviada. Confira sua internet e tente de novo.");
  return caminho;
}

/** Melhor esforço: se falhar, sobra um arquivo sem uso, e nada quebra. */
export const apagarFoto = (caminho: string, balde: Balde = "produtos") => supabase.storage.from(balde).remove([caminho]);

/** Todas as fotos de uma loja ou de uma pessoa. */
export async function apagarFotosDe(dono: string, balde: Balde) {
  const pasta = supabase.storage.from(balde);
  const { data, error } = await pasta.list(dono, { limit: 1000 });
  const falha = error ?? (data.length ? (await pasta.remove(data.map((f) => `${dono}/${f.name}`))).error : null);
  if (falha) throw new Error("As fotos não foram apagadas. Confira sua internet e tente de novo.");
}
