import { enderecoDo } from "./apps";
import { chaveDe, cidadeDaDemo, type Local } from "./cidadeDemo";
import type { Cardapio, Opcao } from "./tipos";

/**
 * Lojas de mentira, uma por tipo de negócio, para mostrar a quem ainda não tem loja.
 * Abrem em /demo/<tipo>. Não passam pelo banco: o pedido, as notas e os tempos são só exemplo, e a tela avisa isso.
 */
type Produto = Cardapio["produtos"][number];
interface Item {
  nome: string;
  sobre?: string;
  foto?: string;
  /** Um preço só, ou um por tamanho. */
  preco: number | [nome: string, centavos: number][];
  extras?: [nome: string, centavos: number][];
  /** Os itens que vêm no combo. Vários na mesma parte: a pessoa escolhe um. */
  combo?: { nome: string; opcoes: [item: string, tamanho?: string, mais?: number][] }[];
}
interface Modelo {
  /** O mesmo nome da categoria no cadastro da loja. */
  tipo: string;
  nome: string;
  sobre: string;
  cor: string;
  tempo: [de: number, ate: number];
  /** De 5 a 1 estrela. */
  notas: [number, number, number, number, number];
  minimo?: number;
  /** Seções que aceitam meio a meio. */
  meio?: string[];
  secoes: Record<string, Item[]>;
}

const LATA: Item = { nome: "Refrigerante lata", sobre: "350 ml, gelado.", foto: "refrigerante-lata", preco: 650 };
const DOIS_LITROS: Item = { nome: "Refrigerante 2 litros", sobre: "Bem gelado.", foto: "refri-2l", preco: 1400 };
const AGUA: Item = { nome: "Água mineral", sobre: "500 ml, com ou sem gás.", preco: 400 };

const TAMANHOS = (m: number, g: number, f: number): [string, number][] => [["Média, 6 fatias", m], ["Grande, 8 fatias", g], ["Família, 12 fatias", f]];
const BORDAS: [string, number][] = [["Borda de catupiry", 900], ["Borda de cheddar", 900], ["Borda de chocolate", 1100], ["Bacon", 700]];
const PARA_ACAI: [string, number][] = [["Leite em pó", 200], ["Leite condensado", 200], ["Granola", 200], ["Banana", 200], ["Morango", 400], ["Creme de avelã", 500]];
const PARA_PRATO: [string, number][] = [["Ovo frito", 300], ["Farofa", 300], ["Batata frita", 700], ["Porção extra de arroz", 500]];

