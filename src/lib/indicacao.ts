/**
 * Quem apresentou o iziFood à loja. O código do representante vem nos links dele (?rep=BIA482) e espera aqui,
 * neste navegador, até o dono criar a loja. O último link aberto é o que vale.
 */
const GUARDADA = "indicacao";
const VALE = 90 * 24 * 60 * 60 * 1000;

const doLink = new URLSearchParams(window.location.search).get("rep")?.toUpperCase();
if (doLink && /^[A-Z]{1,8}\d{3}$/.test(doLink)) {
  try {
    localStorage.setItem(GUARDADA, JSON.stringify({ codigo: doLink, em: Date.now() }));
  } catch { /* navegação privada: o dono digita o código */ }
}

export function indicacao(): string | null {
  try {
    const { codigo, em } = JSON.parse(localStorage.getItem(GUARDADA) ?? "{}") as { codigo?: string; em?: number };
    return codigo && em && Date.now() - em < VALE ? codigo : null;
  } catch {
    return null;
  }
}
export const esquecerIndicacao = () => localStorage.removeItem(GUARDADA);

/** Cada app tem o próprio endereço e não vê o que o outro guardou: o código viaja no link. */
export function comCodigo(link: string, codigo: string | null | undefined = indicacao()) {
  if (!codigo) return link;
  const [antes = "", parte] = link.split("#");
  return `${antes}${antes.includes("?") ? "&" : "?"}rep=${codigo}${parte ? `#${parte}` : ""}`;
}

/** O código de quem está usando a área do representante, para a apresentação, que abre em outra página. */
const MEU = "representante-codigo";
export const meuCodigo = () => localStorage.getItem(MEU);
export const guardarMeuCodigo = (codigo: string | null) => (codigo ? localStorage.setItem(MEU, codigo) : localStorage.removeItem(MEU));
