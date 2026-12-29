// Quem pede não precisa de conta: sacola, endereços e pedidos ficam neste aparelho. Com conta, também vão para ela.
import { PAINEL_DEMO } from "./apps";
import type { Ponto } from "./cidades";
import type { OrigemGuardada } from "./origem";
import { mesmoNome } from "./texto";

export interface ItemSacola {
  produto_id: string;
  quantidade: number;
  observacao: string;
  tamanho: string | null;
  adicionais: string[];
  /** No combo, o nome do que a pessoa escolheu em cada parte. */
  escolhas?: string[];
  /** Meio a meio: o produto da outra metade. */
  metade?: string;
}

export interface Endereco {
  id: string;
  /** "Casa", "Trabalho". Vazio no que veio de antes de existir apelido. */
  apelido: string;
  endereco: string;
  bairro: string;
  /** Chave da cidade. Falta em quem pediu antes de as lojas atenderem mais de uma. */
  cidade?: string;
  complemento: string;
  /** Onde fica, como a pessoa marcou no mapa. Serve para quem entrega e para avisar de um pedido para longe. */
  ponto?: Ponto;
  /** Marcou já sabendo que o local vai com o pedido, para quem entrega. Quem marcou antes disso não sabia. */
  leva?: boolean;
  /** Já está na conta, do jeito que está aqui. */
  naConta?: boolean;
}

/** Quem pede. O primeiro endereço é o último usado. */
export interface Cliente {
  nome?: string;
  telefone?: string;
  enderecos: Endereco[];
}

/** Como fica guardado, aqui e na conta: o último usado também vai solto, para quem ainda está com o app antigo. */
export interface ClienteGuardado {
  nome: string;
  telefone: string;
  endereco: string;
  bairro: string;
  cidade?: string | null;
  complemento: string;
  enderecos?: Endereco[];
}

export interface PedidoFeito {
  token: string;
  loja: string;
  slug: string;
  quando: string;
  itens: ItemSacola[];
}

/** O painel de demonstração não mexe no que é da pessoa. */
const LUGAR = PAINEL_DEMO ? "painel-demo:" : "";

function ler<T>(chave: string, padrao: T): T {
  try {
    return (JSON.parse(localStorage.getItem(LUGAR + chave) ?? "null") as T | null) ?? padrao;
  } catch {
    return padrao;
  }
}

function gravar(chave: string, valor: unknown) {
  try {
    localStorage.setItem(LUGAR + chave, JSON.stringify(valor));
  } catch {
    // Navegação privada pode bloquear. O pedido funciona, só não fica lembrado.
  }
}

/** Em navegação privada, vale enquanto a página estiver aberta. */
const origens = new Map<string, OrigemGuardada>();
export const lerOrigem = (slug: string) => origens.get(slug) ?? ler<OrigemGuardada | null>(`origem:${slug}`, null);
export function gravarOrigem(slug: string, origem: OrigemGuardada) {
  origens.set(slug, origem);
  gravar(`origem:${slug}`, origem);
}

export const lerSacola = (slug: string) => ler<ItemSacola[]>(`sacola:${slug}`, []);
export const gravarSacola = (slug: string, itens: ItemSacola[]) => gravar(`sacola:${slug}`, itens);

/** O que a barra mostra fora da loja, sem buscar o cardápio de novo. */
export interface SacolaAberta {
  slug: string;
  nome: string;
  logo: string | null;
  quantidade: number;
  subtotal: number;
  quando: number;
}
const SEMANA = 7 * 24 * 60 * 60 * 1000;
/** As de demonstração não se misturam com as de verdade. */
const demonstra = (slug: string) => slug.startsWith("demo/");
/** Uma só de cada tipo: a mexida por último. Depois de uma semana parada, some da barra. */
const lerSacolas = () => {
  const vivas = ler<SacolaAberta[]>("sacolas", []).filter((s) => Date.now() - s.quando < SEMANA && lerSacola(s.slug).length);
  return vivas.filter((s, i) => vivas.findIndex((x) => demonstra(x.slug) === demonstra(s.slug)) === i);
};
export const lerSacolaAberta = (demo: boolean) => lerSacolas().find((s) => demonstra(s.slug) === demo) ?? null;
export const lembrarSacola = (sacola: Omit<SacolaAberta, "quando">) => gravar("sacolas", [
  ...(sacola.quantidade ? [{ ...sacola, quando: Date.now() }] : []), ...lerSacolas().filter((s) => s.slug !== sacola.slug),
]);

