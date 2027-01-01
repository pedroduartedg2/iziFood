import type { ItemSacola } from "./aparelho";
import { PAINEL_DEMO } from "./apps";
import { cardapioDaDemo, ehBebida, maisPedidosDaDemo } from "./demonstracao";
import { type EstadoDemo, gravarEstado, lerEstado, type Linha, mudouOEstado, novoEstado, pegarPedidos } from "./estadoDemo";
import type { Ponto } from "./cidades";
import { reais } from "./formato";
import { comPartes, daParaMontar, descreverItens, nomeDoItem, precoDoItem } from "./preco";
import { previsoes } from "./rota";
import { simples } from "./texto";
import type { CampanhaInteira, ResumoCampanhas } from "../telas/Campanhas";
import type { ItemLido } from "../telas/LerCardapio";
import type { RelatorioDaLoja } from "../telas/Relatorio";
import type { Aviso, Fatura, Loja, Pagamento, Pedido, Perfil, Precos, Produto } from "./tipos";

/**
 * Faz as vezes do servidor no painel de demonstração: responde às mesmas chamadas, com dados que só existem neste navegador.
 * Assim a tela é a do dono de verdade, e nada chega a um cliente, a um entregador ou ao banco.
 */
const TIPO = PAINEL_DEMO ?? "";
const BASE = cardapioDaDemo(TIPO)!;
/** O mesmo de PainelDemo. */
const DONO = "dono-da-demonstracao";
const LOJA = "loja-da-demonstracao";
const SEGUNDO = 1000;
const MINUTO = 60 * SEGUNDO;
const DIA = 24 * 60 * MINUTO;

interface Venda {
  numero: number;
  quando: Date;
  origem: Pedido["origem"];
  retirada: boolean;
  pagamento: Pagamento;
  total: number;
  taxa: number;
  desconto: number;
  /** De que campanha ou lugar veio, só no que foi pedido pelo cardápio. */
  de?: OrigemDemo;
  novo?: boolean;
  linhas: { nome: string; quantidade: number; total: number }[];
}
type PedidoGuardado = Pedido & { linhas?: Venda["linhas"]; avaliado_em?: string; comentario?: string };

/** Celulares que não existem: ninguém de verdade recebe uma ligação por engano. */
const GENTE: [nome: string, endereco: string, bairro: string][] = [
  ["Ana Souza", "Rua de exemplo, 45", "Centro"], ["Carlos Lima", "Rua de exemplo, 310", "Bela Vista"], ["Júlia Rocha", "Rua de exemplo, 12", "São José"],
  ["Marcos Dias", "Rua de exemplo, 87", "Centro"], ["Paula Reis", "Rua de exemplo, 150", "Bela Vista"], ["Rafael Melo", "Rua de exemplo, 22", "Centro"],
  ["Tereza Alves", "Rua de exemplo, 201", "São José"], ["Diego Nunes", "Rua de exemplo, 64", "Bela Vista"],
];
const celular = (n: number) => `3290000${String(n).padStart(4, "0")}`;
const ENTREGADOR = { entregador_id: "entregador-da-demonstracao", entregador_nome: "Beto Silva", entregador_telefone: celular(90), entregador_veiculo: "moto", entregador_placa: "ABC1D23", entregador_nota: 4.9 } as const;
const COMENTARIOS = ["Chegou rápido e bem embalado.", "Muito bom, vou pedir de novo!", "Tudo certinho, do jeito que pedi."];

/** Sempre a mesma sequência para a mesma loja: recarregar a página não muda os números. */
function sorteio(semente: string) {
  let n = [...semente].reduce((s, c) => Math.imul(s ^ c.charCodeAt(0), 16777619), 2166136261);
  return (ate: number) => {
    n = Math.imul(n ^ (n >>> 15), 2246822507) + 0x6d2b79f5 | 0;
    return Math.floor((((n ^ (n >>> 13)) >>> 0) / 4294967296) * ate);
  };
}

const VITRINE = comPartes(BASE.produtos, BASE).filter(daParaMontar);
const MAIS_PEDIDOS = maisPedidosDaDemo(VITRINE);
const VITRINE_POR_ID = new Map(VITRINE.map((p) => [p.id, p]));

function sacolaQualquer(sortear: (ate: number) => number): ItemSacola[] {
  const principais = VITRINE.filter((p) => !ehBebida(p));
  // Os primeiros saem mais, como numa loja de verdade, e são os da seção Mais pedidos.
  const lugar = (p: { id: string }) => (MAIS_PEDIDOS.indexOf(p.id) + 1 || 99);
  principais.sort((a, b) => lugar(a) - lugar(b));
  const p = principais[Math.min(sortear(principais.length), sortear(principais.length))]!;
  const monta = (x: typeof p, quantidade: number): ItemSacola => ({
    produto_id: x.id, quantidade, observacao: "", tamanho: x.tamanhos[Math.min(1, sortear(Math.max(1, x.tamanhos.length)))]?.nome ?? null,
    adicionais: x.adicionais.length && !sortear(3) ? [x.adicionais[sortear(x.adicionais.length)]!.nome] : [],
    ...(x.partes && { escolhas: x.partes.map((parte) => parte.opcoes[sortear(parte.opcoes.length)]!.nome) }),
  });
  const bebidas = VITRINE.filter(ehBebida);
  return [monta(p, sortear(4) ? 1 : 2), ...(bebidas.length && sortear(2) ? [monta(bebidas[sortear(bebidas.length)]!, 1 + sortear(2))] : [])];
}

function somar(itens: ItemSacola[], produtos: typeof VITRINE_POR_ID) {
  const linhas = itens.map((i) => {
    const produto = produtos.get(i.produto_id);
    const preco = precoDoItem(produto, i);
    if (!produto || preco === null) throw new Recusado("Um item mudou ou está em falta. Confira o pedido.");
    return { nome: nomeDoItem(produto, i), quantidade: i.quantidade, total: preco * i.quantidade };
  });
  return { linhas, subtotal: linhas.reduce((s, l) => s + l.total, 0), texto: descreverItens(itens, produtos) };
}

interface OrigemDemo {
  fonte: string;
  pago?: boolean;
  campanha?: string;
  anuncio?: string;
  /** Quantas visitas para cada pedido. */
  visitas: number;
}
/** As que se repetem saem mais. */
const ORIGENS: OrigemDemo[] = [
  { fonte: "instagram", campanha: "terca-em-dobro", anuncio: "Story de terça", visitas: 9 }, { fonte: "instagram", campanha: "terca-em-dobro", anuncio: "Bio", visitas: 13 },
  { fonte: "whatsapp", campanha: "terca-em-dobro", visitas: 4 }, { fonte: "instagram", pago: true, campanha: "entrega-gratis", anuncio: "Vídeo da cozinha", visitas: 21 },
  { fonte: "facebook", pago: true, campanha: "entrega-gratis", anuncio: "Foto do mais pedido", visitas: 34 }, { fonte: "panfleto", campanha: "panfleto-no-bairro", anuncio: "Centro", visitas: 3 },
  { fonte: "instagram", visitas: 15 }, { fonte: "google", visitas: 7 }, { fonte: "google", visitas: 7 },
  ...Array<OrigemDemo>(4).fill({ fonte: "direto", visitas: 5 }), ...Array<OrigemDemo>(3).fill({ fonte: "izifood", visitas: 8 }),
];
const CAMPANHAS = (): Linha[] => [
  { chave: "terca-em-dobro", nome: "Terça em dobro", gasto: null }, { chave: "entrega-gratis", nome: "Entrega grátis", gasto: 30000 },
  { chave: "panfleto-no-bairro", nome: "Panfleto no bairro", gasto: 18000 },
];

