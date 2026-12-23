// Diz em que cidade está quem acessa, pelo endereço IP que a Vercel já conhece.
// É aproximado: no celular, a operadora às vezes aparece em uma cidade vizinha. Por isso devolve
// também a cidade com loja mais perto. Nada é guardado.

import { chaveCidade, maisPerto } from "../src/lib/cidades.js";
import { COORDENADAS } from "../src/lib/coordenadas.js";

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
  const aqui = COORDENADAS[chave];
  const perto = pedidas.includes(chave) ? chave : aqui ? maisPerto(aqui, pedidas, COORDENADAS) : null;
  return Response.json({ cidade, uf, perto }, { headers });
}
