import { simples } from "./texto";

/** Fotos prontas, feitas com IA. Cada linha: arquivo e os nomes pelos quais o item costuma ser chamado. O primeiro é o que aparece.
 * As que mostram uma marca ficam em grupos próprios (DE_MARCA): a loja revende aquele produto, então a sugestão só vale quando é ele mesmo. */
const FOTOS: Record<string, string[]> = {
  Lanches: [
    "hamburguer: Hambúrguer, hambúrguer simples, burger tradicional, burguer",
    "x-burguer: X-Burguer, x queijo",
    "x-salada: X-Salada, hambúrguer com salada, burger salada",
    "x-bacon: X-Bacon, burger bacon, cheddar bacon",
    "x-egg: X-Egg, x ovo, egg burguer",
    "x-egg-bacon: X-Egg Bacon, x bacon egg, x bacon ovo",
    "x-egg-salada: X-Egg Salada, x salada egg",
    "x-salada-bacon: X-Salada Bacon, x bacon salada",
    "x-presunto: X-Presunto, x misto",
    "x-calabresa: X-Calabresa, x linguiça",
    "x-frango: X-Frango, x filé de frango, x galinha",
    "x-frango-crocante: X-Frango crocante, burger de frango empanado, chicken burger, chicken",
    "x-lombo: X-Lombo, x lombinho",
    "x-tudo: X-Tudo, x completo, x especial, x da casa, lanche da casa",
    "smash-duplo: Smash duplo, smash burger, smash",
    "burger-costela: Burger de costela, x costela",
    "hamburguer-vegetariano: Hambúrguer vegetariano, burger vegano, veggie",
    "/izi-classico: Hambúrguer artesanal, burger artesanal, burger gourmet",
    "/izi-duplo: Burger duplo com cheddar, duplo cheddar, x duplo, cheddar com cebola",
    "combo-lanche: Combo com batata e bebida, combo lanche, combo hambúrguer, combo",
    "/misto: Misto-quente, misto, queijo quente, pão na chapa",
    "misto-ovo: Misto com ovo, misto egg, americano, bauru",
    "sanduiche-natural: Sanduíche natural, natural de frango",
    "/wrap: Wrap de frango, wrap, crepe de frango",
  ],
  "Cachorro-quente": [
    "cachorro-quente: Cachorro-quente, hot dog, dog simples, cachorrão, cachorro-quente salsicha",
    "cachorro-quente-completo: Cachorro-quente completo, hot dog completo, dog especial, dogão, cachorro-quente salsicha especial, cachorro-quente salsicha completo",
    "cachorro-quente-bacon: Cachorro-quente com bacon, hot dog bacon, cachorrão bacon, cachorro-quente salsicha bacon",
    "cachorro-quente-prensado: Cachorro-quente prensado, hot dog prensado, dog prensado",
    "cachorrao-calabresa: Cachorrão de calabresa, cachorro-quente calabresa, cachorrão linguiça",
    "cachorrao-frango: Cachorrão de frango, cachorro-quente frango",
    "cachorrao-lombo: Cachorrão de lombo, cachorro-quente lombo, cachorrão pernil",
    "x-tudo-pao-cachorrao: X-Tudo no pão de cachorrão, cachorrão tudo, cachorrão especial, cachorrão hambúrguer",
  ],
  Pizzas: [
    "pizza-mussarela: Pizza de muçarela, mussarela, queijo",
    "/pizza-calabresa: Pizza de calabresa, calabresa com cebola",
    "/pizza-marguerita: Pizza marguerita, margherita, napolitana",
    "/pizza-portuguesa: Pizza portuguesa, à moda da casa",
    "/pizza-frango: Pizza de frango com catupiry, frango com requeijão",
    "pizza-quatro-queijos: Pizza quatro queijos, 4 queijos, cinco queijos",
    "pizza-pepperoni: Pizza de pepperoni, peperoni",
    "pizza-bacon-milho: Pizza de bacon com milho, milho com bacon, bacon",
    "pizza-atum: Pizza de atum, atum com cebola",
    "pizza-brocolis: Pizza de brócolis, brócolis com bacon",
    "pizza-lombo-catupiry: Pizza de lombo com catupiry, lombo canadense",
    "pizza-carne-seca: Pizza de carne-seca, carne de sol",
    "pizza-vegetariana: Pizza vegetariana, legumes, rúcula com tomate seco",
    "pizza-camarao: Pizza de camarão",
    "/pizza-chocolate: Pizza de chocolate com morango",
    "pizza-morango-chocolate: Pizza de morango com chocolate branco, chocolate com granulado, brigadeiro",
    "pizza-banana-canela: Pizza de banana com canela, banana",
    "pizza-romeu-julieta: Pizza romeu e julieta, goiabada com queijo",
    "esfiha-carne: Esfiha de carne, esfirra de carne",
    "esfiha-queijo: Esfiha de queijo, esfirra de queijo",
    "calzone: Calzone, calzone de presunto e queijo",
  ],
  Porções: [
    "/batata-frita: Batata frita, porção de batata, fritas, batata rústica",
    "batata-cheddar: Batata com cheddar e bacon, fritas com cheddar, batata especial",
    "batata-calabresa: Batata com calabresa, fritas com calabresa",
    "mandioca-frita: Mandioca frita, aipim frito, macaxeira",
    "aneis-cebola: Anéis de cebola, onion rings, cebola empanada",
    "calabresa-acebolada: Calabresa acebolada, porção de calabresa, linguiça acebolada, calabresa",
    "carne-acebolada: Carne acebolada, contrafilé acebolado, filé com cebola, porção de carne",
    "frango-passarinho: Frango a passarinho, porção de frango",
    "nuggets: Nuggets, isca de frango empanada, frango empanado",
    "balde-frango: Balde de frango frito, frango crocante, coxinha da asa",
    "isca-peixe: Isca de peixe, porção de tilápia, peixe frito",
    "torresmo: Torresmo, torresmo de rolo, pururuca",
    "costelinha: Costelinha com fritas, costelinha barbecue, costela de porco",
    "bolinho-bacalhau: Bolinho de bacalhau",
    "tabua-frios: Tábua de frios, porção de frios, queijo e salame",
    "espetinho-carne: Espetinho de carne, espeto de carne, churrasquinho",
    "espetinho-frango: Espetinho de frango, medalhão, frango com bacon",
    "pao-alho: Pão de alho",
    "caldo-verde: Caldo verde, caldo de mandioca, caldo, sopa",
  ],
  Salgados: [
    "/coxinha: Coxinha de frango, coxinha",
    "salgados-festa: Salgados de festa, cento de salgados, salgadinhos, mini salgados",
    "pastel-carne: Pastel de carne, pastel",
    "pastel-queijo: Pastel de queijo, pastel de pizza",
    "mini-pasteis: Mini pastéis, pastelzinho, porção de pastel",
    "kibe: Kibe, quibe",
    "empada-frango: Empada de frango, empadinha",
    "bolinha-queijo: Bolinha de queijo, bolinho de queijo",
    "enroladinho-salsicha: Enroladinho de salsicha, enroladinho, salsichinha",
    "/pao-queijo: Pão de queijo",
  ],
  "Pratos e marmitas": [
    "/prato-bife: Bife acebolado com fritas, prato feito, pf de carne, contrafilé, marmita, marmitex",
    "/prato-frango: Frango grelhado, pf de frango, filé de frango, marmita fitness",
    "frango-milanesa: Frango à milanesa, bife à milanesa",
    "/parmegiana: Parmegiana, filé à parmegiana, frango à parmegiana",
    "/estrogonofe: Estrogonofe de frango, strogonoff",
    "/feijoada: Feijoada",
    "feijao-tropeiro: Feijão tropeiro, tropeiro",
    "mexido-mineiro: Mexido mineiro, mexido, mexidão",
    "picanha: Picanha, picanha na chapa",
    "churrasco-misto: Churrasco misto, churrasco",
    "peixe-grelhado: Peixe grelhado, filé de tilápia",
    "omelete: Omelete",
    "panqueca: Panqueca de carne, panqueca de frango",
    "batata-recheada: Batata recheada, batata rosti",
    "lasanha: Lasanha",
    "macarrao-bolonhesa: Macarrão à bolonhesa, espaguete, talharim",
    "macarrao-chapa: Macarrão na chapa",
  ],
  "Japonesa e chinesa": [
    "/combinado: Combinado, barca de sushi, sushi",
    "uramaki: Uramaki, uramaki filadélfia",
    "niguiri: Niguiri de salmão",
    "/sashimi: Sashimi de salmão",
    "/hot-roll: Hot roll, hot filadélfia",
    "/temaki: Temaki de salmão",
    "/yakisoba: Yakisoba",
    "frango-xadrez: Frango xadrez",
    "rolinho-primavera: Rolinho primavera, harumaki",
  ],
  "Saladas e leves": [
    "/salada: Salada com frango, salada",
    "salada-caesar: Salada caesar",
    "salada-frutas: Salada de frutas",
    "/poke: Poke de salmão, bowl",
  ],
  "Açaí e sorvetes": [
    "/acai-copo: Açaí no copo, açaí",
    "/acai-tigela: Açaí na tigela, açaí com banana, açaí tradicional",
    "acai-morango: Açaí com morango e leite em pó, açaí com leite ninho",
    "/acai-avela: Açaí com creme de avelã, açaí com chocolate",
    "barca-acai: Barca de açaí",
    "sorvete-tres-bolas: Sorvete, sorvete três bolas, sundae, banana split",
    "picoles: Picolé, picolé de fruta",
    "/milkshake: Milkshake de morango",
    "milkshake-chocolate: Milkshake de chocolate, milkshake ovomaltine, milkshake",
  ],
  Doces: [
    "/bolo-chocolate: Bolo de chocolate, bolo de brigadeiro, fatia de bolo",
    "/bolo-cenoura: Bolo de cenoura",
    "bolo-fuba: Bolo de fubá, bolo de milho, bolo caseiro",
    "bolo-aniversario: Bolo de aniversário, bolo confeitado, bolo decorado",
    "/bolo-pote: Bolo de pote, bolo no pote",
    "/brigadeiros: Brigadeiros, docinhos, beijinho, caixa de doces",
    "/brownie: Brownie",
    "cookies: Cookies, cookie de chocolate",
    "donuts: Donuts, rosquinha",
    "churros: Churros, churros de doce de leite",
    "petit-gateau: Petit gâteau",
    "pudim: Pudim de leite, pudim",
    "mousse-maracuja: Mousse de maracujá",
    "torta-limao: Torta de limão",
    "cheesecake: Cheesecake, torta de frutas vermelhas",
    "sonho: Sonho, sonho de creme",
  ],
  Refrigerantes: [
    "coca-lata: Coca-Cola lata, coca",
    "coca-zero-lata: Coca-Cola Zero lata, coca zero",
    "coca-mini: Coca-Cola 200 ml, coca mini, coca caçulinha",
    "coca-ks: Coca-Cola KS 290 ml, coca de vidro",
    "coca-600: Coca-Cola 600 ml",
    "coca-zero-600: Coca-Cola Zero 600 ml",
    "coca-1l: Coca-Cola 1 litro",
    "coca-15l: Coca-Cola 1,5 litro",
    "coca-2l: Coca-Cola 2 litros",
    "coca-zero-2l: Coca-Cola Zero 2 litros",
    "guarana-lata: Guaraná Antarctica lata, guaraná",
    "guarana-zero-lata: Guaraná Antarctica Zero lata, guaraná zero",
    "guarana-600: Guaraná Antarctica 600 ml",
    "guarana-1l: Guaraná Antarctica 1 litro",
    "guarana-2l: Guaraná Antarctica 2 litros",
    "pepsi-lata: Pepsi lata",
    "pepsi-black-lata: Pepsi Black lata, pepsi zero",
    "pepsi-2l: Pepsi 2 litros",
    "fanta-laranja-lata: Fanta Laranja lata, fanta",
    "fanta-laranja-600: Fanta Laranja 600 ml, fanta",
    "fanta-laranja-2l: Fanta Laranja 2 litros, fanta",
    "fanta-uva-lata: Fanta Uva lata",
    "fanta-uva-2l: Fanta Uva 2 litros",
    "sprite-lata: Sprite lata",
    "sprite-600: Sprite 600 ml",
    "sprite-2l: Sprite 2 litros",
    "sukita-lata: Sukita lata, sukita laranja, suquita",
    "sukita-2l: Sukita 2 litros, sukita laranja, suquita",
    "kuat-lata: Guaraná Kuat lata, kuat",
    "soda-lata: Soda Limonada Antarctica lata, soda",
    "schweppes-lata: Schweppes Citrus lata, schweppes",
    "tonica-lata: Água Tônica Antarctica lata, tônica",
  ],
  "Sucos, chás e energéticos": [
    "h2oh: H2OH! Limão 500 ml, h2o limão, h2oh",
    "del-valle-uva: Del Valle Uva lata, suco de uva del valle",
    "del-valle-pessego: Del Valle Pêssego lata, suco de pêssego del valle",
    "guaravita: Guaravita, guaravita copo",
    "matte-leao: Matte Leão copo, mate leão, chá mate leão natural",
    "gatorade: Gatorade Laranja 500 ml, gatorade",
    "red-bull: Red Bull lata, energético red bull, redbull",
    "monster: Monster Energy lata, energético monster, monster",
  ],
  Cervejas: [
    "brahma: Brahma lata, cerveja brahma",
    "brahma-600: Brahma 600 ml, cerveja brahma",
    "skol: Skol lata, cerveja skol",
    "skol-600: Skol 600 ml, cerveja skol",
    "antarctica: Antarctica lata, cerveja antarctica",
    "original-600: Original 600 ml, cerveja original",
    "itaipava: Itaipava lata, cerveja itaipava",
    "amstel: Amstel lata, cerveja amstel",
    "heineken: Heineken long neck, cerveja heineken",
    "budweiser: Budweiser long neck, cerveja budweiser, bud",
    "spaten: Spaten long neck, cerveja spaten",
    "stella: Stella Artois long neck, cerveja stella artois, stella",
    "corona: Corona long neck, cerveja corona extra, coronita",
  ],
  Bebidas: [
    "/refrigerante-lata: Refrigerante lata, refri lata, refrigerante, refrigerante lata coca guaraná fanta sprite pepsi soda sukita kuat",
    "/refri-2l: Refrigerante 2 litros, refri 2l, refrigerante 1,5 litro, refrigerante 1 litro, refrigerante 600ml, refrigerante 2 litros coca guaraná fanta sprite pepsi soda sukita kuat",
    "agua: Água mineral, água com gás, água",
    "suco-laranja: Suco de laranja, suco natural, suco",
    "suco-maracuja: Suco de maracujá",
    "suco-morango: Suco de morango, suco de frutas vermelhas",
    "/suco-verde: Suco verde, suco de couve, suco detox, suco de abacaxi com hortelã",
    "limonada: Limonada, suco de limão, soda italiana",
    "energetico: Energético",
    "/cerveja: Cerveja long neck, balde de cerveja, cerveja, cerveja lata, cerveja 600ml, cerveja long neck brahma skol heineken budweiser antarctica original itaipava amstel spaten stella corona",
    "chope: Chope, chopp",
    "caipirinha: Caipirinha, caipivodka",
    "/vinho: Vinho tinto, vinho",
    "cafe: Café, cafezinho, café expresso",
    "cappuccino: Cappuccino, café com leite",
  ],
  "Doces e salgadinhos": [
    "kitkat: KitKat, chocolate kit kat",
    "bis: Bis, chocolate bis lacta, caixa de bis",
    "trident: Trident, chiclete trident menta",
    "halls: Halls, bala halls extra forte preta",
    "doritos: Doritos, salgadinho doritos queijo nacho",
    "ruffles: Ruffles, batata ruffles original",
  ],
  "Padaria e mercado": [
    "/pao-frances: Pão francês, pão de sal",
    "croissant: Croissant, croissant de presunto e queijo",
    "/ovos-leite: Ovos e leite, ovos, leite",
    "/hortifruti: Frutas e verduras, cesta de frutas, legumes",
    "/cesta: Cesta básica, arroz e feijão, mercearia",
    "/limpeza: Produtos de limpeza, kit limpeza",
    "/gelo-carvao: Gelo e carvão, gelo, carvão",
  ],
};