/** A sacola é de uma loja por vez. Aqui, a de outra loja que precisa sair para entrar algo desta. */
export function outraSacola(slug: string) {
  const aberta = lerSacolaAberta(demonstra(slug));
  return aberta && aberta.slug !== slug ? aberta : null;
}
/** Fica só a desta loja. A do balcão é da loja, e não de quem pede. */
export function esvaziarOutras(slug: string) {
  try {
    const inicio = `${LUGAR}sacola:`;
    for (const chave of Object.keys(localStorage)) {
      const dela = chave.slice(inicio.length);
      if (chave.startsWith(inicio) && !dela.startsWith("balcao:") && dela !== slug && demonstra(dela) === demonstra(slug)) localStorage.removeItem(chave);
    }
  } catch { /* sem acesso, também não há o que esvaziar */ }
}
/** Avisa quando a sacola desta loja muda em outra aba. */
export function ouvirSacola(slug: string, aoMudar: () => void) {
  const ouvir = (e: StorageEvent) => { if (e.key === `${LUGAR}sacola:${slug}`) aoMudar(); };
  window.addEventListener("storage", ouvir);
  return () => window.removeEventListener("storage", ouvir);
}
// De quando cada loja tinha a sua: fica a última mexida.
for (const { slug } of lerSacolas()) esvaziarOutras(slug);

export const mesmaRua = (a: Pick<Endereco, "endereco" | "cidade">, b: Pick<Endereco, "endereco" | "cidade">) =>
  mesmoNome(a.endereco, b.endereco) && (!a.cidade || !b.cidade || a.cidade === b.cidade);
export const mesmoLugar = (a: Endereco, b: Endereco) => mesmaRua(a, b) && mesmoNome(a.complemento, b.complemento);

/** Põe o endereço solto na lista, quando ele mudou num app antigo ou é de antes da lista. */
export function montarCliente(g: Partial<ClienteGuardado>): Cliente {
  const { nome, telefone, enderecos = [] } = g;
  if (!g.endereco) return { nome, telefone, enderecos };
  const solto: Endereco = {
    id: "", apelido: "", endereco: g.endereco, bairro: g.bairro ?? "", cidade: g.cidade ?? undefined, complemento: g.complemento ?? "",
  };
  const igual = enderecos.find((e) => mesmoLugar(e, solto)) ?? enderecos.find((e) => mesmaRua(e, solto));
  const primeiro = igual ? { ...igual, complemento: solto.complemento } : { ...solto, id: crypto.randomUUID() };
  return { nome, telefone, enderecos: [primeiro, ...enderecos.filter((e) => e !== igual)] };
}
export const soltar = ({ nome, telefone, enderecos }: Cliente) => {
  const { endereco = "", bairro = "", cidade, complemento = "" } = enderecos[0] ?? {};
  return { nome, telefone, endereco, bairro, cidade, complemento, enderecos };
};

export const gravarCliente = (cliente: Cliente) => gravar("cliente", soltar(cliente));
export function lerCliente(): Cliente {
  const guardado = ler<Partial<ClienteGuardado>>("cliente", {});
  const cliente = montarCliente(guardado);
  if (cliente.enderecos.length !== (guardado.enderecos?.length ?? 0)) gravarCliente(cliente); // o endereço novo não muda mais de id
  return cliente;
}
/** Guarda neste aparelho e deixa como o último usado. */
export function lembrarEndereco(novo: Endereco, contato: Pick<Cliente, "nome" | "telefone">) {
  const { enderecos } = lerCliente();
  gravarCliente({ ...contato, enderecos: [{ ...novo, naConta: false }, ...enderecos.filter((e) => e.id !== novo.id)] });
}

