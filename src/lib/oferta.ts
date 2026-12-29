import type { ItemSacola } from "./aparelho";
import type { Cardapio, Produto } from "./tipos";

/** O que acompanha um pedido, na ordem em que vale a pena oferecer. */
const ACOMPANHA = [
  /bebida|refri|suco|água|^chás?( |$)|sem álcool/i,
  /acompanha|porç|porcoes|^batata|molho|adicionais|^extras|entrada/i,
  /sobremesa|^doces?( |$)|sorvete|milk ?shake|^bolos?( |$)/i,
];
/** "Pizzas doces" e "Combos com bebida" são o pedido, e não o que acompanha. */
const PRINCIPAL = /pizza|combo|lanche|burg|prato|promo/i;
/** Bebida alcoólica o app não oferece sozinho. A loja pode escolher à mão. */
const ALCOOL = /cerveja|chopp?\b|vinho|drink|caipi|vodka|whisky|\bgin\b/i;
const QUANTOS = 3;

const tipoDaSecao = (secao: string) => (PRINCIPAL.test(secao) ? -1 : ACOMPANHA.findIndex((e) => e.test(secao)));
const serve = (p: Pick<Produto, "nome" | "categoria">) =>
  tipoDaSecao(p.categoria) >= 0 && (/sem álcool/i.test(`${p.nome} ${p.categoria}`) || !ALCOOL.test(`${p.nome} ${p.categoria}`));

/** As seções de onde o automático tira o que oferecer. */
export const secoesDaOferta = (produtos: Pick<Produto, "nome" | "categoria">[]) =>
  [...new Set(produtos.filter(serve).map((p) => p.categoria))].sort((a, b) => tipoDaSecao(a) - tipoDaSecao(b));

/** O que oferecer a quem está fechando esta sacola. Vazio: nada combina, e a pessoa segue direto. */
export function oferecer(loja: Pick<Cardapio, "oferta" | "produtos">, itens: ItemSacola[]) {
  const { oferta, produtos } = loja;
  if (!oferta) return [];
  const naSacola = new Set(itens.map((i) => i.produto_id));
  const porId = new Map(produtos.map((p) => [p.id, p]));
  if (!oferta.auto) return oferta.produtos.flatMap((id) => (naSacola.has(id) ? [] : porId.get(id) ?? []));

  // Quem já pegou uma bebida, ou um combo que vem com ela, não precisa de outra.
  const pegou = new Set([...naSacola].flatMap((id) => {
    const p = porId.get(id);
    return p ? [p, ...p.combo.flatMap((parte) => parte.opcoes.map((o) => porId.get(o.produto_id)))].map((x) => x && tipoDaSecao(x.categoria)) : [];
  }));
  const vendas = new Map(oferta.produtos.map((id, i) => [id, i]));
  const lugar = (p: { id: string }) => vendas.get(p.id) ?? Infinity;
  const grupos = ACOMPANHA.map((_, tipo) => (pegou.has(tipo) ? [] : produtos.filter((p) => tipoDaSecao(p.categoria) === tipo && serve(p))
    .sort((a, b) => (lugar(a) === lugar(b) ? 0 : lugar(a) - lugar(b)))));
  // Um de cada tipo, depois outro de cada: uma bebida, uma porção e um doce, e não três refrigerantes.
  return Array.from({ length: QUANTOS }, (_, vez) => grupos.flatMap((g) => g[vez] ?? [])).flat().slice(0, QUANTOS);
}