const DE_MARCA = new Set(["Refrigerantes", "Sucos, chás e energéticos", "Cervejas", "Doces e salgadinhos"]);

export interface FotoPronta { caminho: string; mini: string; nome: string; secao: string; busca: string }
interface ComNomes extends FotoPronta { nomes: Set<string>[]; daSecao: Set<string>; tamanhos: Set<string>; marca: boolean }

const VAZIAS = new Set("de da do das dos com e o a os as no na ao em um uma para ml g kg cm un unidade unidades grande pequena pequeno media medio".split(" "));
/** As que não dizem o que é a comida, só de qual família: "Calabresa" dentro da seção Pizzas é pizza. */
const FAMILIA: Record<string, string> = { hamburguer: "x", hamburger: "x", burguer: "x", burger: "x", xis: "x", cheese: "x", mussarela: "mucarela", muzarela: "mucarela", pastei: "pastel", esfirra: "esfiha", chopp: "chope", frita: "frito", porcao: "", cola: "" };
/** Sozinhas, não dizem qual é o item: em "Opção 1", quem diz é a seção. */
const VAGAS = /^(\d+|opcao|numero|tradicional|simples|especial|completo|casa|inteiro|meio)$/;
/** Lata, long neck ou os ml da garrafa. Fica fora das palavras: diz qual foto da mesma bebida serve, não qual bebida é. */
const TAMANHOS: [RegExp, string][] = [
  [/\blat(a|as|inha|inhas|ao|oes)\b|\b(269|310|350|473) ?ml\b/g, "lata"],
  [/\blong ?-?necks?\b|\bln\b|\b(275|330|355) ?ml\b/g, "long neck"],
  [/\b1[.,]5 ?(l|lt|lts|litros?)\b/g, "1500"],
  [/\b([12]) ?(l|lt|lts|litros?)\b/g, "$1000"],
  [/\b(mini|caculinha)\b/g, "200"],
  [/\bks\b|\bvidro\b/g, "290"],
  [/\b(\d{3,4}) ?ml\b|\b(600)\b/g, "$1$2"],
];
const tamanhosDe = (texto: string) => new Set(TAMANHOS.flatMap(([re, nome]) =>
  [...simples(texto).matchAll(re)].map((m) => nome.replace(/\$([12])/g, (_, n: string) => m[+n] ?? ""))));
