import type { ItemSacola } from "./aparelho";
import { chaveCidade } from "./cidades";
import type { Cardapio, Cupom, Produto } from "./tipos";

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

/** Onde a loja entrega: a cidade dela e depois as outras que ela escolheu. */
export function ondeEntrega(loja: Pick<Cardapio, "cidade" | "uf" | "cidades">) {
  const daLoja = chaveCidade(loja.cidade, loja.uf);
  return [
    { chave: daLoja, cidade: loja.cidade, uf: loja.uf, taxa: null },
    ...loja.cidades.map((c) => ({ chave: chaveCidade(c.cidade, c.uf), cidade: c.cidade, uf: c.uf, taxa: c.preco_centavos }))
      .filter((c) => c.chave !== daLoja),
  ];
}

/** Taxa na cidade da loja. null: ela cobra por bairro e não atende esse. */
export function taxaDoBairro(loja: Pick<Cardapio, "bairros" | "taxa_centavos">, bairro: string): number | null {
  if (!loja.bairros.length) return loja.taxa_centavos;
  return loja.bairros.find((b) => b.nome === bairro)?.preco_centavos ?? null;
}

export type CupomUsado = Pick<Cupom, "codigo" | "tipo" | "valor" | "minimo_centavos">;

/** O desconto é só nos produtos, sem contar a entrega. Meio centavo fica para a loja, como no banco. */
export function descontoDoCupom(cupom: CupomUsado | null, subtotal: number) {
  if (!cupom || subtotal < cupom.minimo_centavos) return 0;
  return cupom.tipo === "valor" ? cupom.valor : Math.floor((subtotal * cupom.valor) / 100);
}

export const descreverOpcoes = (item: Pick<ItemSacola, "tamanho" | "adicionais">) =>
  [item.tamanho, ...item.adicionais].filter(Boolean).join(", ");

const mesmoItem = (a: ItemSacola, b: ItemSacola) =>
  a.produto_id === b.produto_id && a.observacao === b.observacao && a.tamanho === b.tamanho &&
  a.adicionais.join() === b.adicionais.join();

/** Item igual soma na mesma linha. */
export function somarItem(itens: ItemSacola[], novo: ItemSacola) {
  const igual = itens.find((i) => mesmoItem(i, novo));
  return igual
    ? itens.map((i) => (i === igual ? { ...i, quantidade: Math.min(50, i.quantidade + novo.quantidade) } : i))
    : [...itens, novo];
}