/** Os endereços em que a pessoa preferiu não marcar o mapa. Vale para aquela rua: se ela mudar, pergunta de novo. */
const semPino = (e: Endereco) => `${e.id} ${e.endereco}`;
/** Falta marcar no mapa, ou marcou antes de o local ir com o pedido. */
export const faltaPino = (e: Endereco) => !(e.ponto && e.leva) && !ler<string[]>("sem-pino", []).includes(semPino(e));
export const dispensarPino = (e: Endereco) => gravar("sem-pino", [semPino(e), ...ler<string[]>("sem-pino", [])].slice(0, 30));

/** A pessoa leu o QR Code da loja: por umas horas, ela está lá. mesa null: o código não dizia qual. */
export interface NoLocal { mesa: number | null }
const FICA = 3 * 60 * 60 * 1000;
export const lerNoLocal = (slug: string): NoLocal | null => {
  const g = ler<(NoLocal & { quando: number }) | null>(`no-local:${slug}`, null);
  return g && Date.now() - g.quando < FICA ? { mesa: g.mesa } : null;
};
export const gravarNoLocal = (slug: string, mesa: number | null) => gravar(`no-local:${slug}`, { mesa, quando: Date.now() });

/** Prêmio do cartão fidelidade, que entra sozinho na próxima sacola desta loja. */
export const lerPremio = (slug: string) => ler(`premio:${slug}`, "");
export const gravarPremio = (slug: string, codigo: string) => gravar(`premio:${slug}`, codigo);

/** Impressão automática: só no computador ligado à impressora. */
export const lerImpressao = () => ler("imprimir", false);
export const gravarImpressao = (ligada: boolean) => gravar("imprimir", ligada);
export const lerImpressos = () => ler<string[]>("impressos", []);
export const gravarImpressos = (ids: string[]) => gravar("impressos", ids.slice(-300));

export const lerPedidos = () => ler<PedidoFeito[]>("pedidos", []);
export const lembrarPedido = (pedido: PedidoFeito) =>
  gravar("pedidos", [pedido, ...lerPedidos().filter((p) => p.token !== pedido.token)].slice(0, 10));

/** Os pedidos da conta, para este aparelho também saber deles. */
export const gravarPedidos = (pedidos: PedidoFeito[]) => gravar("pedidos", pedidos.slice(0, 10));

export const esquecerPedidos = (tokens: string[]) => gravar("pedidos", lerPedidos().filter((p) => !tokens.includes(p.token)));
export const esquecerCliente = () => gravar("cliente", {});

export const lerConvite = () => ler("convite", "");
export const gravarConvite = (token: string) => gravar("convite", token);

/** Última unidade aberta, para quem cuida de mais de uma. */
export const lerAcesso = () => ler("acesso", "");
export const gravarAcesso = (id: string) => gravar("acesso", id);

/** Por onde o app instalado começa: no painel, para quem trabalha com o iziFood. */
export const abreNoPainel = () => ler("abre-no-painel", false);
export const gravarAbreNoPainel = (sim: boolean) => gravar("abre-no-painel", sim);

/** Quando a pessoa fechou o convite para instalar o app. */
export const lerFechouInstalar = () => ler("fechou-instalar", 0);
export const gravarFechouInstalar = () => gravar("fechou-instalar", Date.now());

/** O tablet do balcão já abre no balcão. */
export const lerNoBalcao = () => ler("no-balcao", false);
export const gravarNoBalcao = (sim: boolean) => gravar("no-balcao", sim);

/** Como este aparelho mostra os pedidos da loja. */
export type Vista = "quadro" | "lista" | "saidas";
export const lerVista = () => ler<Vista>("vista-pedidos", "quadro");
export const gravarVista = (vista: Vista) => gravar("vista-pedidos", vista);

/** O navegador só pergunta da localização sozinho uma vez. Depois, só no botão. */
export const jaPediuLocal = () => ler("pediu-local", false);
export const lembrarQuePediu = () => gravar("pediu-local", true);

/** null: a pessoa ainda não escolheu. "": quer ver todas. */
export const lerCidade = () => ler<string | null>("cidade", null);
export const gravarCidade = (chave: string) => gravar("cidade", chave);