const semTamanho = (texto: string) => TAMANHOS.reduce((t, [re]) => t.replace(re, " "), simples(texto));

const palavras = (texto: string) => new Set(
  semTamanho(texto)
    .replace(/\bzero acucar(es)?\b|\bsem acucar(es)?\b|\b0[.,]0\b/g, " zero ")
    // Nessas, Antarctica é só o fabricante; sozinha, é a cerveja.
    .replace(/\b(guarana|soda|limonada|tonica|original|zero) antarctica\b/g, "$1")
    .replace(/\bcachorro[\s-]*quentes?\b|\bcachorr(ao|oes)\b|\bdog(ao)?\b|\bhot[\s-]*dogs?\b/g, " hotdog ")
    .replace(/\b(x|xis|cheese)[\s-]*burg(u?er|ao)\b/g, " x queijo ")
    .replace(/\bmilk[\s-]+shake/g, "milkshake")
    .replace(/\bx(?=[a-z]{3})/g, "x ")
    .split(/[^a-z0-9]+/)
    .map((p) => (p.length > 3 ? p.replace(/([^s])s$/, "$1") : p))
    .map((p) => FAMILIA[p] ?? p)
    .filter((p) => p && !VAZIAS.has(p) && !/^\d{2,}(ml|g|kg|cm)?$/.test(p)),
);

