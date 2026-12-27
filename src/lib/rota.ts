import { separarEndereco } from "./cep";
import { distancia, type Ponto } from "./cidades";
import { mesmoNome } from "./texto";

export interface Parada {
  id: string;
  bairro: string;
  /** Minutos que a pessoa já esperou. */
  espera: number;
  ponto?: Ponto;
  /** A hora que a loja prometeu, em milissegundos. */
  prometido?: number;
}

/** A rua dá voltas: uns 35% a mais que a linha reta, a 20 km/h no meio da cidade. */
const minutosEntre = (a: Ponto, b: Ponto) => (distancia(a, b) * 1.35 / 20) * 60;
/** Achar a casa, entregar e receber. */
const NA_PORTA = 3;
/** Local errado ou de outra cidade: não entra na conta. */
const LONGE_KM = 40;
/** Uma parada a mais só vale se atrasar pouco quem já está na saída. */
const DESVIO = 8;
const CABEM = 5;

const temLocal = (loja: Ponto) => (p: Parada) => p.ponto && distancia(loja, p.ponto) < LONGE_KM;

/** Em quantos minutos cada parada é entregue, saindo da loja. */
function chegadas(loja: Ponto, rota: Parada[]) {
  let [aqui, minutos] = [loja, 0];
  return rota.map((p) => {
    minutos += minutosEntre(aqui, p.ponto!) + NA_PORTA;
    aqui = p.ponto!;
    return minutos;
  });
}

/** Em quantos minutos quem sai agora chega a cada porta. Para na primeira que não sabemos onde fica. */
export function previsoes(loja: Ponto | null, rota: Parada[]) {
  const falta = loja ? rota.findIndex((p) => !temLocal(loja)(p)) : 0;
  return loja ? chegadas(loja, falta < 0 ? rota : rota.slice(0, falta)).map((minutos) => minutos - NA_PORTA) : [];
}

/** A última hora de sair sem passar do que a loja prometeu, em milissegundos. null: nada prometido, ou não sabemos onde fica. */
export function sairAte(loja: Ponto | null, rota: Parada[]): number | null {
  const chega = previsoes(loja, rota);
  if (chega.length < rota.length) return null;
  const horas = rota.flatMap((p, i) => (p.prometido ? [p.prometido - chega[i]! * 60_000] : []));
  return horas.length ? Math.min(...horas) : null;
}

/** Da loja até voltar para ela. */
export function minutosDaRota(loja: Ponto, rota: Parada[]) {
  const ultima = rota.at(-1);
  return ultima ? chegadas(loja, rota).at(-1)! + minutosEntre(ultima.ponto!, loja) : 0;
}

/** Quanto a saída custa para quem espera. Quem espera há mais tempo pesa mais. */
export const custo = (loja: Ponto, rota: Parada[]) =>
  chegadas(loja, rota).reduce((soma, minutos, i) => soma + minutos * (1 + rota[i]!.espera / 30), 0);

/** A ordem em que as pessoas esperam menos: encaixa uma por uma no melhor lugar e depois tenta trocar de lugar e inverter trechos. */
function melhorOrdem(loja: Ponto, paradas: Parada[]) {
  const melhor = (opcoes: Parada[][]) => opcoes.reduce((a, b) => (custo(loja, b) < custo(loja, a) ? b : a));
  let rota: Parada[] = [];
  for (const p of paradas) rota = melhor(Array.from({ length: rota.length + 1 }, (_, i) => rota.toSpliced(i, 0, p)));
  for (;;) {
    const outras = rota.flatMap((p, de) => rota.flatMap((_, ate) => [
      rota.toSpliced(de, 1).toSpliced(ate, 0, p),
      ...(de < ate ? [[...rota.slice(0, de), ...rota.slice(de, ate + 1).reverse(), ...rota.slice(ate + 1)]] : []),
    ]));
    const nova = melhor([rota, ...outras]);
    if (nova === rota || custo(loja, nova) > custo(loja, rota) - 0.01) return rota;
    rota = nova;
  }
}

