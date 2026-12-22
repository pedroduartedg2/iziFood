import type { ItemSacola } from "./aparelho";
import type { Cardapio, Produto } from "./tipos";

/** Preço de uma unidade com as opções escolhidas, ou null se algo saiu do cardápio. O banco refaz esta conta. */
export function precoDoItem(
  produto: Pick<Produto, "preco_centavos" | "tamanhos" | "adicionais"> | undefined,
  item: Pick<ItemSacola, "tamanho" | "adicionais">,
): number | null {
  if (!produto) return null;
  let total: number | undefined = produto.preco_centavos;
  if (produto.tamanhos.length || item.tamanho) {
    total = produto.tamanhos.find((t) => t.nome === item.tamanho)?.preco_centavos;
  }
  if (total === undefined) return null;
  for (const nome of item.adicionais) {
    const adicional = produto.adicionais.find((a) => a.nome === nome);
    if (!adicional) return null;
    total += adicional.preco_centavos;
  }
  return total;
}

/** null: a loja cobra por bairro e não atende esse. */
export function taxaDoBairro(loja: Pick<Cardapio, "bairros" | "taxa_centavos">, bairro: string): number | null {
  if (!loja.bairros.length) return loja.taxa_centavos;
  return loja.bairros.find((b) => b.nome === bairro)?.preco_centavos ?? null;
}

export const descreverOpcoes = (item: Pick<ItemSacola, "tamanho" | "adicionais">) =>
  [item.tamanho, ...item.adicionais].filter(Boolean).join(", ");