const TODAS: ComNomes[] = Object.entries(FOTOS).flatMap(([secao, linhas]) => linhas.map((linha) => {
  const [arquivo, lista] = linha.split(": ") as [string, string];
  const [nome] = lista.split(", ") as [string];
  // Com a barra na frente, a foto já existia nas lojas de demonstração.
  const limpo = arquivo.replace("/", "");
  return {
    caminho: arquivo === limpo ? `/galeria/${limpo}.webp` : `/demonstracao/${limpo}.webp`,
    mini: `/galeria/mini/${limpo}.webp`, nome: nome.replace(/ (ml|litros?)$/, "\u00a0$1"), secao, busca: `${lista} ${secao}`, nomes: lista.split(", ").map(palavras), daSecao: palavras(secao),
    tamanhos: tamanhosDe(lista), marca: DE_MARCA.has(secao),
  };
}));
export const GALERIA: FotoPronta[] = TODAS;

/** As do próprio site: ninguém enviou, ninguém apaga. */
export const ehPronta = (foto: string | null | undefined) => /^\/(galeria|demonstracao)\//.test(foto ?? "");
export const miniDaPronta = (caminho: string) => GALERIA.find((f) => f.caminho === caminho)?.mini ?? caminho;

/** Seções onde se vende o que já vem pronto da fábrica. */
const DE_PRATELEIRA = palavras("bebida refrigerante refri cerveja suco cha energetico agua gelada geladeira alcoolica drink bomboniere doce chocolate bala chiclete salgadinho snack conveniencia mercearia diverso outro");
/** Dizem como a bebida vem, não qual ela é. */
const NAO_MUDA = /^(\d+|original|tradicional|normal|gelad[ao]|bem|garrafa|garrafinha|pet|copo|retornavel|descartavel|refrigerante|refri|cerveja|suco|sabor|pilsen|lager)$/;

