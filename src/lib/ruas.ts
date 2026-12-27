import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { distancia, type Ponto } from "./cidades";
import { simples } from "./texto";

/** Quem serve o mapa. Grátis, também para uso comercial, e só pede o crédito que já aparece no canto dele. */
export const MAPA = "https://tiles.openfreemap.org";

export interface RuaAchada {
  /** Um ponto no meio dela. */
  ponto: Ponto;
  /** Como está no mapa. Pode ter mais de um jeito de escrever. Vazio quando só o bairro foi achado. */
  nomes: string[];
  linhas: Ponto[][];
}

const ZOOM = 14;
const LADO = 2 ** ZOOM;
/** Palavras que cada um escreve de um jeito, ou nem escreve. */
const TIPOS = new Set("rua r avenida av travessa trav tv alameda al praca pca pc rodovia rod estrada est beco viela ladeira largo".split(" "));
const LIGACOES = new Set("de da do das dos e".split(" "));
const POR_EXTENSO: Record<string, string> = {
  dr: "doutor", dra: "doutora", cel: "coronel", cap: "capitao", ten: "tenente", sgt: "sargento", mal: "marechal", gen: "general",
  pe: "padre", prof: "professor", profa: "professora", eng: "engenheiro", dep: "deputado", ver: "vereador", pref: "prefeito",
  pres: "presidente", gov: "governador", sen: "senador", sta: "santa", sto: "santo", n: "nossa", sra: "senhora", jk: "juscelino kubitschek",
  ...Object.fromEntries("um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove vinte"
    .split(" ").map((nome, i) => [nome, String(i + 1)])),
  ...Object.fromEntries(["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi"].map((nome, i) => [nome, String(i + 1)])),
};
const TIPO_IGUAL: Record<string, string> = { r: "rua", av: "avenida", trav: "travessa", tv: "travessa", al: "alameda", pca: "praca", pc: "praca", rod: "rodovia", est: "estrada" };
const tipoDe = (nome: string) => {
  const [primeira = ""] = simples(nome).split(/[^a-z0-9]+/);
  return TIPO_IGUAL[primeira] ?? primeira;
};

function palavras(nome: string) {
  const todas = simples(nome).replace(/[^a-z0-9]+/g, " ").trim().split(" ");
  const semTipo = todas.length > 1 && TIPOS.has(todas[0]!) ? todas.slice(1) : todas;
  return semTipo.filter((p) => !LIGACOES.has(p)).flatMap((p) => (POR_EXTENSO[p] ?? p).split(" "))
    .map((p) => p.replace(/([a-z])\1/g, "$1")); // Anna e Ana, Mello e Melo
}

/** Quantas mudanças de letra para uma palavra virar a outra. Duas vizinhas trocadas de lugar contam como uma. */
function letras(a: string, b: string) {
  const d = [Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    d[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i]![j - 1]! + 1, d[i - 1]![j]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
        i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? d[i - 2]![j - 2]! + 1 : Infinity);
    }
  }
  return d[a.length]![b.length]!;
}
const parecidas = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 4 && letras(a, b) <= (a.length > 7 ? 2 : 1));

/** De 0 a 1: quanto o que a pessoa escreveu bate com o nome no mapa. Um precisa caber inteiro no outro. */
export function semelhanca(escrito: string, noMapa: string) {
  const [a, b] = [palavras(escrito), palavras(noMapa)];
  if (!a.length || !b.length) return 0;
  const [menor, maior] = a.length <= b.length ? [a, b] : [b, a];
  const iguais = menor.filter((p) => maior.some((q) => parecidas(p, q)));
  // "João" sozinho caberia em toda rua João alguma coisa.
  if (iguais.length < menor.length || (menor.length === 1 && maior.length > 1)) return 0;
  const exatas = menor.filter((p) => maior.includes(p)).length;
  // Rua e avenida com o mesmo nome: vale a que a pessoa escreveu.
  return (menor.length + exatas) / (2 * maior.length) - (tipoDe(escrito) === tipoDe(noMapa) ? 0 : 0.02);
}

const xDe = (lon: number) => ((lon + 180) / 360) * LADO;
const yDe = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * LADO;
const pontoDe = (x: number, y: number): Ponto => [
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / LADO))) * 180) / Math.PI, (x / LADO) * 360 - 180,
];

interface Nomeado {
  nome: string;
  linhas: Ponto[][];
}

let modelo: Promise<string> | undefined;
/** O endereço dos pedaços do mapa muda a cada atualização dele. */
const endereco = () => (modelo ??= fetch(`${MAPA}/planet`, { signal: AbortSignal.timeout(8000) })
  .then(async (r) => ((await r.json()) as { tiles: [string] }).tiles[0])
  .catch((e) => { modelo = undefined; throw e; }));

