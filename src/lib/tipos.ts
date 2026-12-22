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
  recebido: "Entregador não chamado",
  buscando: "Procurando entregador",
  aceito: "A caminho da loja",
  na_loja: "Na loja",
  coletado: "A caminho do cliente",
  entregue: "Entregue",
  nao_entregue: "Não entregue",
  cancelado: "Cancelado",
};

export const ROTULO_VEICULO: Record<Veiculo, string> = {
  moto: "Moto",
  bicicleta: "Bicicleta",
  carro: "Carro",
  a_pe: "A pé",
};

export const finalizado = (s: Status) => s === "entregue" || s === "nao_entregue" || s === "cancelado";
