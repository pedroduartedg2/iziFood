/** Igual a chave_cidade no banco: "São Paulo", "SP" vira "sao-paulo-sp". */
export const chaveCidade = (cidade: string, uf: string) =>
  `${cidade.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${uf.trim().toLowerCase()}`;

/** Latitude e longitude. */
export type Ponto = [number, number];

/** Mais longe que isso, é melhor a pessoa escolher. */
const LONGE_KM = 100;

const rad = (graus: number) => (graus * Math.PI) / 180;
/** Em km, em linha reta. */
export function distancia([lat1, lon1]: Ponto, [lat2, lon2]: Ponto) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/** Das cidades dadas, a mais perto do ponto. null: nenhuma por perto. */
export function maisPerto(aqui: Ponto, chaves: string[], coordenadas: Record<string, Ponto>) {
  let menor = LONGE_KM;
  let perto: string | null = null;
  for (const chave of chaves) {
    const ponto = coordenadas[chave];
    const km = ponto ? distancia(aqui, ponto) : Infinity;
    if (km < menor) [menor, perto] = [km, chave];
  }
  return perto;
}

export interface CidadePerto {
  chave: string;
  cidade: string;
  uf: string;
  km: number;
}

/** As outras cidades em até 100 km, da mais perto para a mais longe. A distância é em linha reta. */
export async function cidadesPerto(cidade: string, uf: string): Promise<CidadePerto[]> {
  const [{ COORDENADAS }, { default: lista }] = await Promise.all([import("./coordenadas"), import("./cidades.json")]);
  const daqui = chaveCidade(cidade, uf);
  const aqui = COORDENADAS[daqui];
  if (!aqui) return [];
  return Object.entries(lista as Record<string, string[]>)
    .flatMap(([sigla, nomes]) => nomes.map((nome) => {
      const chave = chaveCidade(nome, sigla);
      const ponto = COORDENADAS[chave];
      return { chave, cidade: nome, uf: sigla, km: ponto ? distancia(aqui, ponto) : Infinity };
    }))
    .filter((c) => c.km <= LONGE_KM && c.chave !== daqui)
    .sort((a, b) => a.km - b.km);
}

export interface Local {
  cidade: string;
  uf: string;
  /** Das cidades pedidas, a mais perto de quem acessa. null: nenhuma por perto. */
  perto: string | null;
}

/** Cidade aproximada, pelo endereço IP. Não pede permissão e não fica guardada. */
export async function ondeEstou(cidades: string[] = []): Promise<Local | null> {
  try {
    const resposta = await fetch(`/api/local?cidades=${cidades.join(",")}`);
    return resposta.ok ? ((await resposta.json()) as Local | null) : null;
  } catch {
    return null; // sem isso, a pessoa escolhe na lista
  }
}

export const temLocalizacao = () => "geolocation" in navigator;

/** "granted" usa sem perguntar, "prompt" abre a pergunta do navegador. */
export async function permissaoDeLocalizacao(): Promise<PermissionState> {
  if (!temLocalizacao()) return "denied";
  try {
    return (await navigator.permissions.query({ name: "geolocation" })).state;
  } catch {
    return "prompt"; // Safari antigo não responde
  }
}

/** Onde o aparelho está e quanto ele pode estar errando, em km. exata: usa o GPS e não aceita uma leitura antiga. */
export async function posicaoDoAparelho(exata: boolean): Promise<{ ponto: Ponto; erro: number }> {
  const { coords } = await new Promise<GeolocationPosition>((certo, errado) =>
    navigator.geolocation.getCurrentPosition(certo, errado, {
      timeout: 15_000, enableHighAccuracy: exata, maximumAge: exata ? 60_000 : 600_000,
    }),
  );
  return { ponto: [coords.latitude, coords.longitude], erro: coords.accuracy / 1000 };
}

/**
 * A cidade mais perto pela localização do aparelho, entre as dadas ou entre todas do Brasil.
 * A conta é feita aqui mesmo: a localização não sai do aparelho.
 */
export async function cidadePeloAparelho(chaves?: string[]): Promise<string | null> {
  const { ponto } = await posicaoDoAparelho(false).catch((erro: GeolocationPositionError) => {
    throw new Error(erro.code === 1
      ? "A localização está bloqueada para este site. Escolha a cidade na lista."
      : "Não conseguimos achar sua localização. Escolha a cidade na lista.");
  });
  const { COORDENADAS } = await import("./coordenadas");
  return maisPerto(ponto, chaves ?? Object.keys(COORDENADAS), COORDENADAS);
}