/** As vendas de antes de hoje, para o resumo, a planilha e a fatura terem o que mostrar. */
const meiaNoite = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const PASSADO = ((): Venda[] => {
  const sortear = sorteio(TIPO);
  const sortearOrigem = sorteio(`origem ${TIPO}`);
  const vendas: Venda[] = [];
  for (let atras = 75; atras > 0; atras--) {
    const dia = meiaNoite();
    dia.setDate(dia.getDate() - atras);
    const cheio = [5, 6, 0].includes(dia.getDay()) ? 6 : 0;
    const quantos = 6 + Math.round((75 - atras) / 15) + cheio + sortear(4);
    const horas = Array.from({ length: quantos }, () => (sortear(3) ? 18 * 60 + sortear(2 * 60) + sortear(2 * 60) : 11 * 60 + sortear(11 * 60))).sort((a, b) => a - b);
    for (const minuto of horas) {
      const origem = (["catalogo", "catalogo", "catalogo", "balcao"] as const)[sortear(4)]!;
      const { linhas, subtotal } = somar(sacolaQualquer(sortear), VITRINE_POR_ID);
      const retirada = origem === "balcao" || !sortear(5);
      const taxa = retirada ? 0 : [500, 600, 700][sortear(3)]!;
      vendas.push({
        ...(origem === "catalogo" && { de: ORIGENS[sortearOrigem(ORIGENS.length)]!, novo: !sortearOrigem(4) }),
        numero: vendas.length + 1, quando: new Date(dia.getTime() + minuto * MINUTO), origem, retirada, taxa, desconto: 0, linhas,
        pagamento: (["pix", "pix", "pix", "cartao", "dinheiro"] as const)[sortear(5)]!, total: subtotal + taxa,
      });
    }
  }
  return vendas;
})();

const agora = (atras = 0) => new Date(Date.now() - atras).toISOString();

function novoPedido(e: EstadoDemo, dados: Partial<Omit<PedidoGuardado, "cliente">> & { cliente: Partial<Pedido["cliente"]> }): PedidoGuardado {
  const perfil = e.tabelas.perfis![0] as unknown as Perfil;
  const criado = dados.criado_em ?? agora();
  const pedido: PedidoGuardado = {
    id: crypto.randomUUID(), origem: "catalogo", pago_em: null, confirmado_em: null, pix_informado_em: null, pix_confirmado_em: null, pix_automatico: false, reservado: false,
    numero: ++e.numero, status: "recebido", pronto: false, so_fixos: false, retirada: false, no_local: false, mesa: null, entrega_propria: false, empresa_id: LOJA,
    loja_nome: perfil.nome, loja_telefone: perfil.telefone, loja_endereco: perfil.endereco ?? "", destino_bairro: "", agendado_para: null, lembrado_em: null,
    taxa_centavos: 0, pagamento: "pix", entregador_id: null, entregador_nome: null, entregador_telefone: null, entregador_veiculo: null, entregador_placa: null,
    entregador_nota: null, troco_da_loja: null, devolver_centavos: null, devolvido_em: null, contestado_em: null, acertado_em: null,
    total_centavos: dados.cliente?.valor_centavos ?? null, fim_automatico: null, sem_codigo: false,
    previsao_minutos: null, previsto_para: null, motivo: null, tirados: null, mudanca_aceita: null, devolucao_centavos: null, devolucao_pela_loja: false,
    criado_em: criado, atualizado_em: criado, ...dados,
    cliente: {
      nome: "Cliente", telefone: null, endereco: null, complemento: null, itens: "", valor_centavos: 0, troco_centavos: null, observacao: null,
      cupom: null, desconto_centavos: 0, nota: null, ...dados.cliente,
    },
  };
  e.tabelas.pedidos!.push(pedido as unknown as Linha);
  return pedido;
}

function pedidoQualquer(e: EstadoDemo, sortear: (ate: number) => number, dados: Partial<Omit<PedidoGuardado, "cliente">> = {}, cliente: Partial<Pedido["cliente"]> = {}) {
  const n = sortear(GENTE.length);
  const [nome, rua, bairro] = GENTE[n]!;
  const { linhas, subtotal, texto } = somar(sacolaQualquer(sortear), VITRINE_POR_ID);
  const taxa = dados.retirada ? 0 : BASE.bairros.find((b) => b.nome === bairro)!.preco_centavos;
  const valor = subtotal + taxa;
  return novoPedido(e, {
    destino_bairro: dados.retirada ? "Retirada" : bairro, taxa_centavos: taxa, linhas, ...dados,
    cliente: {
      nome, telefone: celular(n + 1), endereco: dados.retirada ? null : `${rua}, ${bairro}`, itens: texto, valor_centavos: valor,
      troco_centavos: dados.pagamento === "dinheiro" ? Math.ceil((valor + 1) / 5000) * 5000 : null, ...cliente,
    },
  });
}

function avisar(e: EstadoDemo, pedido: Pick<Pedido, "id">, tipo: string, titulo: string, corpo: string, em = agora()) {
  const avisos = e.tabelas.avisos!;
  const aviso: Aviso & { app: string; usuario_id: string } = {
    id: avisos.reduce((m, a) => Math.max(m, Number(a.id)), 0) + 1, empresa_id: LOJA, pedido_id: pedido.id, tipo, titulo, corpo, lido_em: null, criado_em: em, app: "loja", usuario_id: DONO,
  };
  avisos.push(aviso as unknown as Linha);
}
const avisarNovo = (e: EstadoDemo, p: Pedido) => avisar(e, p, "novo_pedido", `Novo pedido: ${reais(p.cliente!.valor_centavos)}`,
  `Pedido nº ${p.numero}: ${p.cliente!.nome}, ${p.mesa ? `mesa ${p.mesa}` : p.no_local ? "vai comer aí" : p.retirada ? "vai buscar no balcão" : p.destino_bairro}.${p.pix_confirmado_em ? " Já está pago." : ""}`, p.criado_em);

