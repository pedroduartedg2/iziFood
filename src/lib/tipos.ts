import type { ItemSacola } from "./aparelho";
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
/** cartao: na maquininha, ao receber. credito: no app, pelo Mercado Pago. */
export type Pagamento = "pago" | "dinheiro" | "cartao" | "pix" | "credito";

/** Tamanho, adicional ou bairro: um nome e um preço. */
export interface Opcao {
  nome: string;
  preco_centavos: number;
}

/** Sete dias a partir de domingo. null no dia: fechado. */
export type Horarios = ({ abre: string; fecha: string } | null)[];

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
  situacao: "pendente" | "aprovado" | "bloqueado";
}

export type Papel = "dono" | "gerente" | "atendente" | "entregador";

/** Um lugar onde a pessoa logada pode trabalhar: uma unidade ou o próprio perfil de entregador. */
export interface Acesso {
  perfil: Perfil;
  papel: Papel;
}

/** Quem está logado. */
export interface Conta {
  id: string;
  email: string;
  /** null: ainda não disse. */
  nome: string | null;
  /** Caminho no balde "pessoas". */
  foto: string | null;
}

export const ROTULO_PAPEL: Record<Papel, string> = {
  dono: "Dono",
  gerente: "Gerente",
  atendente: "Atendente",
  entregador: "Entregador",
};

export interface Documentos {
  /** Caminho do PDF no balde "cnh". */
  cnh_arquivo: string | null;
  cnh_categoria: string | null;
  cnh_validade: string | null;
  mei_cnpj: string | null;
  seguro: string | null;
  seguro_validade: string | null;
  contato_nome: string;
  contato_telefone: string;
  aceite_versao: string;
  aceite_em: string;
}

export interface SituacaoDocumentos {
  /** O que impede a pessoa de entregar, em português. null: está em dia. */
  pendencia: string | null;
  documentos: Documentos | null;
}

export interface Fixo {
  id: string;
  nome: string;
  telefone: string;
  veiculo: Veiculo;
  online: boolean;
  situacao: Perfil["situacao"];
}

export interface Fatura {
  id: string;
  /** Primeiro dia do mês, "2026-12-01". */
  mes: string;
  pedidos: number;
  vendas_centavos: number;
  comissao_centavos: number;
  mensalidade_centavos: number;
  /** Os avisos no WhatsApp, quando a loja usa. */
  whatsapp_centavos: number;
  total_centavos: number;
  vence_em: string;
  informada_em: string | null;
  paga_em: string | null;
  vencida: boolean;
  /** Só no plano anual: os 12 meses que ela paga. */
  anual_de: string | null;
  anual_ate: string | null;
}

export interface Precos {
  mensalidade_centavos: number;
  /** 800 = 8% */
  comissao_bps: number;
}

export interface Plano extends Precos {
  gratis_ate: string | null;
  /** null: paga por mês. dias fica negativo depois de vencer. */
  anual: { de: string; ate: string; dias: number; vencido: boolean } | null;
  /** Renovação automática no cartão. em: a próxima cobrança, ou quando seria a primeira. faturas: o que ela paga. */
  cartao: {
    situacao: "desligada" | "ligando" | "ligada" | "recusada";
    em: string;
    final: string | null;
    centavos: number;
    faturas: string[];
  } | null;
  /** Quanto custam 12 meses para esta loja. 0: não oferece. */
  anual_centavos: number;
  mes: { pedidos: number; vendas_centavos: number; comissao_centavos: number };
  em_atraso: boolean;
  pix: { chave: string; nome: string | null; cidade: string | null } | null;
  faturas: Fatura[];
}

/** O plano anual na administração. Sem ate, a loja paga por mês. comeca é o dia sugerido para os próximos 12 meses. */
export interface ResumoAnual {
  de: string | null;
  ate: string | null;
  dias: number | null;
  pago_centavos: number | null;
  valor_centavos: number;
  comeca: string;
}