export const DEMOS = {
  pizza: {
    tipo: "Pizza", nome: "Izi Pizza", sobre: "Massa de longa fermentação, assada na hora.", cor: "#1b5e34", tempo: [40, 55], notas: [96, 22, 5, 1, 1], meio: ["Pizzas", "Pizzas doces"],
    secoes: {
      Combos: [
        { nome: "Combo da família", sobre: "Uma pizza grande e um refrigerante de 2 litros.", foto: "pizza-calabresa", preco: 6490, combo: [
          { nome: "Pizza", opcoes: [["Calabresa", "Grande, 8 fatias"], ["Marguerita", "Grande, 8 fatias"], ["Frango com catupiry", "Grande, 8 fatias", 400], ["Portuguesa", "Grande, 8 fatias", 400]] },
          { nome: "Bebida", opcoes: [["Refrigerante 2 litros"]] }] },
      ],
      Pizzas: [
        { nome: "Calabresa", sobre: "Calabresa fatiada, cebola, muçarela e orégano.", foto: "pizza-calabresa", preco: TAMANHOS(4290, 5490, 6990), extras: BORDAS },
        { nome: "Marguerita", sobre: "Muçarela, tomate e manjericão fresco.", foto: "pizza-marguerita", preco: TAMANHOS(4290, 5490, 6990), extras: BORDAS },
        { nome: "Frango com catupiry", sobre: "Frango desfiado e temperado, com catupiry.", foto: "pizza-frango", preco: TAMANHOS(4690, 5990, 7490), extras: BORDAS },
        { nome: "Portuguesa", sobre: "Presunto, ovo, cebola, ervilha, azeitona e muçarela.", foto: "pizza-portuguesa", preco: TAMANHOS(4690, 5990, 7490), extras: BORDAS },
      ],
      "Pizzas doces": [
        { nome: "Chocolate com morango", sobre: "Chocolate ao leite e morangos frescos.", foto: "pizza-chocolate", preco: TAMANHOS(4490, 5790, 7290) },
      ],
      Bebidas: [DOIS_LITROS, LATA, AGUA],
    },
  },
  lanches: {
    tipo: "Lanches", nome: "Izi Burger", sobre: "Hambúrguer artesanal, feito na hora.", cor: "#c62828", tempo: [30, 45], notas: [141, 30, 8, 2, 1],
    secoes: {
      Combos: [
        { nome: "Combo clássico", sobre: "Lanche, batata e refrigerante.", foto: "izi-classico", preco: 4290, combo: [
          { nome: "Lanche", opcoes: [["Izi Clássico"], ["Izi Duplo", undefined, 800]] }, { nome: "Batata", opcoes: [["Batata frita", "Individual"]] }, { nome: "Bebida", opcoes: [["Refrigerante lata"], ["Água mineral"]] }] },
      ],
      Lanches: [
        { nome: "Izi Clássico", sobre: "Pão brioche, carne de 150 g, queijo, alface, tomate e molho da casa.", foto: "izi-classico", preco: 2490, extras: [["Bacon", 500], ["Queijo extra", 400], ["Ovo", 300], ["Carne extra", 900]] },
        { nome: "Izi Duplo", sobre: "Duas carnes de 150 g, muito cheddar e cebola caramelizada.", foto: "izi-duplo", preco: 3290, extras: [["Bacon", 500], ["Queijo extra", 400], ["Ovo", 300]] },
      ],
      Porções: [{ nome: "Batata frita", sobre: "Crocante e sequinha.", foto: "batata-frita", preco: [["Individual", 1290], ["Para dois", 1990], ["Família", 2990]], extras: [["Cheddar e bacon", 900]] }],
      Sobremesas: [{ nome: "Brownie de chocolate", sobre: "Casquinha crocante e meio molhadinho.", foto: "brownie", preco: 1690 }],
      Bebidas: [LATA, DOIS_LITROS, AGUA],
    },
  },
  brasileira: {
    tipo: "Brasileira", nome: "Izi Cozinha", sobre: "Comida caseira, do jeito da vó.", cor: "#b5450f", tempo: [30, 45], notas: [88, 19, 4, 1, 0], minimo: 2000,
    secoes: {
      "Pratos do dia": [
        { nome: "Feijoada completa", sobre: "Com arroz, couve, farofa e laranja. Quarta e sábado.", foto: "feijoada", preco: [["Para um", 3290], ["Para dois", 5790]] },
        { nome: "Estrogonofe de frango", sobre: "Com arroz e batata palha.", foto: "estrogonofe", preco: 2690, extras: PARA_PRATO },
      ],
      Pratos: [
        { nome: "Bife acebolado", sobre: "Com arroz, feijão e batata frita.", foto: "prato-bife", preco: 2890, extras: PARA_PRATO },
        { nome: "Frango grelhado", sobre: "Com arroz, feijão e salada.", foto: "prato-frango", preco: 2490, extras: PARA_PRATO },
        { nome: "Parmegiana de carne", sobre: "Com arroz e batata frita.", foto: "parmegiana", preco: [["Para um", 3490], ["Para dois", 6290]] },
      ],
      Bebidas: [LATA, DOIS_LITROS, AGUA],
    },
  },
  japonesa: {
    tipo: "Japonesa", nome: "Izi Sushi", sobre: "Peixe fresco e peças montadas na hora.", cor: "#a3182b", tempo: [45, 60], notas: [73, 15, 4, 1, 0], minimo: 3000,
    secoes: {
      Combinados: [{ nome: "Combinado de salmão", sobre: "Niguiri, uramaki, hossomaki e sashimi.", foto: "combinado", preco: [["20 peças", 6990], ["32 peças", 9990], ["48 peças", 13990]], extras: [["Hashi extra", 100], ["Molho tarê", 200], ["Gengibre extra", 300]] }],
      "Hot e temaki": [
        { nome: "Hot roll", sobre: "8 peças empanadas, com salmão, cream cheese e tarê.", foto: "hot-roll", preco: 2690 },
        { nome: "Temaki de salmão", sobre: "Salmão fresco, arroz e cebolinha.", foto: "temaki", preco: 2990, extras: [["Cream cheese", 300], ["Bem crocante", 300]] },
      ],
      Sashimi: [{ nome: "Sashimi de salmão", sobre: "Fatias grossas de salmão fresco.", foto: "sashimi", preco: [["5 fatias", 2490], ["10 fatias", 4490]] }],
      "Pratos quentes": [{ nome: "Yakisoba", sobre: "Carne, frango e legumes.", foto: "yakisoba", preco: [["Para um", 2990], ["Para dois", 4990]] }],
      Bebidas: [LATA, AGUA],
    },
  },
  acai: {
    tipo: "Açaí", nome: "Izi Açaí", sobre: "Açaí cremoso, montado do seu jeito.", cor: "#5b1a7a", tempo: [20, 35], notas: [120, 24, 6, 1, 1],
    secoes: {
      "Monte o seu": [{ nome: "Açaí no copo", sobre: "Escolha o tamanho e o que vai junto.", foto: "acai-copo", preco: [["300 ml", 1590], ["500 ml", 2190], ["700 ml", 2690]], extras: PARA_ACAI }],
      "Da casa": [
        { nome: "Tigela tropical", sobre: "Banana, morango e granola.", foto: "acai-tigela", preco: 2490, extras: PARA_ACAI },
        { nome: "Açaí com creme de avelã", sobre: "Biscoito de chocolate e avelãs.", foto: "acai-avela", preco: 2790 },
      ],
      Milkshakes: [{ nome: "Milkshake de morango", sobre: "Com chantilly e morango fresco.", foto: "milkshake", preco: [["400 ml", 1690], ["600 ml", 2090]] }],
      Bebidas: [AGUA],
    },
  },
  doces: {
    tipo: "Doces e bolos", nome: "Izi Doces", sobre: "Bolos e doces feitos todo dia.", cor: "#c2255c", tempo: [30, 45], notas: [64, 9, 2, 0, 0],
    secoes: {
      Fatias: [{ nome: "Bolo de brigadeiro", sobre: "Massa molhadinha e recheio de brigadeiro.", foto: "bolo-chocolate", preco: 1690 }],
      Bolos: [{ nome: "Bolo de cenoura", sobre: "Com cobertura de chocolate.", foto: "bolo-cenoura", preco: [["Pequeno", 3990], ["Grande", 6490]] }],
      "No pote": [{ nome: "Bolo de pote", sobre: "Leite em pó com morango.", foto: "bolo-pote", preco: 1490 }],
      "Para presentear": [{ nome: "Caixa com 9 brigadeiros", sobre: "Tradicional, coco e morango.", foto: "brigadeiros", preco: 3290, extras: [["Cartão com recado", 300], ["Laço de presente", 400]] }],
      Bebidas: [LATA, AGUA],
    },
  },
  padaria: {
    tipo: "Padaria", nome: "Izi Padaria", sobre: "Pão quentinho de manhã e à tarde.", cor: "#8a4f14", tempo: [20, 35], notas: [102, 17, 5, 1, 0],
    secoes: {
      Pães: [
        { nome: "Pão francês", sobre: "Saiu do forno agora.", foto: "pao-frances", preco: [["5 unidades", 550], ["10 unidades", 990]] },
        { nome: "Pão de queijo", sobre: "Queijo de verdade.", foto: "pao-queijo", preco: [["6 unidades", 1290], ["12 unidades", 2290]] },
      ],
      Salgados: [{ nome: "Coxinha de frango", sobre: "Massa leve e bastante recheio.", foto: "coxinha", preco: [["Uma", 800], ["Três", 2100]] }],
      "Café da manhã": [{ nome: "Misto quente com café", sobre: "No pão francês, com café com leite.", foto: "misto", preco: 1690, extras: [["Ovo", 300], ["Requeijão", 300]] }],
      Doces: [{ nome: "Bolo de cenoura", sobre: "Com cobertura de chocolate.", foto: "bolo-cenoura", preco: 3990 }],
    },
  },
  saudavel: {
    tipo: "Saudável", nome: "Izi Leve", sobre: "Comida fresca, leve e que mata a fome.", cor: "#41702c", tempo: [25, 40], notas: [57, 12, 2, 0, 0],
    secoes: {
      Saladas: [{ nome: "Salada com frango", sobre: "Folhas, tomate, milho, cenoura e croutons.", foto: "salada", preco: [["Média", 2690], ["Grande", 3290]], extras: [["Abacate", 500], ["Ovo cozido", 300], ["Frango extra", 700]] }],
      Bowls: [{ nome: "Poke de salmão", sobre: "Arroz, salmão, manga, pepino, abacate e edamame.", foto: "poke", preco: 3990, extras: [["Salmão extra", 1200], ["Molho da casa", 200]] }],
      Wraps: [{ nome: "Wrap de frango", sobre: "Massa integral, frango, folhas e creme leve.", foto: "wrap", preco: 2390 }],
      Sucos: [{ nome: "Suco verde", sobre: "Couve, abacaxi, limão e hortelã.", foto: "suco-verde", preco: [["300 ml", 1090], ["500 ml", 1490]] }, AGUA],
    },
  },
  bebidas: {
    tipo: "Bebidas", nome: "Izi Bebidas", sobre: "Tudo gelado, em casa rapidinho.", cor: "#123a73", tempo: [15, 30], notas: [83, 14, 3, 1, 1], minimo: 2000,
    secoes: {
      Cervejas: [{ nome: "Cerveja long neck", sobre: "Gelada. Só para maiores de 18 anos.", foto: "cerveja", preco: [["6 unidades", 4490], ["12 unidades", 8490]] }],
      Vinhos: [{ nome: "Vinho tinto", sobre: "Garrafa de 750 ml. Só para maiores de 18 anos.", foto: "vinho", preco: 4990 }],
      "Sem álcool": [DOIS_LITROS, LATA, AGUA],
      "Para o churrasco": [{ nome: "Gelo e carvão", sobre: "Gelo de 5 kg e carvão de 3 kg.", foto: "gelo-carvao", preco: 3490 }],
    },
  },
  mercado: {
    tipo: "Mercado", nome: "Izi Mercado", sobre: "As compras da semana sem sair de casa.", cor: "#e0a100", tempo: [35, 50], notas: [69, 18, 6, 2, 1], minimo: 3000,
    secoes: {
      "Hortifrúti": [{ nome: "Caixa da feira", sobre: "Frutas, verduras e legumes da semana.", foto: "hortifruti", preco: [["Pequena", 3990], ["Grande", 6490]] }],
      Mercearia: [{ nome: "Kit básico", sobre: "Arroz, feijão, açúcar, macarrão e óleo.", foto: "cesta", preco: 5990 }],
      "Ovos e leite": [{ nome: "Ovos e leite", sobre: "Uma caixa de ovos caipiras e 1 litro de leite.", foto: "ovos-leite", preco: 2290 }],
      Limpeza: [{ nome: "Kit limpeza", sobre: "Detergente, desinfetante, água sanitária, esponja, pano e papel.", foto: "limpeza", preco: 3990 }],
      Bebidas: [DOIS_LITROS, LATA, AGUA],
    },
  },
} satisfies Record<string, Modelo>;

