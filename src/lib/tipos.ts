export type Status =
  | "recebido"
  | "buscando"
  | "aceito"
  | "na_loja"
  | "coletado"
  | "entregue"
  | "nao_entregue"
  | "cancelado";

export type Veiculo = "moto" | "bicicleta" | "carro" | "a_pe";
export type Pagamento = "pago" | "dinheiro" | "cartao";

export interface Perfil {
  id: string;
  tipo: "empresa" | "entregador";
  nome: string;
  telefone: string;
  cidade: string;
  uf: string;
  endereco: string | null;
  veiculo: Veiculo | null;
  placa: string | null;
  online: boolean;
}

export interface Pedido {
  id: string;
  origem: "manual" | "catalogo";
  /** null enquanto a loja não aceita um pedido do catálogo. */
  confirmado_em: string | null;
  numero: number;
  status: Status;
  pronto: boolean;
  empresa_id: string;
  loja_nome: string;
  loja_telefone: string;
  loja_endereco: string;
  destino_bairro: string;
  taxa_centavos: number;
  pagamento: Pagamento;
  entregador_id: string | null;
  entregador_nome: string | null;
  entregador_telefone: string | null;
  entregador_veiculo: Veiculo | null;
  entregador_placa: string | null;
  criado_em: string;
  atualizado_em: string;
  /** null quando quem está vendo não tem acesso aos dados do cliente. */
  cliente: {
    nome: string;
    telefone: string;
    endereco: string;
    complemento: string | null;
    itens: string;
    valor_centavos: number;
    troco_centavos: number | null;
    observacao: string | null;
  } | null;
}

export interface Aviso {
  id: number;
  pedido_id: string;
  tipo: string;
  titulo: string;
  corpo: string;
  lido_em: string | null;
  criado_em: string;
}

export const ROTULO_STATUS: Record<Status, string> = {
  recebido: "Em preparo",
  buscando: "Procurando entregador",
  aceito: "A caminho da loja",
  na_loja: "Na loja",
  coletado: "A caminho do cliente",
  entregue: "Entregue",
  nao_entregue: "Não entregue",
  cancelado: "Cancelado",
};

/** O que a loja lê no cartão: "recebido" muda de sentido quando o pedido vem do catálogo. */
export function rotuloParaLoja(p: Pedido) {
  if (p.status !== "recebido") return ROTULO_STATUS[p.status];
  return p.confirmado_em ? "Em preparo" : "Pedido novo";
}

export interface Loja {
  id: string;
  slug: string;
  descricao: string | null;
  categoria: string;
  taxa_centavos: number;
  minimo_centavos: number;
  aberta: boolean;
}

export interface Produto {
  id: string;
  nome: string;
  descricao: string | null;
  categoria: string;
  preco_centavos: number;
  foto: string | null;
  disponivel: boolean;
}

/** Loja como aparece na lista pública. */
export interface LojaResumo extends Omit<Loja, "id"> {
  nome: string;
  cidade: string;
  uf: string;
  cidade_chave: string;
  foto: string | null;
}

/** Loja aberta pelo cliente, só com os produtos disponíveis. */
export interface Cardapio extends Omit<Loja, "id"> {
  nome: string;
  cidade: string;
  uf: string;
  produtos: Omit<Produto, "disponivel">[];
}

export interface Acompanhamento {
  numero: number;
  status: Status;
  confirmado: boolean;
  pronto: boolean;
  criado_em: string;
  loja_nome: string;
  loja_telefone: string;
  loja_slug: string | null;
  entregador_nome: string | null;
  entregador_veiculo: Veiculo | null;
  taxa_centavos: number;
  total_centavos: number;
  pagamento: Pagamento;
  troco_centavos: number | null;
  itens: { nome: string; quantidade: number; preco_centavos: number; observacao: string | null }[];
}

export const ROTULO_VEICULO: Record<Veiculo, string> = {
  moto: "Moto",
  bicicleta: "Bicicleta",
  carro: "Carro",
  a_pe: "A pé",
};

export const finalizado = (s: Status) => s === "entregue" || s === "nao_entregue" || s === "cancelado";