/** Por que a loja não ficou com o pedido. "mudanca" é de quem pediu e não quis sem o item que faltou. */
export type Motivo = "movimento" | "em_falta" | "longe" | "fechando" | "sem_entregador" | "cliente" | "mudanca" | "outro";
/** O mesmo motivo, no botão da loja e na tela de quem pediu. O aviso do celular sai do banco, em texto_do_motivo. */
export const MOTIVOS: Record<Motivo, { loja: string; cliente: string }> = {
  movimento: { loja: "Muito movimento agora", cliente: "A loja está com muito movimento e não daria conta a tempo." },
  em_falta: { loja: "Produto em falta", cliente: "Faltou um produto do seu pedido." },
  longe: { loja: "Não entregamos nesse endereço", cliente: "A loja não consegue entregar no seu endereço." },
  fechando: { loja: "Já estamos fechando", cliente: "A loja está fechando." },
  sem_entregador: { loja: "Sem ninguém para levar", cliente: "A loja está sem ninguém para levar agora." },
  cliente: { loja: "O cliente pediu", cliente: "A loja cancelou porque você pediu." },
  mudanca: { loja: "O cliente não quis sem o item que faltou", cliente: "Você preferiu não ficar com o pedido sem o item que faltou." },
  outro: { loja: "Outro motivo", cliente: "" },
};

export interface Pedido {
  id: string;
  origem: "manual" | "catalogo" | "balcao";
  /** Só no balcão. null: vai pagar quando pegar. */
  pago_em: string | null;
  /** null enquanto a loja não aceita um pedido do catálogo. */
  confirmado_em: string | null;
  pix_informado_em: string | null;
  /** Vale também para o cartão no app. */
  pix_confirmado_em: string | null;
  /** O Mercado Pago confirmou, e o valor volta sozinho se o pedido for cancelado. */
  pix_automatico: boolean;
  numero: number;
  status: Status;
  pronto: boolean;
  /** Só os entregadores fixos da loja veem. */
  so_fixos: boolean;
  /** O cliente busca no balcão: sem entregador e sem taxa. */
  retirada: boolean;
  /** Pediu pelo QR Code da loja, para comer lá. Também vem como retirada, porque ninguém entrega. */
  no_local?: boolean;
  /** null: a loja chama pelo nome. */
  mesa?: number | null;
  /** A própria loja leva, ou disse ao criar que vai levar. */
  entrega_propria: boolean;
  /** Quem da loja levou, quando ela disse. */
  levado_por?: string | null;
  /** Os que saíram juntos têm a mesma. É também a chave do link de quem leva. */
  saida?: string | null;
  parada?: number | null;
  /** Quando chega na porta, pelo caminho. null: ainda não saiu, ou não sabemos onde fica. */
  chega_em?: string | null;
  /** Quem leva marcou na porta. A loja ainda dá baixa na volta. */
  chegou_em?: string | null;
  empresa_id: string;
  loja_nome: string;
  loja_telefone: string;
  loja_endereco: string;
  destino_bairro: string;
  /** Hora marcada por quem pediu. null: o quanto antes. */
  agendado_para: string | null;
  /** Quando chegou a hora de preparar um pedido marcado: pelo lembrete ou porque a loja adiantou. */
  lembrado_em: string | null;
  taxa_centavos: number;
  pagamento: Pagamento;
  entregador_id: string | null;
  entregador_nome: string | null;
  entregador_telefone: string | null;
  entregador_veiculo: Veiculo | null;
  entregador_placa: string | null;
  /** A média no momento do aceite. null: menos de 5 notas. */
  entregador_nota: number | null;
  /** Pago em dinheiro: quem deu o troco. null: não tinha troco. */
  troco_da_loja: boolean | null;
  /** O que quem entregou devolve à loja, já sem a taxa. null: nada para acertar. */
  devolver_centavos: number | null;
  devolvido_em: string | null;
  contestado_em: string | null;
  acertado_em: string | null;
  /** O cartão foi aprovado, e a cobrança sai quando a loja aceita. */
  reservado: boolean;
  /** O mesmo do cliente, para quem ainda não pode ver os dados dele. */
  total_centavos: number | null;
  /** O iziFood cancelou sozinho: a loja não respondeu ou a pessoa não pagou. */
  fim_automatico: "sem_resposta" | "sem_pagamento" | null;
  /** Quem entregou disse que a pessoa não tinha o código. */
  sem_codigo: boolean;
  /** Em quantos minutos a loja disse que chega, ou que fica pronto para buscar. */
  previsao_minutos: number | null;
  /** A hora prometida. Com Pix ou cartão no app, só nasce depois do pagamento. */
  previsto_para: string | null;
  motivo: Motivo | null;
  /** O que a loja tirou porque acabou: "1x Suco, 2x Batata". */
  tirados: string | null;
  /** null: nada mudou. false: quem pediu ainda não respondeu, e pode cancelar. */
  mudanca_aceita: boolean | null;
  /** O que volta para quem já tinha pago. */
  devolucao_centavos: number | null;
  /** O iziFood não devolve esse valor sozinho: a loja devolve. */
  devolucao_pela_loja: boolean;
  criado_em: string;
  atualizado_em: string;
  /** null quando quem está vendo não tem acesso aos dados do cliente. */
  cliente: {
    nome: string;
    /** null quando a pessoa apagou os próprios dados. */
    telefone: string | null;
    endereco: string | null;
    complemento: string | null;
    itens: string;
    valor_centavos: number;
    troco_centavos: number | null;
    observacao: string | null;
    cupom: string | null;
    desconto_centavos: number;
    nota: number | null;
    /** Onde fica: o cliente marcou, ou a loja já entregou lá. */
    ponto?: [number, number] | null;
  } | null;
}

