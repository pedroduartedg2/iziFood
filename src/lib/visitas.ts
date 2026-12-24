import type { Cenario } from "./simulador";
import type { TipoDeLoja } from "../telas/apresentacao/exemplos";

/** Uma loja que o representante vai visitar. Fica só no aparelho dele: nada disso vai para o servidor. */
export interface Visita {
  id: string;
  nome: string;
  tipo: TipoDeLoja;
  cor: string | null;
  /** A imagem inteira, já reduzida, em data URL. */
  logo: string | null;
  cenario: Cenario;
}

const GUARDADO = "izi.visitas";

export function lerVisitas(): Visita[] {
  try {
    return JSON.parse(localStorage.getItem(GUARDADO) ?? "[]") as Visita[];
  } catch {
    return [];
  }
}

/** Guarda as 20 mais recentes. Sem espaço, vale só enquanto a página estiver aberta. */
export function guardarVisitas(visitas: Visita[]) {
  try {
    localStorage.setItem(GUARDADO, JSON.stringify(visitas.slice(0, 20)));
  } catch { /* navegação privada ou aparelho cheio */ }
}

/** Reduz o logo para caber folgado no aparelho. Mantém a transparência. */
export async function reduzirLogo(arquivo: File): Promise<string> {
  let imagem: ImageBitmap;
  try {
    imagem = await createImageBitmap(arquivo);
  } catch {
    throw new Error("Não consegui abrir essa imagem. Use JPG ou PNG.");
  }
  const escala = Math.min(1, 360 / Math.max(imagem.width, imagem.height));
  const tela = document.createElement("canvas");
  tela.width = Math.round(imagem.width * escala);
  tela.height = Math.round(imagem.height * escala);
  tela.getContext("2d")!.drawImage(imagem, 0, 0, tela.width, tela.height);
  return tela.toDataURL("image/webp", 0.86);
}