const comuns = (a: Set<string>, b: Set<string>) => [...a].filter((p) => b.has(p)).length;
/** Quanto combina, de 0 a 1. A seção desempata e completa o nome: "Calabresa" em Pizzas não é a porção. */
function combina(foto: ComNomes, item: Set<string>, secao: Set<string>, tamanhos: Set<string>, certeza: boolean) {
  const outroTamanho = tamanhos.size > 0 && foto.tamanhos.size > 0 && comuns(tamanhos, foto.tamanhos) === 0;
  if (certeza && outroTamanho) return 0;
  const daSecao = comuns(foto.daSecao, secao) > 0 || foto.nomes.some((n) => comuns(n, secao) > 0) || (foto.marca && comuns(secao, DE_PRATELEIRA) > 0);
  // Sobra o que nenhum dos nomes da foto conhece: em "Refrigerante Coca-Cola 2L" não sobra nada.
  const sobra = [...item].filter((p) => !VAGAS.test(p) && !(foto.marca && NAO_MUDA.test(p)) && !foto.nomes.some((n) => n.has(p))).length;
  // Foto de marca só entra sozinha quando é o próprio produto: "Fanta maracujá" não é a de laranja, e "Bis" em Milk-shakes não é a caixa.
  if (certeza && foto.marca && ((secao.size > 0 && !daSecao) || sobra > 0)) return 0;
  return Math.max(...foto.nomes.map((nome) => {
    const falta = [...nome].filter((p) => !item.has(p) && !secao.has(p)).length;
    const iguais = comuns(nome, item);
    // Uma palavra só em comum e outra sobrando é palpite: "Suco de goiaba" não é suco de laranja. "Burguer do Zé" ainda é um hambúrguer.
    if (!iguais || (certeza && foto.marca && falta > 0) || (certeza && sobra >= iguais && !(sobra === 1 && nome.has("x")))) return 0;
    // Sobrar palavra no item pesa menos do que faltar: "X-Bacon da casa" ainda é X-Bacon.
    return iguais / (iguais + falta + 0.5 * sobra) - (daSecao ? 0 : 0.15) - (outroTamanho ? 0.2 : 0) + (foto.marca ? 0.05 : 0) + 0.03 * comuns(nome, secao);
  }));
}

/** As que mais parecem com o item. certeza: só as que dá para colocar sem a pessoa escolher. */
export function sugerirFotos(nome: string, secao = "", certeza = false): FotoPronta[] {
  const da = palavras(secao);
  const doNome = palavras(nome);
  const item = [...doNome].every((p) => VAGAS.test(p)) ? da : doNome;
  if (!item.size) return [];
  const tamanhos = tamanhosDe(nome);
  return TODAS.map((f) => ({ f, nota: combina(f, item, da, tamanhos, certeza) })).filter((x) => x.nota >= (certeza ? 0.6 : 0.3))
    .sort((a, b) => b.nota - a.nota).slice(0, 8).map((x) => x.f);
}