function comecar(): EstadoDemo {
  const e = novoEstado();
  const { cidade, uf, endereco, produtos } = BASE;
  const sortear = sorteio(`${TIPO} hoje`);
  e.numero = PASSADO.length;
  e.mercadoPago = { conta: "0000", ligada_em: agora(30 * DIA), credito: false };
  e.tabelas = {
    perfis: [{ id: LOJA, tipo: "empresa", nome: BASE.nome, telefone: celular(0), cidade, uf, endereco, veiculo: null, placa: null, online: false, situacao: "aprovado" }],
    lojas: [{
      ...LOJA_NOVA, id: LOJA, slug: BASE.nome.toLowerCase().replaceAll("ç", "c").replaceAll("í", "i").replaceAll(" ", "-"), descricao: BASE.descricao, categoria: BASE.categoria,
      taxa_centavos: BASE.taxa_centavos, minimo_centavos: BASE.minimo_centavos, bairros: BASE.bairros, horarios: BASE.horarios, logo: BASE.logo, cor: BASE.cor,
      chave_pix: "demonstracao@izifood.app", retirada: true, no_local: true, mesas: 10, fidelidade_pedidos: BASE.fidelidade!.pedidos, fidelidade_porcento: BASE.fidelidade!.porcento,
      meio_secoes: BASE.meio_secoes, meio_preco: BASE.meio_preco, aberta: true,
    }],
    produtos: produtos.map((p, i) => ({ ...p, loja_id: LOJA, disponivel: true, criado_em: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() })),
    pedidos: [], avisos: [], contas: [],
    cupons: [{ ...CUPOM_NOVO, id: "cupom-1", loja_id: LOJA, codigo: "BEMVINDO10", tipo: "porcento", valor: 10, minimo_centavos: 3000, um_por_cliente: true, usos: 23, criado_em: agora(20 * DIA) }],
    equipe: [
      { usuario_id: DONO, empresa_id: LOJA, nome: "Você", papel: "dono", criado_em: agora(60 * DIA) },
      { usuario_id: "carla", empresa_id: LOJA, nome: "Carla Moura", papel: "atendente", criado_em: agora(30 * DIA) },
    ],
  };
  const pago = (atras: number) => ({ pagamento: "pix" as const, pix_informado_em: agora(atras), pix_confirmado_em: agora(atras), pix_automatico: true });
  const encerrado = (atras: number, dados: Partial<Omit<PedidoGuardado, "cliente">>, cliente: Partial<Pedido["cliente"]> = {}) => pedidoQualquer(e, sortear, {
    status: "entregue", pronto: true, criado_em: agora(atras + 42 * MINUTO), confirmado_em: agora(atras + 40 * MINUTO), atualizado_em: agora(atras), ...dados,
  }, cliente);
  encerrado(180 * MINUTO, { ...pago(215 * MINUTO), ...ENTREGADOR, avaliado_em: agora(150 * MINUTO), comentario: COMENTARIOS[0] }, { nota: 5 });
  encerrado(140 * MINUTO, { pagamento: "cartao", origem: "balcao", retirada: true, pago_em: agora(140 * MINUTO) }, { nome: "Mesa 2", telefone: null });
  encerrado(95 * MINUTO, { ...pago(130 * MINUTO), ...ENTREGADOR, avaliado_em: agora(70 * MINUTO), comentario: COMENTARIOS[1] }, { nota: 5 });
  encerrado(60 * MINUTO, { pagamento: "cartao", ...ENTREGADOR });
  encerrado(35 * MINUTO, { ...pago(70 * MINUTO), retirada: true });
  pedidoQualquer(e, sortear, { ...pago(30 * MINUTO), ...ENTREGADOR, status: "coletado", pronto: true, criado_em: agora(34 * MINUTO), confirmado_em: agora(32 * MINUTO), atualizado_em: agora(5 * MINUTO) });
  pedidoQualquer(e, sortear, { ...pago(11 * MINUTO), criado_em: agora(14 * MINUTO), confirmado_em: agora(12 * MINUTO), atualizado_em: agora(11 * MINUTO) });
  pedidoQualquer(e, sortear, { origem: "balcao", retirada: true, pagamento: "dinheiro", criado_em: agora(6 * MINUTO), confirmado_em: agora(6 * MINUTO) }, { nome: "Mesa 5", telefone: null, troco_centavos: null });
  avisarNovo(e, pedidoQualquer(e, sortear, { pagamento: "dinheiro", criado_em: agora(MINUTO) }));
  return e;
}

const LOJA_NOVA: Omit<Loja, "id" | "slug"> = {
  descricao: null, categoria: "Lanches", taxa_centavos: 500, minimo_centavos: 0, bairros: [], cidades: [], horarios: null, chave_pix: null, logo: null, cor: null,
  retirada: false, no_local: false, mesas: null, entrega_propria: false, agenda: false, fidelidade_pedidos: null, fidelidade_porcento: null, meio_secoes: [], meio_preco: "media", destaques_modo: "auto", destaques: [], destaques_nome: "Destaques", oferta_modo: "auto", oferta: [], oferta_titulo: "Que tal levar também?", aberta: false, pausada_ate: null,
};
const CUPOM_NOVO = { minimo_centavos: 0, um_por_cliente: true, limite: null, valido_ate: null, ativo: true, usos: 0, vale: true };
const NOVOS: Record<string, () => Linha> = {
  lojas: () => ({ ...LOJA_NOVA }),
  produtos: () => ({ id: crypto.randomUUID(), descricao: null, foto: null, tamanhos: [], adicionais: [], combo: [], disponivel: true }),
  cupons: () => ({ ...CUPOM_NOVO, id: crypto.randomUUID() }),
};

class Recusado extends Error {
  codigo: string;
  constructor(mensagem: string, codigo = "P0001") {
    super(mensagem);
    this.codigo = codigo;
  }
}

/** Faz o que já estava na hora de acontecer. */
function andar(e: EstadoDemo) {
  const vencidos = e.passos.filter((p) => p.em <= Date.now()).sort((a, b) => a.em - b.em);
  if (!vencidos.length) return;
  e.passos = e.passos.filter((p) => !vencidos.includes(p));
  for (const { pedido, acao, em } of vencidos) {
    const p = (e.tabelas.pedidos as unknown as PedidoGuardado[]).find((x) => x.id === pedido);
    if (!p?.cliente) continue;
    const quando = new Date(em).toISOString();
    const muda = (de: Pedido["status"], para: Pedido["status"], extra: Partial<Pedido> = {}) => {
      if (p.status !== de) return false;
      Object.assign(p, { status: para, atualizado_em: quando }, extra);
      return true;
    };
    const { nome } = p.cliente;
    if (acao === "concordar" && p.mudanca_aceita === false && p.status !== "cancelado") {
      p.mudanca_aceita = true;
      avisar(e, p, "mudanca", `Pedido nº ${p.numero}: pode seguir`, `${nome} aceitou ficar sem ${p.tirados}.`, quando);
    }
    if (acao === "pagar" && !p.pix_confirmado_em && p.status !== "cancelado") {
      p.pix_informado_em = quando;
      prometer(p, em);
      if (e.mercadoPago) Object.assign(p, { pix_confirmado_em: quando, pix_automatico: true, ...(p.origem === "balcao" && { pago_em: quando, pagamento: "pix" }) });
      if (p.origem !== "balcao") avisar(e, p, "pagamento", e.mercadoPago ? "Pix recebido" : "O cliente avisou que pagou", `Pedido nº ${p.numero}: ${reais(p.cliente.valor_centavos)}, de ${nome}.`, quando);
    }
    if (acao === "aceitar" && muda("buscando", "aceito", ENTREGADOR)) avisar(e, p, "aceito", "Entregador a caminho", `Beto Silva vem buscar o pedido nº ${p.numero}.`, quando);
    if (acao === "chegar" && muda("aceito", "na_loja")) avisar(e, p, "na_loja", "O entregador chegou", `Beto Silva está aí para pegar o pedido nº ${p.numero}.`, quando);
    if (acao === "pegar") muda("na_loja", "coletado", { troco_da_loja: p.cliente.troco_centavos ? true : null });
    if (acao === "entregar" && muda("coletado", "entregue")) {
      const { valor_centavos: valor, troco_centavos: troco } = p.cliente;
      if (p.pagamento === "dinheiro") p.devolver_centavos = Math.max(troco ?? 0, valor) - p.taxa_centavos;
      avisar(e, p, "entregue", "Pedido entregue", `Beto Silva entregou o pedido nº ${p.numero} para ${nome}.`, quando);
    }
    if (acao === "devolver" && p.devolver_centavos && !p.acertado_em) {
      p.devolvido_em = quando;
      avisar(e, p, "acerto", "Dinheiro devolvido", `Beto Silva disse que devolveu ${reais(p.devolver_centavos)}. Confira e confirme.`, quando);
    }
    if (acao === "avaliar" && p.status === "entregue") {
      Object.assign(p, { avaliado_em: quando, comentario: COMENTARIOS[p.numero % COMENTARIOS.length], atualizado_em: quando });
      p.cliente.nota = 5;
    }
  }
}

