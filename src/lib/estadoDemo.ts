import { chaveDe, cidadeDaDemo } from "./cidadeDemo";
import { cardapioDaDemo, maisPedidosDaDemo } from "./demonstracao";
import { quando } from "./formato";
import type { ItemSacola } from "./aparelho";
import type { Cardapio, Loja, Pagamento, Produto } from "./tipos";

/** O que o cardápio e o painel de uma loja de demonstração dividem. Fica só neste navegador. */
export type Linha = Record<string, unknown>;
export interface EstadoDemo {
  versao: number;
  /** Quando começou, em milissegundos. */
  desde: number;
  tabelas: Record<string, Linha[]>;
  /** O que ainda vai acontecer sozinho: o Pix cair, o entregador aceitar. */
  passos: { em: number; pedido: string; acao: string }[];
  mercadoPago: { conta: string; ligada_em: string; credito: boolean } | null;
  whatsapp: { numero: string; avisos: string[]; passa_das_gratis: boolean } | null;
  numero: number;
  /** Clientes sumidos que já foram chamados. */
  chamados: string[];
}

/** O pedido feito no cardápio, esperando o painel abrir. */
export interface PedidoDemo {
  id: string;
  quando: string;
  itens: ItemSacola[];
  texto: string;
  nome: string;
  telefone: string | null;
  endereco: string | null;
  bairro: string;
  complemento: string | null;
  pagamento: Pagamento;
  troco: number | null;
  retirada: boolean;
  no_local: boolean;
  mesa: number | null;
  taxa: number;
  total: number;
}

const VERSAO = 6;
const DURA = 12 * 3600_000;
// Cada cidade tem a sua: trocar de cidade não mistura os pedidos nem o que mudou no painel.
const daqui = (tipo: string) => `${tipo}:${chaveDe(cidadeDaDemo())}`;
const chaveDoEstado = (tipo: string) => `demonstracao:${daqui(tipo)}`;
const chaveDaFila = (tipo: string) => `demonstracao-pedidos:${daqui(tipo)}`;

/** Sem espaço, ou em navegação privada, vale enquanto a página estiver aberta. */
const memoria = new Map<string, string>();
function ler<T>(chave: string): T | null {
  try {
    return JSON.parse(memoria.get(chave) ?? localStorage.getItem(chave) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function gravar(chave: string, valor: unknown) {
  const texto = JSON.stringify(valor);
  try {
    localStorage.setItem(chave, texto);
    memoria.delete(chave);
  } catch {
    memoria.set(chave, texto);
  }
}

/** null: ninguém abriu o painel ainda, ou já faz tempo e ele recomeça. */
export function lerEstado(tipo: string) {
  const estado = ler<EstadoDemo>(chaveDoEstado(tipo));
  return estado?.versao === VERSAO && Date.now() - estado.desde < DURA ? estado : null;
}
export const novoEstado = (): EstadoDemo => ({
  versao: VERSAO, desde: Date.now(), tabelas: {}, passos: [], mercadoPago: null, whatsapp: null, numero: 0, chamados: [],
});
export const gravarEstado = (tipo: string, estado: EstadoDemo) => gravar(chaveDoEstado(tipo), estado);
/** Só quando algo mudou, para o painel aberto em outra janela não se atualizar à toa. */
export const mudouOEstado = (tipo: string, estado: EstadoDemo) => (memoria.get(chaveDoEstado(tipo)) ?? localStorage.getItem(chaveDoEstado(tipo))) !== JSON.stringify(estado);
export const daDemonstracao = (chave: string | null, tipo: string) => chave === chaveDoEstado(tipo) || chave === chaveDaFila(tipo);

export const mandarPedido = (tipo: string, pedido: PedidoDemo) => gravar(chaveDaFila(tipo), [...(ler<PedidoDemo[]>(chaveDaFila(tipo)) ?? []), pedido].slice(-20));
export function pegarPedidos(tipo: string) {
  const fila = ler<PedidoDemo[]>(chaveDaFila(tipo)) ?? [];
  if (fila.length) gravar(chaveDaFila(tipo), []);
  return fila.filter((p) => Date.now() - Date.parse(p.quando) < DURA);
}

/** O cardápio de exemplo, já com o que mudaram no painel. */
export function cardapioAtual(tipo: string): Cardapio | null {
  const base = cardapioDaDemo(tipo);
  const estado = base && lerEstado(tipo);
  const loja = estado?.tabelas.lojas?.[0] as unknown as Loja | undefined;
  const perfil = estado?.tabelas.perfis?.[0];
  const pausada = Boolean(loja?.aberta && loja.pausada_ate && Date.parse(loja.pausada_ate) > Date.now());
  if (!base || !estado || !loja || !perfil) return base;
  const produtos = (estado.tabelas.produtos as unknown as (Produto & { loja_id: string })[]).filter((p) => p.loja_id === loja.id && p.disponivel);
  const destaques = loja.destaques_modo === "auto" ? { nome: "Mais pedidos", produtos: maisPedidosDaDemo(produtos) }
    : loja.destaques_modo === "escolhidos" ? { nome: loja.destaques_nome, produtos: loja.destaques } : null;
  const oferta = loja.oferta_modo === "nenhum" ? null
    : { titulo: loja.oferta_titulo, auto: loja.oferta_modo === "auto", produtos: loja.oferta_modo === "auto" ? [] : loja.oferta };
  return {
    ...base,
    nome: String(perfil.nome), cidade: String(perfil.cidade), uf: String(perfil.uf), endereco: loja.retirada ? String(perfil.endereco) : null,
    descricao: loja.descricao, categoria: loja.categoria, logo: loja.logo, cor: loja.cor, taxa_centavos: loja.taxa_centavos,
    minimo_centavos: loja.minimo_centavos, bairros: loja.bairros, cidades: loja.cidades, horarios: loja.horarios, retirada: loja.retirada, no_local: loja.no_local, mesas: loja.mesas,
    entrega_propria: loja.entrega_propria, aceita_pix: loja.chave_pix !== null, pix_automatico: loja.chave_pix !== null && Boolean(estado.mercadoPago), meio_secoes: loja.meio_secoes, meio_preco: loja.meio_preco,
    fidelidade: loja.fidelidade_pedidos ? { pedidos: loja.fidelidade_pedidos, porcento: loja.fidelidade_porcento! } : null,
    aberta: loja.aberta && !pausada, pausada, abre: pausada ? `hoje às ${quando(loja.pausada_ate!).slice(-5)}` : null,
    produtos, destaques, oferta,
  };
}