export type TipoDemo = keyof typeof DEMOS;
export const TIPOS_DEMO = Object.keys(DEMOS) as TipoDemo[];
/** /demo é o marketplace com todas elas, /demo/pizza o cardápio e /demo/pizza/painel o painel. Abre na primeira das cidades. */
export const linkDaDemo = (pagina: "" | `/${TipoDemo}` | `/${TipoDemo}/painel`, cidades: Local[]) =>
  `${enderecoDo("cliente")}/demo${pagina}${cidades.length ? `?cidade=${cidades.map(chaveDe).join(",")}` : ""}`;

const caminho = (foto: string) => `/demonstracao/${foto}.webp`;
export const logoDaDemo = (tipo: TipoDemo) => caminho(`logo-${tipo}`);
const opcoes = (lista: [string, number][] = []): Opcao[] => lista.map(([nome, preco_centavos]) => ({ nome, preco_centavos }));
/** Aberta todo dia, menos domingo. */
const HORARIOS = [null, ...Array.from({ length: 6 }, () => ({ abre: "10:00", fecha: "23:00" }))];

export const ehBebida = (p: Pick<Produto, "categoria">) => /bebida|sem álcool/i.test(p.categoria);
/** Os que mais saem na demonstração: um de cada seção, depois outro de cada. */
export function maisPedidosDaDemo(produtos: Pick<Produto, "id" | "categoria">[]) {
  const vez = (p: (typeof produtos)[number]) => produtos.filter((x) => x.categoria === p.categoria).indexOf(p);
  return produtos.filter((p) => !ehBebida(p)).sort((a, b) => vez(a) - vez(b)).slice(0, 6).map((p) => p.id);
}