/** De 5 em 5 minutos, para cima, como no servidor de verdade. */
const horaRedonda = (ms: number) => new Date(Math.ceil(ms / (5 * MINUTO)) * 5 * MINUTO).toISOString();
function prometer(p: Pedido, desde = Date.now()) {
  if (p.previsao_minutos && !p.previsto_para) p.previsto_para = horaRedonda(desde + p.previsao_minutos * MINUTO);
}
const pausada = (l: Linha) => Boolean(l.pausada_ate && Date.parse(String(l.pausada_ate)) > Date.now());

const marcarPassos = (e: EstadoDemo, pedido: string, passos: [segundos: number, acao: string][]) =>
  e.passos.push(...passos.map(([s, acao]) => ({ em: Date.now() + s * SEGUNDO, pedido, acao })));

/** O que foi vendido, com o que já passou e o que acabou de ser entregue aqui. */
function vendas(e: EstadoDemo, empresa: unknown): Venda[] {
  const daqui = (e.tabelas.pedidos as unknown as PedidoGuardado[]).filter((p) => p.status === "entregue" && p.empresa_id === empresa).map((p) => ({
    numero: p.numero, quando: new Date(p.criado_em), origem: p.origem, retirada: p.retirada, pagamento: p.pagamento,
    total: p.cliente!.valor_centavos, taxa: p.taxa_centavos, desconto: p.cliente!.desconto_centavos, linhas: p.linhas ?? [],
  }));
  return empresa === LOJA ? [...PASSADO, ...daqui] : daqui;
}
const soma = (lista: Venda[]) => lista.reduce((s, v) => s + v.total, 0);
const data = (d: Date) => d.toLocaleDateString("sv");
const doMes = (lista: Venda[], mes: string) => lista.filter((v) => data(v.quando).startsWith(mes.slice(0, 7)));
const daLista = (v: Venda) => v.de?.fonte === "izifood";
const comissaoDe = (v: Venda, p: Precos) => (daLista(v) ? Math.round(((v.total - v.taxa) * p.comissao_bps) / 10_000) : 0);

function resumo(e: EstadoDemo, periodo: string, empresa: unknown) {
  const todas = vendas(e, empresa);
  const hoje = meiaNoite();
  const inicio = new Date(hoje);
  if (periodo === "semana") inicio.setDate(inicio.getDate() - 6);
  if (periodo === "mes") inicio.setDate(1);
  // O mesmo trecho de antes: semana passada ou mês passado, até esta hora.
  const antes = new Date(inicio);
  const fim = new Date();
  if (periodo === "mes") {
    antes.setMonth(antes.getMonth() - 1);
    fim.setMonth(fim.getMonth() - 1);
  } else {
    antes.setDate(antes.getDate() - 7);
    fim.setDate(fim.getDate() - 7);
  }
  const lista = todas.filter((v) => v.quando >= inicio);
  const dias = [];
  for (const d = new Date(inicio); d <= hoje; d.setDate(d.getDate() + 1)) {
    const doDia = lista.filter((v) => data(v.quando) === data(d));
    dias.push({ dia: data(d), total: soma(doDia), pedidos: doDia.length });
  }
  const produtos = new Map<string, { nome: string; quantidade: number; total: number }>();
  for (const l of lista.flatMap((v) => v.linhas)) {
    const p = produtos.get(l.nome) ?? { nome: l.nome, quantidade: 0, total: 0 };
    produtos.set(l.nome, { ...p, quantidade: p.quantidade + l.quantidade, total: p.total + l.total });
  }
  return {
    total: soma(lista), pedidos: lista.length, anterior: soma(todas.filter((v) => v.quando >= antes && v.quando <= fim)), dias,
    produtos: [...produtos.values()].sort((a, b) => b.quantidade - a.quantidade).slice(0, 5), a_mao: lista.filter((v) => !v.linhas.length).length,
  };
}

const somaCampanha = (lista: Venda[]) => ({
  visitas: lista.reduce((s, v) => s + v.de!.visitas, 0), pedidos: lista.length, total: soma(lista), novos: lista.filter((v) => v.novo).length,
});
function agrupar(lista: Venda[], por: (v: Venda) => string | undefined) {
  const grupos = new Map<string, Venda[]>();
  for (const v of lista) {
    const chave = por(v);
    if (chave) grupos.set(chave, [...(grupos.get(chave) ?? []), v]);
  }
  return [...grupos].map(([chave, vs]) => ({ chave, de: vs[0]!.de!, vs, ...somaCampanha(vs) })).sort((a, b) => b.total - a.total);
}
const porFonte = (lista: Venda[]) => agrupar(lista, (v) => `${v.de!.fonte} ${v.de!.pago ?? false}`)
  .map(({ de, visitas, pedidos, total, novos }) => ({ fonte: de.fonte, pago: de.pago ?? false, visitas, pedidos, total, novos }));
const campanhasDe = (e: EstadoDemo) => (e.tabelas.campanhas ??= CAMPANHAS());
const doCardapio = (e: EstadoDemo, empresa: unknown) => vendas(e, empresa).filter((v) => v.origem === "catalogo");

/** Como privado.campanhas_em. */
function campanhas(e: EstadoDemo, empresa: unknown, dias: number): ResumoCampanhas {
  const inicio = meiaNoite();
  inicio.setDate(inicio.getDate() - (dias - 1));
  const todas = doCardapio(e, empresa).filter((v) => v.quando >= inicio);
  const lista = todas.filter((v) => v.de);
  const { total, pedidos, novos } = somaCampanha(lista.filter((v) => v.de!.campanha));
  const feitas = new Map(agrupar(lista, (v) => v.de!.campanha).map((c) => [c.chave, c]));
  return {
    slug: String(e.tabelas.lojas!.find((l) => l.id === empresa)?.slug ?? ""), total: soma(todas), pedidos: todas.length, visitas: somaCampanha(lista).visitas,
    de_campanha: { total, pedidos, novos }, sem_origem: todas.length - lista.length, origens: porFonte(lista),
    campanhas: campanhasDe(e).map((c) => {
      const f = feitas.get(String(c.chave));
      return { chave: String(c.chave), nome: String(c.nome), da_loja: true, visitas: f?.visitas ?? 0, pedidos: f?.pedidos ?? 0, total: f?.total ?? 0, novos: f?.novos ?? 0,
        fontes: [...new Set(f?.vs.map((v) => v.de!.fonte))] };
    }).sort((a, b) => b.total - a.total),
  };
}

function campanha(e: EstadoDemo, empresa: unknown, chave: unknown): CampanhaInteira {
  const c = campanhasDe(e).find((x) => x.chave === chave);
  if (!c) throw new Recusado("Campanha não encontrada.");
  const lista = doCardapio(e, empresa).filter((v) => v.de?.campanha === chave);
  const itens = new Map<string, number>();
  for (const l of lista.flatMap((v) => v.linhas)) itens.set(l.nome, (itens.get(l.nome) ?? 0) + l.quantidade);
  return {
    chave: String(c.chave), nome: String(c.nome), gasto: c.gasto as number | null, desde: data(lista[0]?.quando ?? new Date()), ...somaCampanha(lista), termos: [],
    fontes: porFonte(lista), anuncios: agrupar(lista, (v) => v.de!.anuncio).map(({ chave: nome, visitas, pedidos, total }) => ({ nome, visitas, pedidos, total })),
    itens: [...itens].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([nome, quantidade]) => ({ nome, quantidade })),
    dias: Array.from({ length: 14 }, (_, i) => {
      const d = meiaNoite();
      d.setDate(d.getDate() - 13 + i);
      const doDia = lista.filter((v) => data(v.quando) === data(d));
      return { dia: data(d), total: soma(doDia), pedidos: doDia.length };
    }),
  };
}

