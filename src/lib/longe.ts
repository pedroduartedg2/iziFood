import type { Endereco } from "./aparelho";
import { distancia, maisPerto, type Ponto } from "./cidades";

/** Onde a pessoa está agora. erro: quanto o aparelho pode estar errando, em km. */
export interface Aqui {
  ponto: Ponto;
  erro: number;
}

export interface Longe {
  /** O endereço guardado onde a pessoa parece estar. */
  perto?: Endereco;
  km?: number;
  /** A distância é até a cidade, porque o local exato do endereço ninguém marcou. */
  ateCidade?: boolean;
}

/** Até aqui, é o mesmo lugar. */
const PERTO_KM = 0.15;
/** Daqui em diante, vale perguntar. */
const LONGE_KM = 0.5;

export const temPrecisao = (aqui: Aqui) => aqui.erro <= PERTO_KM;

/** null: a pessoa está no endereço, ou não dá para saber. */
export async function estaLonge(aqui: Aqui, destino: Endereco, outros: Endereco[]): Promise<Longe | null> {
  const ate = (e: Endereco) => (e.ponto ? distancia(aqui.ponto, e.ponto) : Infinity);
  const perto = temPrecisao(aqui)
    ? outros.filter((e) => e.id !== destino.id && ate(e) <= PERTO_KM).sort((a, b) => ate(a) - ate(b))[0]
    : undefined;
  if (destino.ponto) {
    const km = ate(destino);
    return km - aqui.erro > LONGE_KM ? { perto, km } : null;
  }
  if (perto) return { perto };
  if (!destino.cidade) return null;
  // Sem o local do endereço, só dá para ver se a pessoa está em outra cidade: na área de uma e longe da outra.
  const { COORDENADAS } = await import("./coordenadas");
  const la = COORDENADAS[destino.cidade];
  const daqui = maisPerto(aqui.ponto, Object.keys(COORDENADAS), COORDENADAS);
  if (!la || !daqui || daqui === destino.cidade) return null;
  const km = distancia(aqui.ponto, la);
  return km - aqui.erro > 10 && distancia(aqui.ponto, COORDENADAS[daqui]!) < 5 ? { km, ateCidade: true } : null;
}

/** "600 metros", "4 km". */
export const porExtenso = (km: number) => (km < 1 ? `${Math.round(km * 10) * 100} metros` : `${Math.round(km)} km`);