export function cardapioDaDemo(tipo: string): Cardapio | null {
  const modelo: Modelo | undefined = Object.hasOwn(DEMOS, tipo) ? DEMOS[tipo as TipoDemo] : undefined;
  if (!modelo) return null;
  const { notas } = modelo;
  const total = notas.reduce((a, b) => a + b, 0);
  const produtos = Object.entries(modelo.secoes).flatMap(([categoria, itens]) => itens.map((x): Produto => {
    const tamanhos = typeof x.preco === "number" ? [] : opcoes(x.preco);
    return {
      id: x.nome, nome: x.nome, descricao: x.sobre ?? null, categoria, foto: x.foto ? caminho(x.foto) : null,
      preco_centavos: typeof x.preco === "number" ? x.preco : Math.min(...tamanhos.map((t) => t.preco_centavos)),
      tamanhos, adicionais: opcoes(x.extras),
      combo: (x.combo ?? []).map((p) => ({
        nome: p.nome, opcoes: p.opcoes.map(([produto_id, tamanho = null, preco_centavos = 0]) => ({ produto_id, tamanho, preco_centavos })),
      })),
    };
  }));
  return {
    demonstracao: true, slug: `demo/${tipo}`, nome: modelo.nome, descricao: modelo.sobre, categoria: modelo.tipo, logo: logoDaDemo(tipo as TipoDemo), cor: modelo.cor,
    ...cidadeDaDemo(), taxa_centavos: 500, minimo_centavos: modelo.minimo ?? 0, cidades: [], horarios: HORARIOS,
    bairros: opcoes([["Centro", 500], ["Bela Vista", 600], ["São José", 700]]),
    aceita_pix: true, pix_automatico: true, aceita_credito: false, retirada: true, no_local: true, mesas: 10, endereco: "Rua de exemplo, 100, Centro", entrega_propria: false,
    tem_cupom: false, agenda: false, fidelidade: { pedidos: 10, porcento: 15 }, aberta: true, abre: null, meio_secoes: modelo.meio ?? [], meio_preco: "media",
    avaliacao: { media: Math.round((notas.reduce((soma, n, i) => soma + n * (5 - i), 0) / total) * 10) / 10, total }, notas,
    tempo: { de: modelo.tempo[0], ate: modelo.tempo[1] }, produtos,
    destaques: { nome: "Mais pedidos", produtos: maisPedidosDaDemo(produtos) },
    oferta: { titulo: "Que tal levar também?", auto: true, produtos: [] },
  };
}