/** As 4 semanas até ontem, como em privado.relatorio. */
function relatorio(e: EstadoDemo, empresa: unknown): RelatorioDaLoja {
  const ate = meiaNoite();
  const de = new Date(ate.getTime() - 28 * DIA);
  const lista = vendas(e, empresa).filter((v) => v.quando >= de && v.quando < ate);
  const contar = (n: number, de: (v: Venda) => number) => Array.from({ length: n }, (_, i) => lista.filter((v) => de(v) === i));
  const daLoja = empresa === LOJA;
  const sumiram = daLoja ? [["Bruna Castro", 7, 24], ["Otávio Pires", 5, 31], ["Lia Fontes", 3, 45]] as const : [];
  const todos = sumiram.map(([nome, pedidos, atras], i) => ({
    telefone: celular(60 + i), nome, pedidos, ultimo: agora(atras * DIA), preferido: VITRINE[i % VITRINE.length]!.nome,
  }));
  return {
    pedidos: lista.length, parados: [], parados_total: 0, clientes: Math.round(lista.length * 0.55), novos: Math.round(lista.length * 0.2),
    slug: String(e.tabelas.lojas!.find((l) => l.id === empresa)?.slug ?? ""),
    horas: contar(24, (v) => v.quando.getHours()).flatMap((l, hora) => (l.length ? [{ hora, pedidos: l.length }] : [])),
    dias: contar(7, (v) => v.quando.getDay()).map((l, dia) => ({ dia, pedidos: l.length, total: soma(l) })),
    sumidos: { total: daLoja ? 8 : 0, aceitaram: todos.length, lista: todos.filter((s) => !e.chamados.includes(s.telefone)) },
  };
}

/** Não lê a foto de verdade: devolve sempre estes, com um preço faltando para mostrar a conferência. */
async function lerFotos(p: Parametros): Promise<{ ligado: boolean } | { itens: ItemLido[] }> {
  if (p.acao === "status") return { ligado: true };
  await new Promise((pronto) => setTimeout(pronto, 2500));
  const item = (categoria: string, nome: string, preco_centavos: number | null, mais: Partial<ItemLido> = {}): ItemLido =>
    ({ nome, descricao: null, categoria, preco_centavos, tamanhos: [], adicionais: [], duvida: false, ...mais });
  return { itens: [
    item("Entradas", "Bolinho de queijo", 2490, { descricao: "10 unidades, com molho da casa." }),
    item("Entradas", "Batata rústica", null, { tamanhos: [{ nome: "Média", preco_centavos: 1890 }, { nome: "Grande", preco_centavos: 2890 }] }),
    item("Sobremesas da casa", "Pudim de leite", 1290),
    item("Sobremesas da casa", "Mousse de maracujá", null, { duvida: true }),
  ] };
}

