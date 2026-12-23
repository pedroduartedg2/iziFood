/** Sem acento e em minúsculas, para a busca achar "sao paulo". */
export const simples = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
