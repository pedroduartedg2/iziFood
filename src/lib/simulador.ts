/** Os números que a loja mexe no simulador. Dinheiro em reais, taxas em porcento. */
export interface Cenario {
  /** nada: ainda não faz entrega. */
  hoje: "whatsapp" | "app" | "nada";
  /** Por mês. */
  pedidos: number;
  /** Só os produtos, sem a entrega. */
  valor: number;
  /** Comissão mais taxas do aplicativo que a loja usa. */
  taxa: number;
  /** De cada 100 pedidos de hoje, quantos passam a vir pelo link. */
  passam: number;
  /** Pedidos a mais por mês. */
  novos: number;
  /** De cada 100 desses, quantos acham a loja na lista do iziFood. Visita guardada antes disso não tem. */
  lista?: number;
  /** Ingrediente e embalagem, de cada 100 vendidos. */
  custo: number;
}
export interface Tabela { mensalidade_centavos: number; comissao_bps: number; dias_gratis: number }

/** O chute de quem nunca vendeu por aqui: 1 em cada 4. */
export const LISTA = 25;
export const CENARIO: Cenario = { hoje: "whatsapp", pedidos: 300, valor: 45, taxa: 15, passam: 50, novos: 40, lista: LISTA, custo: 40 };
export const HOJE = [["whatsapp", "Pelo WhatsApp"], ["app", "Por aplicativo"], ["nada", "Ainda não entrego"]] as const;
export const MOVIMENTOS: [string, number][] = [["Começando", 100], ["Movimento bom", 300], ["Casa cheia", 800]];
/** Ler, responder, anotar e conferir o Pix de um pedido por conversa. */
export const MINUTOS_POR_CONVERSA = 5;

/** Pelo link da loja não tem comissão, só nos pedidos novos que vêm da lista. A conta por mês, em centavos. Pedidos que faltam para se pagar: null quando não há como. */
export function simular(c: Cenario, t: Tabela) {
  const valor = c.valor * 100;
  const comissao = t.comissao_bps / 10000;
  const movidos = c.hoje === "nada" ? 0 : Math.round((c.pedidos * c.passam) / 100);

  if (c.hoje === "app") {
    const taxa = c.taxa / 100;
    const antes = c.pedidos * valor * taxa;
    const noApp = (c.pedidos - movidos) * valor * taxa;
    const porPedido = valor * taxa;
    return {
      movidos, antes, noApp, daLista: 0, comissao: 0, entra: 0, minutos: 0,
      ganho: antes - noApp - t.mensalidade_centavos,
      empata: porPedido > 0 ? Math.ceil(t.mensalidade_centavos / porPedido) : null,
    };
  }
  const entra = c.novos * valor * (1 - c.custo / 100);
  const daLista = Math.round((c.novos * (c.lista ?? LISTA)) / 100);
  const tira = daLista * valor * comissao;
  const porPedido = valor * (1 - c.custo / 100 - ((c.lista ?? LISTA) / 100) * comissao);
  return {
    movidos, antes: 0, noApp: 0, daLista, comissao: tira, entra,
    minutos: movidos * MINUTOS_POR_CONVERSA,
    ganho: entra - tira - t.mensalidade_centavos,
    empata: porPedido > 0 ? Math.ceil(t.mensalidade_centavos / porPedido) : null,
  };
}
