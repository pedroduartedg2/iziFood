import type { ItemSacola } from "./aparelho";
import { chaveCidade } from "./cidades";
import type { Cardapio, Cupom, Opcao, Produto } from "./tipos";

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

export interface LocalDeEntrega {
  chave: string;
  cidade: string;
  uf: string;
  taxa: number;
  /** Vazio: a mesma taxa para a cidade toda. */
  bairros: Opcao[];
}

/** Onde a loja entrega: a cidade dela e depois as outras que ela escolheu. */
export function ondeEntrega(loja: Pick<Cardapio, "cidade" | "uf" | "cidades" | "bairros" | "taxa_centavos">): LocalDeEntrega[] {
  const daLoja = chaveCidade(loja.cidade, loja.uf);
  return [
    { chave: daLoja, cidade: loja.cidade, uf: loja.uf, taxa: loja.taxa_centavos, bairros: loja.bairros },
    ...loja.cidades.map((c) => ({
      chave: chaveCidade(c.cidade, c.uf), cidade: c.cidade, uf: c.uf, taxa: c.preco_centavos, bairros: c.bairros ?? [],
    })).filter((c) => c.chave !== daLoja),
  ];
}

/** null: falta a cidade, ou ela tem taxa por bairro e esse não está na lista. */
export function taxaDeEntrega(local: LocalDeEntrega | undefined, bairro: string): number | null {
  if (!local) return null;
  if (!local.bairros.length) return local.taxa;
  return local.bairros.find((b) => b.nome === bairro)?.preco_centavos ?? null;
}

/** Todas as taxas que o local pode ter. */
export const taxasDe = (local: Pick<LocalDeEntrega, "taxa" | "bairros">) =>
  local.bairros.length ? local.bairros.map((b) => b.preco_centavos) : [local.taxa];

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
