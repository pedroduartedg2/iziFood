import { useLayoutEffect } from "react";

type Rgb = [number, number, number];
const paraRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const paraHex = (cor: Rgb) => `#${cor.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;

/** parte 0 é só a primeira cor, 1 é só a segunda. */
const misturar = (a: string, b: string, parte: number) => {
  const [x, y] = [paraRgb(a), paraRgb(b)];
  return paraHex(x.map((n, i) => n + (y[i]! - n) * parte) as Rgb);
};

function luz(hex: string) {
  const [r, g, b] = paraRgb(hex).map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** De 1 (iguais) a 21. Texto precisa de 4,5 para dar para ler. */
export function contraste(a: string, b: string) {
  const [x, y] = [luz(a), luz(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Preto puro: com ele ou com o branco, qualquer cor passa de 4,5.
const PRETO = "#000000";
const sobre = (cor: string) => (contraste("#ffffff", cor) >= contraste(PRETO, cor) ? "#ffffff" : PRETO);

/** Uma cor da loja vira o tema inteiro, sempre com texto legível, seja qual for a cor. */
export function tema(cor: string): Record<`--${string}`, string> {
  const claro = misturar(cor, "#ffffff", 0.92);
  let marca = cor;
  while (contraste(marca, claro) < 4.6) marca = misturar(marca, "#000000", 0.06);
  // Cor quase branca some no fundo branco: o botão usa a versão escura.
  const botao = contraste(cor, "#ffffff") < 1.15 ? marca : cor;
  return {
    "--capa": cor,
    "--sobre-capa": sobre(cor),
    "--capa-suave": sobre(cor),
    "--limao": botao,
    "--limao-forte": misturar(botao, "#000000", 0.1),
    "--sobre-limao": sobre(botao),
    "--marca": marca,
    "--marca-escura": misturar(marca, "#000000", 0.3),
    "--lilas": claro,
    "--linha": misturar(marca, "#ffffff", 0.82),
    "--borda": misturar(marca, "#ffffff", 0.62),
    "--fundo": misturar(cor, "#ffffff", 0.97),
    "--tinta": misturar(marca, "#141414", 0.88),
    "--cinza": misturar(marca, "#4d4d4d", 0.85),
  };
}

/** Pinta a tela com a cor da loja enquanto o cliente está nela. */
export function useTema(cor: string | null | undefined) {
  useLayoutEffect(() => {
    if (!cor) return;
    const raiz = document.documentElement;
    const barra = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const antes = barra?.content;
    const nomes = Object.entries(tema(cor));
    for (const [nome, valor] of nomes) raiz.style.setProperty(nome, valor);
    if (barra) barra.content = cor;
    return () => {
      for (const [nome] of nomes) raiz.style.removeProperty(nome);
      if (barra && antes) barra.content = antes;
    };
  }, [cor]);
}

/** A cor viva que mais aparece no logo. null: logo em preto e branco ou que não deu para ler. */
export async function corDoLogo(endereco: string): Promise<string | null> {
  const imagem = new Image();
  imagem.crossOrigin = "anonymous";
  imagem.src = endereco;
  try {
    await imagem.decode();
    const lado = 48;
    const tela = document.createElement("canvas");
    tela.width = tela.height = lado;
    const c = tela.getContext("2d", { willReadFrequently: true })!;
    c.drawImage(imagem, 0, 0, lado, lado);
    const pontos = c.getImageData(0, 0, lado, lado).data;
    // Soma por tom, em 24 grupos, com mais peso para o que é mais vivo.
    const grupos = Array.from({ length: 24 }, () => ({ peso: 0, soma: [0, 0, 0] as Rgb }));
    for (let i = 0; i < pontos.length; i += 4) {
      const cor = [pontos[i]!, pontos[i + 1]!, pontos[i + 2]!] as Rgb;
      const [r, g, b] = cor;
      const maior = Math.max(r, g, b);
      const viva = maior - Math.min(r, g, b);
      if (pontos[i + 3]! < 200 || viva < 50) continue;
      const tom = maior === r ? ((g - b) / viva + 6) % 6 : maior === g ? (b - r) / viva + 2 : (r - g) / viva + 4;
      const grupo = grupos[Math.floor(tom * 4) % 24]!;
      grupo.peso += viva;
      cor.forEach((n, k) => { grupo.soma[k]! += n * viva; });
    }
    const vence = grupos.reduce((a, b) => (b.peso > a.peso ? b : a));
    // Um detalhe colorido num logo preto não é a cor da loja.
    return vence.peso < lado * lado * 5 ? null : paraHex(vence.soma.map((n) => n / vence.peso) as Rgb);
  } catch {
    return null;
  }
}
