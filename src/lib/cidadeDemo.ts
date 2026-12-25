import { chaveCidade } from "./cidades";

/**
 * A cidade em que as lojas de demonstração aparecem. O representante escolhe entre as dele, e ela vem no link:
 * ?cidade=tombos-mg, ou várias, com a escolhida na frente. Fica guardada só neste navegador.
 */
export interface Local { cidade: string; uf: string }
const GUARDADA = "demonstracao-cidades";
const PADRAO: Local = { cidade: "Tombos", uf: "MG" };

export const chaveDe = (l: Local) => chaveCidade(l.cidade, l.uf);
export const nomeDe = (l: Local) => `${l.cidade} - ${l.uf}` as const;

const ehLocal = (l: unknown): l is Local => typeof (l as Local | null)?.cidade === "string" && typeof (l as Local).uf === "string";
function guardadas(): Local[] {
  try {
    const lidas: unknown = JSON.parse(localStorage.getItem(GUARDADA) ?? "[]");
    return Array.isArray(lidas) ? lidas.filter(ehLocal) : [];
  } catch {
    return [];
  }
}

/** A primeira é a que está valendo. */
let cidades = guardadas();
export const cidadeDaDemo = () => cidades[0] ?? PADRAO;
export const cidadesDaDemo = () => (cidades.length ? cidades : [PADRAO]);

function guardar(novas: Local[]) {
  cidades = novas;
  try {
    localStorage.setItem(GUARDADA, JSON.stringify(novas));
  } catch { /* sem espaço, vale até a página fechar */ }
}

export function trocarCidadeDaDemo(chave: string) {
  const nova = cidades.find((l) => chaveDe(l) === chave);
  if (nova) guardar([nova, ...cidades.filter((l) => l !== nova)]);
}

/** Antes de desenhar a página: lê as cidades do link. Só entra a que existe na lista do Brasil. */
export async function lerCidadeDoLink() {
  const { pathname, search } = window.location;
  const pedidas = /^\/demo(\/|$)/.test(pathname) ? new URLSearchParams(search).get("cidade")?.toLowerCase().split(",").slice(0, 50) : null;
  if (!pedidas) return;
  // Uma só, que já está entre as guardadas: as outras continuam na lista.
  if (pedidas.length === 1 && cidades.some((l) => chaveDe(l) === pedidas[0])) return trocarCidadeDaDemo(pedidas[0]!);
  const { default: lista } = await import("./cidades.json");
  const novas = pedidas.flatMap((chave) => {
    const uf = chave.slice(-2).toUpperCase();
    const cidade = (lista as Record<string, string[]>)[uf]?.find((c) => chaveCidade(c, uf) === chave);
    return cidade ? [{ cidade, uf }] : [];
  });
  if (novas.length) guardar(novas);
}