export interface Aviso {
  id: number;
  empresa_id: string | null;
  pedido_id: string | null;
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

/** Aceito e com hora marcada: ainda não é para preparar. */
export const paraDepois = (p: Pedido) => p.status === "recebido" && p.confirmado_em !== null && p.agendado_para !== null && !p.lembrado_em;

/** Vai pagar pelo app, e o pagamento ainda não caiu. */
export const faltaPagar = (p: Pedido) => (p.pagamento === "pix" || p.pagamento === "credito") && !p.pix_confirmado_em;

/** O que a loja lê no cartão: "recebido" muda de sentido conforme o pedido. */
export function rotuloParaLoja(p: Pedido) {
  if (p.status === "aceito") return "Entregador a caminho";
  if (p.status !== "recebido") return ROTULO_STATUS[p.status];
  if (!p.confirmado_em) return "Pedido novo";
  if (faltaPagar(p)) return p.pagamento === "pix" ? "Esperando o Pix" : "Esperando o cartão";
  if (paraDepois(p)) return "Marcado";
  return p.retirada && p.pronto ? (p.no_local ? "Pronto para servir" : "Pronto para retirar") : "Em preparo";
}

/** "Mesa 5", ou só que a pessoa está lá, quando a loja chama pelo nome. */
export const ondeCome = (p: { mesa?: number | null }) => (p.mesa ? `Mesa ${p.mesa}` : "Comer no local");

export interface CidadeAtendida {
  cidade: string;
  uf: string;
  /** Com taxa por bairro, guarda a menor. */
  preco_centavos: number;
  /** Falta ou vazio: a mesma taxa para a cidade toda. */
  bairros?: Opcao[];
}

export interface Loja {
  id: string;
  slug: string;
  descricao: string | null;
  categoria: string;
  taxa_centavos: number;
  minimo_centavos: number;
  /** Vazio: taxa única para a cidade toda. */
  bairros: Opcao[];
  /** Outras cidades onde a loja entrega, cada uma com a sua taxa. */
  cidades: CidadeAtendida[];
  /** null: abre e fecha à mão. */
  horarios: Horarios | null;
  chave_pix: string | null;
  logo: string | null;
  /** "#c62828". null: o roxo do iziFood. */
  cor: string | null;
  retirada: boolean;
  /** Aceita pedido de quem está na loja e leu o QR Code. */
  no_local: boolean;
  /** Quantas mesas têm número. null: a loja chama pelo nome. */
  mesas: number | null;
  /** A loja não usa os entregadores do iziFood. Só pode chamar os que ela convidou. */
  entrega_propria: boolean;
  /** Aceita pedido com hora marcada. Precisa do horário automático. */
  agenda: boolean;
  /** null: sem cartão fidelidade. */
  fidelidade_pedidos: number | null;
  fidelidade_porcento: number | null;
  /** Seções em que o cliente pode juntar dois sabores. Vazio: a loja não faz meio a meio. */
  meio_secoes: string[];
  /** media: metade do preço de cada sabor. maior: o preço do mais caro. */
  meio_preco: "media" | "maior";
  /** A seção no topo do cardápio. auto: os mais pedidos, que o banco conta sozinho. */
  destaques_modo: "auto" | "escolhidos" | "nenhum";
  /** Só no modo escolhidos, na ordem em que aparecem. */
  destaques: string[];
  destaques_nome: string;
  /** O que oferecer quando o cliente fecha a sacola. auto: o app escolhe o que combina. */
  oferta_modo: "auto" | "escolhidos" | "nenhum";
  /** Só no modo escolhidos, na ordem em que aparecem. */
  oferta: string[];
  oferta_titulo: string;
  aberta: boolean;
  /** Aberta, mas sem receber até esta hora. */
  pausada_ate: string | null;
}

export interface Cupom {
  id: string;
  codigo: string;
  /** Desconto só nos produtos. */
  tipo: "porcento" | "valor";
  /** Porcento ou centavos, conforme o tipo. */
  valor: number;
  minimo_centavos: number;
  um_por_cliente: boolean;
  limite: number | null;
  /** "2026-12-31" */
  valido_ate: string | null;
  ativo: boolean;
  usos: number;
  /** Ligado, no prazo e abaixo do limite. */
  vale: boolean;
}

export interface Produto {
  id: string;
  nome: string;
  descricao: string | null;
  categoria: string;
  preco_centavos: number;
  foto: string | null;
  /** Com tamanhos, o preço de cada um substitui preco_centavos, que guarda o menor. */
  tamanhos: Opcao[];
  adicionais: Opcao[];
  /** Vazio: não é combo. A pessoa leva uma opção de cada parte. */
  combo: ParteCombo[];
  disponivel: boolean;
  /** O combo com os produtos já achados. Quem preenche é comPartes. */
  partes?: ParteAberta[];
  /** Com quais outros este pode dividir a pizza. Também vem de comPartes. */
  metades?: { preco: Loja["meio_preco"]; sabores: Sabor[] };
}

export type Sabor = Pick<Produto, "id" | "nome" | "foto" | "preco_centavos" | "tamanhos">;

export interface OpcaoCombo {
  produto_id: string;
  tamanho: string | null;
  /** Quanto soma no preço do combo. */
  preco_centavos: number;
}
export interface ParteCombo {
  nome: string;
  opcoes: OpcaoCombo[];
}
export interface ParteAberta {
  nome: string;
  /** Só o que está à venda. */
  opcoes: OpcaoAberta[];
  /** Pizzas do mesmo tamanho: dá para levar dois sabores. O valor diz como fica o que cada um soma no combo. */
  meio?: Loja["meio_preco"];
}
export interface OpcaoAberta {
  /** O sabor com o tamanho. */
  nome: string;
  sabor: string;
  tamanho: string | null;
  foto: string | null;
  preco_centavos: number;
  /** O preço do produto fora do combo. */
  separado: number;
  /** A seção dele aceita meio a meio. */
  divide: boolean;
}

/** Loja como aparece na lista pública. */
export interface LojaResumo {
  slug: string;
  nome: string;
  descricao: string | null;
  categoria: string;
  taxa_centavos: number;
  taxa_varia: boolean;
  aberta: boolean;
  /** "hoje às 18:00", quando fechada e com horário automático. */
  abre: string | null;
  cidade: string;
  uf: string;
  cidade_chave: string;
  cidades: CidadeAtendida[];
  foto: string | null;
  avaliacao: MediaPublica;
}

/** null: ainda tem menos de 5 notas. */
export type MediaPublica = { media: number; total: number } | null;

/** Loja aberta pelo cliente, só com os produtos disponíveis. */
export interface Cardapio extends Omit<Loja, "id" | "pausada_ate" | "chave_pix" | "fidelidade_pedidos" | "fidelidade_porcento" | `destaques${string}` | `oferta${string}`> {
  fidelidade: { pedidos: number; porcento: number } | null;
  avaliacao: MediaPublica;
  /** Quantas de 5, 4, 3, 2 e 1 estrela. null com menos de 5 notas. */
  notas?: number[] | null;
  /** Em quantos minutos os últimos pedidos chegaram. null com menos de 5 entregas. */
  tempo?: { de: number; ate: number } | null;
  /** A seção no topo do cardápio. null: a loja desligou, ou ainda não vendeu o bastante. */
  destaques?: { nome: string; produtos: string[] } | null;
  /** O que oferecer ao fechar a sacola. No auto, produtos são os que mais saem. null: a loja desligou. */
  oferta?: { titulo: string; auto: boolean; produtos: string[] } | null;
  /** Loja de exemplo, em /demo: nada é enviado. */
  demonstracao?: boolean;
  aceita_pix: boolean;
  /** Cartão de crédito no app. */
  aceita_credito: boolean;
  /** O Pix se confirma sozinho: paga ao fechar o pedido. Sem isso, paga depois que a loja aceita. */
  pix_automatico: boolean;
  tem_cupom: boolean;
  /** Só vem quando a loja aceita retirada. */
  endereco: string | null;
  abre: string | null;
  /** Fechada só por alguns minutos. */
  pausada?: boolean;
  nome: string;
  cidade: string;
  uf: string;
  produtos: Omit<Produto, "disponivel">[];
}

export interface Acompanhamento extends Pick<Pedido, "previsao_minutos" | "previsto_para" | "motivo" | "tirados" | "mudanca_aceita" | "devolucao_centavos" | "devolucao_pela_loja" | "no_local" | "mesa"> {
  numero: number;
  status: Status;
  confirmado: boolean;
  pronto: boolean;
  criado_em: string;
  loja_nome: string;
  loja_telefone: string;
  loja_slug: string | null;
  cor: string | null;
  entregador_nome: string | null;
  entregador_veiculo: Veiculo | null;
  /** Em saída com mais de uma entrega. */
  parada?: number | null;
  /** Uns minutos a mais ou a menos, pelo caminho. Só vem depois que saiu. */
  chega_em?: string | null;
  /** Quantas entregas faltam antes desta. Só vem quando quem leva está marcando. */
  antes?: number | null;
  /** Quem leva marcou que entregou, e a loja ainda não encerrou. */
  chegou?: boolean;
  /** Só vem enquanto a pessoa está com o pedido. */
  entregador_foto: string | null;
  /** Idem. null também com menos de 5 notas. */
  entregador_nota: number | null;
  /** A própria loja leva, ou costuma levar. */
  entrega_propria: boolean;
  retirada: boolean;
  loja_endereco: string | null;
  /** "2026-12-24T19:00", no fuso da loja. */
  agendado_para: string | null;
  /** Marcado, e a loja ainda não começou a preparar. */
  para_depois: boolean;
  /** Só vem quando este pedido contou no cartão fidelidade. */
  fidelidade: {
    selo: number;
    pedidos: number | null;
    porcento: number | null;
    /** Só enquanto ainda dá para usar. */
    premio: { codigo: string; porcento: number; valido_ate: string } | null;
  } | null;
  cupom: string | null;
  desconto_centavos: number;
  /** Da loja e da entrega. */
  nota: number | null;
  nota_entrega: number | null;
  comentario: string | null;
  taxa_centavos: number;
  total_centavos: number;
  pagamento: Pagamento;
  troco_centavos: number | null;
  pix_informado: boolean;
  pix_confirmado: boolean;
  /** O pedido só vai para a loja depois do pagamento. */
  a_pagar: boolean;
  /** O valor está seguro no cartão, e só é cobrado se a loja aceitar. */
  reservado: boolean;
  /** Pagou, ou vai pagar, antes de a loja responder. */
  pagou_antes: boolean;
  /** Só vem quando é hora de pagar. */
  pix: { chave: string | null; nome: string; cidade: string; automatico: boolean } | null;
  /** Idem, para o cartão no app. chave null: a loja desligou, e a pessoa paga de outro jeito. */
  cartao: { chave: string | null; tem_pix: boolean } | null;
  /** Pago pelo Mercado Pago: se o pedido for cancelado, o valor volta sozinho. */
  pix_automatico: boolean;
  /** Quanto falta para o pedido ser cancelado sozinho, esperando a loja ou o pagamento. */
  resta_segundos: number | null;
  /** A mesma coisa em hora marcada, calculada quando a resposta chega. */
  ate?: string;
  fim_automatico: Pedido["fim_automatico"];
  sem_codigo: boolean;
  /** Os 4 números para dizer a quem entrega. */
  codigo: string | null;
  /** Se a loja pode mandar ofertas. null: o pedido não tem celular. */
  novidades: boolean | null;
  /** Para receber os avisos no WhatsApp: a pessoa manda o código para este número. null: a loja não conectou, ou já está recebendo. */
  zap: { numero: string; codigo: string } | null;
  itens: {
    nome: string;
    opcoes: string | null;
    quantidade: number;
    preco_centavos: number;
    observacao: string | null;
  }[];
}

export const ROTULO_VEICULO: Record<Veiculo, string> = {
  moto: "Moto",
  bicicleta: "Bicicleta",
  carro: "Carro",
  a_pe: "A pé",
};

export const finalizado = (s: Status) => s === "entregue" || s === "nao_entregue" || s === "cancelado";

/** Pedido na lista de quem pediu. */
export interface MeuPedido extends Acompanhamento {
  token: string;
  /** Para pedir de novo. null nos pedidos antigos, de outro aparelho. */
  sacola: ItemSacola[] | null;
  loja_foto: string | null;
}

export interface ItemAchado {
  id: string;
  nome: string;
  descricao: string | null;
  preco_centavos: number;
  /** Muda com o tamanho: este é o menor. */
  varia: boolean;
  foto: string | null;
  loja: string;
  loja_slug: string;
  loja_cidade: string;
  aberta: boolean;
  abre: string | null;
}