/** O preço de hoje é o único dado de verdade, e o mesmo que o site mostra para todo mundo. */
let precos: Promise<Precos> | undefined;
async function pedirPrecos(url: URL, apikey: string): Promise<Precos> {
  const r = await fetch(new URL("/rest/v1/rpc/precos", url), { method: "POST", headers: { apikey, "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
  return r?.ok ? ((await r.json()) as Precos) : { mensalidade_centavos: 14990, comissao_bps: 800 };
}

type Parametros = Record<string, unknown>;
const FUNCOES: Record<string, (e: EstadoDemo, p: Parametros) => unknown> = {
  precos: () => precos,
  entrada_do_admin: () => null,
  fotos_de_quem_pediu: () => [],
  listar_fixos: () => [],
  entregadores_online: () => ({ fixos: 0, todos: 3 }),
  mercado_pago: (e, p) => (p.p_empresa_id === LOJA ? e.mercadoPago : null),
  whatsapp_da_loja: (e) => ({ pedido: e.whatsapp, conectado: null }),
  cupons_da_loja: (e, p) => e.tabelas.cupons!.filter((c) => c.loja_id === p.p_empresa_id).map((c) => ({ ...c, vale: c.ativo })).reverse(),
  ver_loja: (e, p) => {
    const l = e.tabelas.lojas!.find((x) => x.slug === p.p_slug);
    return { aberta: Boolean(l?.aberta && !pausada(l)), abre: null };
  },
  pausar_loja: (e, p) => {
    const pausada_ate = p.p_minutos ? agora(-Number(p.p_minutos) * MINUTO) : null;
    mudarLoja(e, p, { pausada_ate });
    return pausada_ate;
  },
  mais_pedidos_da_loja: (e, p) => maisPedidosDaDemo((e.tabelas.produtos as unknown as (Produto & { loja_id: string })[]).filter((x) => x.loja_id === p.p_empresa_id && x.disponivel)),
  resumo_vendas: (e, p) => resumo(e, String(p.p_periodo), p.p_empresa_id),
  relatorio_da_loja: (e, p) => relatorio(e, p.p_empresa_id),
  campanhas_da_loja: (e, p) => campanhas(e, p.p_empresa_id, Number(p.p_dias)),
  ver_campanha: (e, p) => campanha(e, p.p_empresa_id, p.p_chave),
  criar_campanha: (e, p) => {
    const nome = String(p.p_nome).trim();
    const chave = simples(nome).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (campanhasDe(e).some((c) => c.chave === chave)) throw new Recusado("Você já tem uma campanha com esse nome.");
    campanhasDe(e).push({ chave, nome, gasto: null });
    return chave;
  },
  ajustar_campanha: (e, p) => void Object.assign(campanhasDe(e).find((c) => c.chave === p.p_chave) ?? {}, { nome: p.p_nome, gasto: p.p_gasto_centavos || null }),
  tirar_campanha: (e, p) => void (e.tabelas.campanhas = campanhasDe(e).filter((c) => c.chave !== p.p_chave)),
  adicionar_produtos: (e, p) => {
    const itens = p.p_itens as Linha[];
    e.tabelas.produtos!.push(...itens.map((x, i) => ({ ...NOVOS.produtos!(), ...x, loja_id: p.p_empresa_id, criado_em: agora(-i) })));
    return itens.length;
  },
  chamei_cliente: (e, p) => void e.chamados.push(String(p.p_telefone)),
  planilha_vendas: async (e, p) => {
    const tabela = await precos!;
    return doMes(vendas(e, p.p_empresa_id), String(p.p_mes)).map((v) => ({
      numero: v.numero, quando: `${data(v.quando)}T${v.quando.toTimeString().slice(0, 5)}`, origem: v.origem, da_lista: daLista(v), retirada: v.retirada, pagamento: v.pagamento,
      total: v.total, taxa: v.taxa, desconto: v.desconto, comissao: comissaoDe(v, tabela),
    }));
  },
  avaliacoes_da_loja: (e, p) => {
    if (p.p_empresa_id !== LOJA) return { media: null, total: 0, ultimas: [] };
    const daqui = (e.tabelas.pedidos as unknown as PedidoGuardado[]).filter((x) => x.avaliado_em).sort((a, b) => b.avaliado_em!.localeCompare(a.avaliado_em!));
    return {
      ...BASE.avaliacao!, total: BASE.avaliacao!.total + daqui.length,
      ultimas: daqui.slice(0, 10).map((x) => ({ numero: x.numero, nota: x.cliente!.nota, nota_entrega: x.entregador_id ? 5 : null, comentario: x.comentario ?? null, avaliado_em: x.avaliado_em })),
    };
  },
  cobranca_da_loja: async (e, p) => {
    const tabela = await precos!;
    const todas = vendas(e, p.p_empresa_id).filter(daLista);
    const conta = (mes: string) => {
      const lista = doMes(todas, mes);
      return { pedidos: lista.length, vendas_centavos: lista.reduce((s, v) => s + v.total - v.taxa, 0), comissao_centavos: lista.reduce((s, v) => s + comissaoDe(v, tabela), 0) };
    };
    const passado = meiaNoite();
    passado.setDate(1);
    const este = data(passado);
    passado.setMonth(passado.getMonth() - 1);
    const mes = data(passado);
    const fechado = conta(mes);
    const fatura: Fatura = {
      id: "fatura-1", mes, ...fechado, mensalidade_centavos: tabela.mensalidade_centavos, whatsapp_centavos: 0, total_centavos: fechado.comissao_centavos + tabela.mensalidade_centavos,
      vence_em: `${este.slice(0, 8)}10`, informada_em: `${este}T12:00:00Z`, paga_em: `${este}T12:00:00Z`, vencida: false, anual_de: null, anual_ate: null,
    };
    return { mensalidade_centavos: tabela.mensalidade_centavos, comissao_bps: tabela.comissao_bps, gratis_ate: null, anual: null, anual_centavos: 0, cartao: null, mes: conta(este), em_atraso: false, pix: null, faturas: p.p_empresa_id === LOJA ? [fatura] : [] };
  },

  confirmar_pedido: (e, p) => {
    const x = achar(e, p);
    x.confirmado_em ??= agora();
    x.previsao_minutos = Number(p.p_minutos) || null;
    if (x.pagamento === "pix" && !x.pix_confirmado_em) marcarPassos(e, x.id, [[6, "pagar"]]);
    else prometer(x);
  },
  cancelar_pedido: (e, p) => {
    const x = achar(e, p);
    x.motivo = (p.p_motivo as Pedido["motivo"] | undefined) ?? null;
    encerrar(e, x, "cancelado");
  },
  avisar_atraso: (e, p) => {
    const x = achar(e, p);
    x.previsto_para = horaRedonda(Math.max(Date.parse(x.previsto_para!), Date.now()) + Number(p.p_minutos) * MINUTO);
  },
  tirar_itens: (e, p) => {
    const x = achar(e, p);
    const itens = p.p_itens as { id: number; quantidade: number }[];
    const saiu: string[] = [];
    let menos = 0;
    const linhas = (x.linhas ?? []).map((l, i) => {
      const fica = itens.find((m) => m.id === i)?.quantidade ?? l.quantidade;
      const cada = l.total / l.quantidade;
      if (fica < l.quantidade) saiu.push(`${l.quantidade - fica}x ${l.nome}`);
      if (fica < l.quantidade && p.p_esgotado) for (const produto of e.tabelas.produtos!) if (String(l.nome).startsWith(String(produto.nome)) && !(produto.combo as unknown[]).length) produto.disponivel = false;
      menos += (l.quantidade - fica) * cada;
      return { ...l, quantidade: fica, total: cada * fica };
    }).filter((l) => l.quantidade);
    const { cliente } = x;
    cliente!.valor_centavos -= menos;
    cliente!.itens = linhas.map((l) => `${l.quantidade}x ${l.nome}`).join("\n");
    Object.assign(x, { linhas, total_centavos: cliente!.valor_centavos, tirados: [x.tirados, ...saiu].filter(Boolean).join(", "), mudanca_aceita: false });
    if (x.pix_confirmado_em) Object.assign(x, { devolucao_centavos: (x.devolucao_centavos ?? 0) + menos, devolucao_pela_loja: !x.pix_automatico });
    marcarPassos(e, x.id, [[7, "concordar"]]);
    return cliente!.valor_centavos;
  },
  confirmar_pix: (e, p) => {
    const x = achar(e, p);
    x.pix_confirmado_em = agora();
    prometer(x);
  },
  preparar_agora: (e, p) => void Object.assign(achar(e, p), { lembrado_em: agora() }),
  marcar_pronto: (e, p) => void Object.assign(achar(e, p), { pronto: true }),
  chamar_entregador: (e, p) => chamarEntregador(e, achar(e, p)),
  sair_para_entrega: (e, p) => {
    const x = achar(e, p);
    e.passos = e.passos.filter((passo) => passo.pedido !== x.id);
    Object.assign(x, { status: "coletado", pronto: true, entrega_propria: true, atualizado_em: agora() });
  },
  trocar_entregador: (e, p) => {
    const x = achar(e, p);
    e.passos = e.passos.filter((passo) => passo.pedido !== x.id);
    Object.assign(x, { entregador_id: null, entregador_nome: null, entregador_telefone: null, entregador_veiculo: null, entregador_placa: null, entregador_nota: null });
    chamarEntregador(e, x);
  },
  bloquear_cliente: (e, p) => {
    const { cliente } = (e.tabelas.pedidos as unknown as PedidoGuardado[]).find((x) => x.id === p.p_id)!;
    const lista = (e.tabelas.bloqueados ??= []);
    if (!lista.some((b) => b.telefone === cliente!.telefone)) lista.unshift({ telefone: cliente!.telefone, nome: cliente!.nome, criado_em: agora() });
  },
  desbloquear_cliente: (e, p) => void (e.tabelas.bloqueados = (e.tabelas.bloqueados ?? []).filter((b) => b.telefone !== p.p_telefone)),
  clientes_bloqueados: (e) => e.tabelas.bloqueados ?? [],
  encerrar_entrega: (e, p) => encerrar(e, achar(e, p), p.p_entregue ? "entregue" : "nao_entregue"),
  entregar_no_balcao: (e, p) => {
    const x = achar(e, p);
    if (x.origem === "balcao") Object.assign(x, { pago_em: x.pago_em ?? agora(), pagamento: p.p_pagamento ?? x.pagamento });
    encerrar(e, x, "entregue");
  },
  // Endereços de mentira, sempre no mesmo lugar para a mesma pessoa, a até uns 3 km da loja.
  pontos_da_rota: (e, p) => ({
    loja: [-21.13, -42.366],
    paradas: Object.fromEntries((p.p_ids as string[]).map((id) => {
      const x = achar(e, { p_id: id });
      const perto = sorteio(x.destino_bairro);
      const casa = sorteio(x.cliente?.nome ?? id);
      const eixo = () => (perto(400) - 200) / 10_000 + (casa(60) - 30) / 10_000;
      return [id, { ponto: [-21.13 + eixo(), -42.366 + eixo()], certo: true }];
    })),
  }),
  sair_em_grupo: (e, p) => {
    const saida = crypto.randomUUID();
    const { loja, paradas } = FUNCOES.pontos_da_rota!(e, p) as { loja: Ponto; paradas: Record<string, { ponto: Ponto }> };
    const chega = previsoes(loja, (p.p_ids as string[]).map((id) => ({ id, bairro: "", espera: 0, ponto: paradas[id]!.ponto })));
    let parada = 0;
    for (const id of p.p_ids as string[]) {
      const x = achar(e, { p_id: id });
      e.passos = e.passos.filter((passo) => passo.pedido !== x.id);
      Object.assign(x, { status: "coletado", pronto: true, entrega_propria: true, levado_por: String(p.p_quem ?? "").trim() || null, saida, chega_em: new Date(Math.ceil((Date.now() + chega[parada]! * 60_000) / 300_000) * 300_000).toISOString(), parada: ++parada, atualizado_em: agora() });
    }
    return [];
  },
  chamar_em_grupo: (e, p) => {
    for (const id of p.p_ids as string[]) chamarEntregador(e, achar(e, { p_id: id }));
    return [];
  },
  dar_baixa: (e, p) => {
    for (const id of p.p_ids as string[]) {
      const x = achar(e, { p_id: id });
      if (x.origem === "balcao") Object.assign(x, { pago_em: x.pago_em ?? agora(), pagamento: x.pago_em ? x.pagamento : p.p_pagamento });
      if (!x.entregador_id && !x.retirada) Object.assign(x, { entrega_propria: true, pronto: true });
      encerrar(e, x, "entregue");
    }
    return [];
  },
  recebi_dinheiro: (e, p) => acertar(e, p, { acertado_em: agora() }),
  nao_recebi_dinheiro: (e, p) => acertar(e, p, { contestado_em: agora() }),
  vender_no_balcao: (e, p) => {
    const { linhas, subtotal, texto } = somar(p.p_itens as ItemSacola[], cardapio(e, p.p_empresa_id));
    return novoPedido(e, {
      id: String(p.p_id), empresa_id: String(p.p_empresa_id), origem: "balcao", retirada: true, destino_bairro: "Balcão", confirmado_em: agora(), linhas,
      pagamento: (p.p_pagamento as Pagamento | null) ?? "dinheiro", pago_em: p.p_pagamento ? agora() : null, status: p.p_entregue ? "entregue" : "recebido", pronto: Boolean(p.p_entregue),
      cliente: { nome: String(p.p_nome ?? "Balcão"), itens: texto, valor_centavos: subtotal },
    }).numero;
  },
  criar_pedido: (e, p) => {
    const lista = p.p_lista as ItemSacola[] | null;
    const feito = lista && somar(lista, cardapio(e, p.p_empresa_id));
    const taxa = Number(p.p_taxa_centavos ?? 0);
    const x = novoPedido(e, {
      empresa_id: String(p.p_empresa_id), origem: "manual", confirmado_em: agora(), retirada: Boolean(p.p_retirada), entrega_propria: Boolean(p.p_entrega_propria), so_fixos: Boolean(p.p_so_fixos),
      destino_bairro: String(p.p_cliente_bairro || "Retirada"), taxa_centavos: taxa, pagamento: p.p_pagamento as Pagamento, linhas: feito?.linhas,
      cliente: {
        nome: String(p.p_cliente_nome), telefone: (p.p_cliente_telefone as string | null) ?? null, complemento: (p.p_cliente_complemento as string) || null,
        endereco: p.p_retirada ? null : [p.p_cliente_endereco, p.p_cliente_bairro].filter(Boolean).join(", "), itens: feito?.texto ?? String(p.p_itens),
        valor_centavos: feito ? feito.subtotal + taxa : Number(p.p_valor_centavos), troco_centavos: (p.p_troco_centavos as number | null) ?? null, observacao: (p.p_observacao as string) || null,
      },
    });
    if (p.p_chamar_agora) chamarEntregador(e, x);
    return x.id;
  },

  salvar_fidelidade: (e, p) => mudarLoja(e, p, { fidelidade_pedidos: p.p_pedidos, fidelidade_porcento: p.p_porcento }),
  ligar_credito: (e, p) => void Object.assign(e.mercadoPago ?? {}, { credito: p.p_ligar }),
  desligar_mercado_pago: (e) => void (e.mercadoPago = null),
  salvar_whatsapp: (e, p) => void (e.whatsapp = p.p_numero ? { numero: String(p.p_numero), avisos: p.p_avisos as string[], passa_das_gratis: Boolean(p.p_passa_das_gratis) } : null),
  mudar_papel: (e, p) => void Object.assign(e.tabelas.equipe!.find((m) => m.usuario_id === p.p_usuario_id) ?? {}, { papel: p.p_papel }),
  remover_da_equipe: (e, p) => void (e.tabelas.equipe = e.tabelas.equipe!.filter((m) => m.usuario_id !== p.p_usuario_id)),
  criar_convite: () => {
    throw new Recusado("Na demonstração o convite não é criado. Na sua loja, o link aparece aqui para você mandar.");
  },
  criar_empresa: (e, p) => {
    const nova = { ...e.tabelas.perfis![0]!, id: crypto.randomUUID(), nome: p.p_nome, telefone: p.p_telefone, endereco: p.p_endereco, cidade: p.p_cidade, uf: p.p_uf };
    e.tabelas.perfis!.push(nova);
    return nova;
  },

  /** Só existem aqui: os botões da faixa da demonstração. */
  demo_chegar_pedido: (e) => {
    if (!e.tabelas.lojas![0]!.aberta) throw new Recusado("Abra a loja para receber pedidos.");
    if (pausada(e.tabelas.lojas![0]!)) throw new Recusado("A loja está em pausa. Toque nela para voltar a receber.");
    const sortear = sorteio(crypto.randomUUID());
    avisarNovo(e, pedidoQualquer(e, sortear, { pagamento: (["pix", "dinheiro", "cartao"] as const)[sortear(3)]!, retirada: !sortear(5) }));
  },
  demo_recomecar: (e) => void Object.assign(e, comecar()),
};

function achar(e: EstadoDemo, { p_id }: Parametros) {
  const pedido = (e.tabelas.pedidos as unknown as PedidoGuardado[]).find((x) => x.id === p_id);
  if (!pedido || ["entregue", "nao_entregue", "cancelado"].includes(pedido.status)) throw new Recusado("Este pedido já mudou. Confira a lista.");
  pedido.atualizado_em = agora();
  return pedido;
}
function encerrar(e: EstadoDemo, p: PedidoGuardado, status: Pedido["status"]) {
  e.passos = e.passos.filter((passo) => passo.pedido !== p.id);
  p.status = status;
  if (status === "entregue" && p.origem === "catalogo") marcarPassos(e, p.id, [[12, "avaliar"]]);
}
function chamarEntregador(e: EstadoDemo, p: PedidoGuardado) {
  Object.assign(p, { status: "buscando", pronto: true, entrega_propria: false });
  marcarPassos(e, p.id, [[5, "aceitar"], [13, "chegar"], [19, "pegar"], [31, "entregar"], [39, "devolver"], ...(p.origem === "catalogo" ? [[45, "avaliar"] as [number, string]] : [])]);
}
function acertar(e: EstadoDemo, { p_ids }: Parametros, mudancas: Partial<Pedido>) {
  for (const p of e.tabelas.pedidos!) if ((p_ids as string[]).includes(String(p.id))) Object.assign(p, mudancas);
}
const mudarLoja = (e: EstadoDemo, { p_empresa_id }: Parametros, mudancas: Linha) => void Object.assign(e.tabelas.lojas!.find((l) => l.id === p_empresa_id) ?? {}, mudancas);
const cardapio = (e: EstadoDemo, empresa: unknown) => new Map(comPartes(
  (e.tabelas.produtos as unknown as (Produto & { loja_id: string })[]).filter((p) => p.loja_id === empresa && p.disponivel),
  e.tabelas.lojas!.find((l) => l.id === empresa) as unknown as Loja,
).map((p) => [p.id, p]));

/** O Mercado Pago de mentira. O código não é um Pix: ninguém consegue pagar por engano. */
function pagamento(e: EstadoDemo, corpo: Parametros) {
  if (corpo.acao === "estado") return { disponivel: true };
  if (corpo.acao === "ligar") {
    e.mercadoPago = { conta: "0000", ligada_em: agora(), credito: false };
    return { url: window.location.href };
  }
  const p = corpo.acao === "cobrar" && (e.tabelas.pedidos as unknown as PedidoGuardado[]).find((x) => x.id === corpo.pedido);
  if (!p) throw new Recusado("Isso não funciona na demonstração.");
  if (p.pago_em) return { situacao: "paga" };
  if (!e.passos.some((x) => x.pedido === p.id)) marcarPassos(e, p.id, [[5, "pagar"]]);
  return { situacao: "esperando", codigo: "Demonstração do iziFood. Este código não cobra nada." };
}

/** Lê os filtros que o painel usa, do jeito que o Supabase escreve no endereço: eq, is, in e not. */
function filtro(busca: URLSearchParams) {
  const testes = [...busca].filter(([campo]) => !["select", "order", "limit", "columns"].includes(campo)).map(([campo, regra]) => {
    const [, nao, operador, valor = ""] = /^(not\.)?(\w+)\.(.*)$/s.exec(regra) ?? [];
    const lista = operador === "in" ? valor.slice(1, -1).split(",").map((v) => v.replace(/^"|"$/g, "")) : [];
    return (l: Linha) => {
      const tem = l[campo] ?? null;
      const passa = operador === "is" ? String(tem) === valor : operador === "in" ? lista.includes(String(tem)) : String(tem) === valor;
      return passa !== Boolean(nao);
    };
  });
  return (l: Linha) => testes.every((t) => t(l));
}

function tabela(e: EstadoDemo, nome: string, metodo: string, busca: URLSearchParams, corpo: unknown): Linha[] {
  // Os itens separados não são guardados à parte: saem do pedido.
  if (nome === "pedido_itens") {
    const pedido = (e.tabelas.pedidos as unknown as PedidoGuardado[]).find((p) => `eq.${p.id}` === busca.get("pedido_id"));
    return (pedido?.linhas ?? []).map((l, id) => ({ id, nome: l.nome, opcoes: null, observacao: null, quantidade: l.quantidade, preco_centavos: l.total / l.quantidade }));
  }
  const linhas = (e.tabelas[nome] ??= []);
  if (metodo === "POST") {
    const novas = (Array.isArray(corpo) ? corpo : [corpo]).map((l: Linha) => ({ ...NOVOS[nome]?.(), criado_em: agora(), ...l }));
    if (nome === "cupons" && linhas.some((c) => novas.some((n) => (n as Linha).codigo === c.codigo && (n as Linha).loja_id === c.loja_id))) throw new Recusado("duplicado", "23505");
    if (nome === "lojas" && linhas.some((l) => novas.some((n) => (n as Linha).slug === l.slug))) throw new Recusado("duplicado", "23505");
    linhas.push(...novas);
    return novas;
  }
  const serve = filtro(busca);
  const achadas = linhas.filter(serve);
  if (metodo === "PATCH") for (const l of achadas) Object.assign(l, corpo, nome === "lojas" && "aberta" in (corpo as Linha) && { pausada_ate: null });
  if (metodo === "DELETE") e.tabelas[nome] = linhas.filter((l) => !serve(l));
  const [campo, sentido] = (busca.get("order") ?? "").split(".");
  if (campo) achadas.sort((a, b) => (a[campo]! < b[campo]! ? -1 : a[campo]! > b[campo]! ? 1 : 0) * (sentido === "desc" ? -1 : 1));
  return achadas.slice(0, Number(busca.get("limit") ?? Infinity));
}

let proximo: ReturnType<typeof setTimeout> | undefined;
/** Abre o estado, faz o que estava na hora e guarda. Tudo de uma vez, para duas chamadas não se atropelarem. */
function comEstado<T>(acao: (e: EstadoDemo) => T): T {
  const e = lerEstado(TIPO) ?? comecar();
  for (const p of pegarPedidos(TIPO)) {
    let linhas: Venda["linhas"] | undefined;
    try {
      linhas = somar(p.itens, cardapio(e, LOJA)).linhas;
    } catch { /* o cardápio mudou depois do pedido: vale o texto */ }
    avisarNovo(e, novoPedido(e, {
      id: p.id, criado_em: p.quando, retirada: p.retirada, no_local: p.no_local, mesa: p.mesa, destino_bairro: p.no_local ? "No local" : p.retirada ? "Retirada" : p.bairro, taxa_centavos: p.taxa, pagamento: p.pagamento, linhas,
      ...(p.pagamento === "pix" && e.mercadoPago && { pix_informado_em: p.quando, pix_confirmado_em: p.quando, pix_automatico: true }),
      cliente: {
        nome: p.nome, telefone: p.telefone, endereco: p.endereco && [p.endereco, p.bairro].filter(Boolean).join(", "), complemento: p.complemento, itens: p.texto,
        valor_centavos: p.total, troco_centavos: p.troco,
      },
    }));
  }
  andar(e);
  try {
    return acao(e);
  } finally {
    if (mudouOEstado(TIPO, e)) gravarEstado(TIPO, e);
    clearTimeout(proximo);
    const em = Math.min(...e.passos.map((p) => p.em));
    if (em < Infinity) proximo = setTimeout(() => window.dispatchEvent(new Event("demonstracao")), Math.max(0, em - Date.now()) + 50);
  }
}

export async function responder(entrada: RequestInfo | URL, opcoes: RequestInit = {}): Promise<Response> {
  const url = new URL(entrada instanceof Request ? entrada.url : entrada);
  const metodo = opcoes.method ?? "GET";
  const cabecalhos = new Headers(opcoes.headers);
  precos ??= pedirPrecos(url, cabecalhos.get("apikey") ?? "");
  const responda = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo ?? null), { status, headers: { "Content-Type": "application/json" } });
  const corpo: unknown = typeof opcoes.body === "string" && opcoes.body ? JSON.parse(opcoes.body) : {};
  const [, area, , ...resto] = url.pathname.split("/");
  try {
    if (area === "functions") {
      if (resto[0] === "ler-cardapio") return responda(await lerFotos(corpo as Parametros));
      if (resto[0] === "whatsapp") return responda({ ligado: false });
      if (resto[0] !== "pix") throw new Recusado("Isso não funciona na demonstração.");
      return responda(comEstado((e) => pagamento(e, corpo as Parametros)));
    }
    if (area === "storage") return responda([]);
    if (area !== "rest") throw new Recusado("Isso não funciona na demonstração.");
    if (resto[0] === "rpc") {
      const funcao = FUNCOES[resto[1]!];
      if (!funcao) throw new Recusado("Isso não funciona na demonstração.");
      return responda(await comEstado((e) => funcao(e, corpo as Parametros)));
    }
    const linhas = comEstado((e) => tabela(e, resto[0]!, metodo, url.searchParams, corpo));
    if (!cabecalhos.get("Accept")?.includes("pgrst.object")) return responda(linhas, metodo === "POST" ? 201 : 200);
    return linhas[0] ? responda(linhas[0]) : responda({ code: "PGRST116", message: "vazio", details: "", hint: "" }, 406);
  } catch (erro) {
    if (!(erro instanceof Recusado)) throw erro;
    return responda({ erro: erro.message, message: erro.message, code: erro.codigo, details: "", hint: "" }, 400);
  }
}
