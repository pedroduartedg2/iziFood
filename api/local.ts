// Diz em que cidade está quem acessa, pelo endereço IP que a Vercel já conhece.
// É aproximado: no celular, a operadora às vezes aparece em uma cidade vizinha. Por isso devolve
// também a cidade com loja mais perto. Nada é guardado.

import { chaveCidade } from "../src/lib/cidades.js";
import { COORDENADAS } from "./_coordenadas.js";

/** Mais longe que isso, é melhor a pessoa escolher. */
const LONGE_KM = 100;

const rad = (graus: number) => (graus * Math.PI) / 180;
function distancia([lat1, lon1]: [number, number], [lat2, lon2]: [number, number]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

function nomeDaCidade(texto: string) {
  try {
    return decodeURIComponent(texto);
  } catch {
    return "";
  }
}

export function GET(pedido: Request): Response {
  const cabecalho = (nome: string) => pedido.headers.get(`x-vercel-ip-${nome}`) ?? "";
  const cidade = nomeDaCidade(cabecalho("city"));
  const uf = cabecalho("country-region");
  const headers = { "cache-control": "private, no-store" };
  if (cabecalho("country") !== "BR" || !cidade || !/^[A-Z]{2}$/.test(uf)) return Response.json(null, { headers });

  const chave = chaveCidade(cidade, uf);
  const pedidas = (new URL(pedido.url).searchParams.get("cidades") ?? "").split(",").slice(0, 500);
  let perto = pedidas.includes(chave) ? chave : null;
  const aqui = COORDENADAS[chave];
  if (!perto && aqui) {
    let menor = LONGE_KM;
    for (const outra of pedidas) {
      const ponto = COORDENADAS[outra];
      const km = ponto ? distancia(aqui, ponto) : Infinity;
      if (km < menor) [menor, perto] = [km, outra];
    }
  }
  return Response.json({ cidade, uf, perto }, { headers });
}