async function lerPedaco(x: number, y: number) {
  const url = (await endereco()).replace("{z}", String(ZOOM)).replace("{x}", String(x)).replace("{y}", String(y));
  const resposta = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const { layers } = new VectorTile(new PbfReader(new Uint8Array(await resposta.arrayBuffer())));
  const ler = (camada: string) => {
    const l = layers[camada];
    return Array.from({ length: l?.length ?? 0 }, (_, i): Nomeado => {
      const f = l!.feature(i);
      return {
        nome: String(f.properties.name ?? ""),
        linhas: f.loadGeometry().map((linha) => linha.map((p) => pontoDe(x + p.x / f.extent, y + p.y / f.extent))),
      };
    }).filter((f) => f.nome);
  };
  return { ruas: ler("transportation_name"), lugares: ler("place") };
}

/** Do ponto até o trecho mais perto, em km. */
export function ateARua([lat, lon]: Ponto, linhas: Ponto[][]) {
  const escala = Math.cos((lat * Math.PI) / 180);
  let menor = Infinity;
  for (const linha of linhas) {
    for (let i = 0; i < linha.length; i++) {
      const [a, b] = [linha[Math.max(0, i - 1)]!, linha[i]!].map((p) => [(p[1] - lon) * escala, p[0] - lat] as const) as [readonly [number, number], readonly [number, number]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1)));
      menor = Math.min(menor, Math.hypot(a[0] + t * dx, a[1] + t * dy) * 111.2);
    }
  }
  return menor;
}

/** Os trechos que se encostam são a mesma rua. Longe um do outro, são duas ruas com o mesmo nome. */
function separar(linhas: Ponto[][]) {
  const grupos: Ponto[][][] = [];
  for (const linha of linhas) {
    const perto = grupos.filter((g) => linha.some((p) => ateARua(p, g) < 0.3));
    for (const g of perto) grupos.splice(grupos.indexOf(g), 1);
    grupos.push([linha, ...perto.flat()]);
  }
  return grupos;
}

/** O vértice que fica mais no meio da rua, para o mapa não abrir fora dela numa curva. */
function meio(linhas: Ponto[][]): Ponto {
  const todos = linhas.flat();
  const media: Ponto = [0, 1].map((i) => (Math.min(...todos.map((p) => p[i]!)) + Math.max(...todos.map((p) => p[i]!))) / 2) as Ponto;
  return todos.reduce((a, b) => (distancia(b, media) < distancia(a, media) ? b : a));
}

/** Acha a rua no mapa, perto do centro da cidade. Sem ela, o bairro. null: nenhum dos dois. */
export async function acharRua(centro: Ponto, rua: string, bairro: string): Promise<RuaAchada | null> {
  const [x, y] = [Math.floor(xDe(centro[1])), Math.floor(yDe(centro[0]))];
  const ruas: Nomeado[] = [];
  const lugares: Nomeado[] = [];
  // Primeiro uns 6 km para cada lado. Só se não achar, mais longe.
  for (const [de, ate] of [[0, 2], [3, 4]] as const) {
    const pedacos: Promise<Awaited<ReturnType<typeof lerPedaco>> | null>[] = [];
    for (let i = -ate; i <= ate; i++) {
      for (let j = -ate; j <= ate; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) >= de) pedacos.push(lerPedaco(x + i, y + j).catch(() => null));
      }
    }
    for (const p of await Promise.all(pedacos)) {
      ruas.push(...(p?.ruas ?? []));
      lugares.push(...(p?.lugares ?? []));
    }
    const notas = new Map([...new Set(ruas.map((r) => r.nome))].map((nome) => [nome, semelhanca(rua, nome)]));
    const melhor = Math.max(0, ...notas.values());
    const doBairro = lugares.filter((l) => semelhanca(bairro, l.nome) > 0.6)[0]?.linhas[0]?.[0];
    if (melhor > 0.4) {
      const perto = doBairro ?? centro;
      const nomes = [...notas].filter(([, nota]) => nota === melhor).map(([nome]) => nome);
      const [linhas] = separar(ruas.filter((r) => nomes.includes(r.nome)).flatMap((r) => r.linhas))
        .sort((a, b) => ateARua(perto, a) - ateARua(perto, b));
      return { ponto: meio(linhas!), nomes, linhas: linhas! };
    }
    if (doBairro) return { ponto: doBairro, nomes: [], linhas: [] };
  }
  return null;
}
