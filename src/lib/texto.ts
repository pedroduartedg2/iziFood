/** Sem acento e em minúsculas, para a busca achar "sao paulo". */
export const simples = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const soPalavras = (texto: string) => simples(texto).replace(/[^a-z0-9]+/g, " ").trim();
/** Igual à busca de itens no banco: cada palavra precisa aparecer, e "pizzas" também acha "pizza". */
export const acha = (busca: string, texto: string) => {
  const onde = soPalavras(texto);
  return soPalavras(busca).split(" ").every((p) => onde.includes(p.length > 3 ? p.replace(/s+$/, "") : p));
};