/** Sem saber onde fica, vai logo depois de quem é do mesmo bairro, ou no fim. */
export function ordenar(loja: Ponto | null, paradas: Parada[]): { ordem: Parada[]; semLocal: string[] } {
  const antigos = [...paradas].sort((a, b) => b.espera - a.espera);
  const certas = loja ? antigos.filter(temLocal(loja)) : [];
  const ordem = loja ? melhorOrdem(loja, certas) : [];
  const faltam = antigos.filter((p) => !certas.includes(p));
  for (const p of faltam) {
    const vizinho = ordem.findLastIndex((o) => mesmoNome(o.bairro, p.bairro));
    ordem.splice(vizinho < 0 ? ordem.length : vizinho + 1, 0, p);
  }
  return { ordem, semLocal: faltam.map((p) => p.id) };
}

const atrasados = (loja: Ponto, rota: Parada[]) =>
  previsoes(loja, rota).filter((minutos, i) => (rota[i]!.prometido ?? Infinity) < Date.now() + minutos * 60_000).length;

/** Quem dá para levar junto com o pedido que espera há mais tempo, sem atrasar ninguém à toa. null: melhor ir sozinho, ou não sabemos onde ficam. */
export function sugerir(loja: Ponto | null, paradas: Parada[]): { ids: string[]; minutos: number } | null {
  const [primeiro, ...outros] = [...paradas].sort((a, b) => b.espera - a.espera);
  if (!loja || !primeiro || !temLocal(loja)(primeiro)) return null;
  let rota = [primeiro];
  let livres = outros.filter(temLocal(loja));
  while (rota.length < CABEM && livres.length) {
    const agora = minutosDaRota(loja, rota);
    const jaAtrasados = atrasados(loja, rota);
    const cabem = livres.map((livre) => {
      const com = melhorOrdem(loja, [...rota, livre]);
      return [minutosDaRota(loja, com) - agora, com, livre] as const;
      // Quem chegaria na hora continua chegando na hora.
    }).filter(([mais, com, livre]) => mais <= DESVIO && atrasados(loja, com) <= jaAtrasados + atrasados(loja, [livre]));
    if (!cabem.length) break;
    const [, nova, p] = cabem.reduce((a, b) => (b[0] < a[0] ? b : a));
    rota = nova;
    livres = livres.filter((l) => l !== p);
  }
  return rota.length > 1 ? { ids: rota.map((p) => p.id), minutos: Math.round(minutosDaRota(loja, rota)) } : null;
}

/**
 * Fora do Centro, o Google quase nunca conhece os números de cidade pequena. Com o número no texto ele não acha a rua
 * e escolhe um comércio do bairro. Então o mapa leva até a rua, e a tela mostra o número que falta procurar.
 */
export function noMapa(endereco: string): { texto: string; falta?: string } {
  const { rua, numero, resto } = separarEndereco(endereco);
  const [bairro = "", ...cidade] = resto.split(",").map((p) => p.trim()).filter(Boolean);
  if (!numero || !cidade.length || mesmoNome(bairro, "Centro")) return { texto: endereco };
  return { texto: [rua, bairro, ...cidade].join(", "), falta: /\d/.test(numero) ? numero : undefined };
}

/** No navegador do celular o Google Maps aceita três lugares no meio do caminho. Passou disso, abre em partes. */
const POR_LINK = 4;
export function linksDaRota(lugares: (string | Ponto)[]) {
  // Duas entregas seguidas na mesma rua são uma parada só para o mapa.
  const paradas = lugares.map((l) => (typeof l === "string" ? noMapa(l).texto : String(l))).filter((l, i, todas) => l !== todas[i - 1]);
  const partes = Array.from({ length: Math.ceil(paradas.length / POR_LINK) }, (_, i) => paradas.slice(i * POR_LINK, (i + 1) * POR_LINK));
  return partes.map((parte) => `https://www.google.com/maps/dir/?${new URLSearchParams({
    api: "1", destination: parte.at(-1)!, ...(parte.length > 1 ? { waypoints: parte.slice(0, -1).join("|") } : {}), travelmode: "driving",
  })}`);
}
export const linkMapa = (lugar: string | Ponto) => linksDaRota([lugar])[0]!;
