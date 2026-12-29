import { marcado, porVolta, quando, reais } from "./formato";
import { type Acompanhamento, MOTIVOS, ondeCome } from "./tipos";

/** Pix ou cartão no app: é hora de pagar, ao fechar o pedido ou depois que a loja aceita. */
export const faltaPagar = (p: Acompanhamento) =>
  (p.pagamento === "pix" || p.pagamento === "credito") && p.status === "recebido" && (p.confirmado || p.a_pagar) && !p.pix_confirmado;

/** Como a pessoa paga, em uma frase. */
export const comoPaga = (p: Acompanhamento) =>
  (p.pagamento === "pix" ? (p.pix_confirmado ? "Pago com Pix" : "Pagamento com Pix")
    : p.pagamento === "credito" ? (p.reservado ? (p.status === "cancelado" ? "Cartão no app, não cobrado" : "Cartão no app, aprovado") : p.pix_confirmado ? "Pago com cartão no app" : "Pagamento com cartão no app")
    : `Pagar na ${p.retirada ? "loja" : "entrega"} com ${p.pagamento === "dinheiro" ? "dinheiro" : "cartão"}`)
  + (p.troco_centavos ? `, troco para ${reais(p.troco_centavos)}` : "");

/** O pedido escrito para o WhatsApp da loja. Vai sem o link: quem tem o link pode cancelar o pedido. */
export const resumoDoPedido = (p: Acompanhamento) => [
  `Olá! Fiz o pedido nº ${p.numero} pelo iziFood.`,
  "",
  ...p.itens.map((i) => `${i.quantidade}x ${[i.nome, i.opcoes, i.observacao].filter(Boolean).join(" - ")}`),
  "",
  p.no_local ? (p.mesa ? `Estou na mesa ${p.mesa}` : "Vou comer no local") : p.retirada ? "Vou buscar na loja" : `Entrega: ${p.taxa_centavos ? reais(p.taxa_centavos) : "grátis"}`,
  ...(p.agendado_para ? [`Para ${marcado(p.agendado_para)}`] : []),
  `*Total: ${reais(p.total_centavos)}*`,
  comoPaga(p),
].join("\n");

/** Quando chega, ou quando dá para buscar. null: a loja não prometeu, ou não faz mais falta saber. */
export function previsao(p: Acompanhamento): { texto: string; passou: boolean } | null {
  // Já na rua, vale a conta do caminho, e não a promessa feita no aceite.
  const caminho = p.status === "coletado" && !p.chegou && porVolta(p.chega_em);
  if (caminho) return { texto: caminho, passou: false };
  if (!p.previsto_para || p.chegou || (p.retirada && p.pronto) || ["entregue", "nao_entregue", "cancelado"].includes(p.status)) return null;
  const hora = quando(p.previsto_para);
  if (Date.parse(p.previsto_para) > Date.now()) return { texto: p.retirada ? `Fica pronto até ${hora}` : `Chega até ${hora}`, passou: false };
  return { texto: `Era para ${p.retirada ? "ficar pronto" : "chegar"} até ${hora}. Está demorando mais que o previsto.`, passou: true };
}

/** O dinheiro que volta quando a loja tira um item já pago. */
export const oQueVolta = (p: Acompanhamento) => !p.devolucao_centavos ? ""
  : p.devolucao_pela_loja ? `A loja devolve ${reais(p.devolucao_centavos)} para você.`
  : `${reais(p.devolucao_centavos)} ${p.pagamento === "credito" ? "voltam sozinhos para o seu cartão. O banco pode levar até duas faturas para mostrar." : "voltam sozinhos para a sua conta."}`;

/** O que o cliente lê em cada momento. */
export function mensagem(p: Acompanhamento): { titulo: string; texto: string } {
  const { titulo, texto } = momento(p);
  const porque = p.status === "cancelado" && p.motivo ? MOTIVOS[p.motivo].cliente : "";
  return { titulo: porque && !p.confirmado ? "A loja não pôde aceitar" : titulo, texto: porque ? `${porque} ${texto}` : texto };
}

function momento(p: Acompanhamento): { titulo: string; texto: string } {
  const entregador = p.entregador_nome || (p.entrega_propria ? p.loja_nome : "O entregador");
  const cartao = p.pagamento === "credito";
  const ate = p.ate && quando(p.ate);
  const liberado = "Nada foi cobrado. O valor reservado no cartão é liberado pelo seu banco em alguns dias.";
  if (p.a_pagar && faltaPagar(p)) {
    const prazo = ate ? ` Pague até ${ate}.` : "";
    return cartao
      ? { titulo: "Falta colocar o cartão", texto: `${p.loja_nome} recebe seu pedido assim que o cartão for aprovado.${prazo}` }
      : { titulo: "Falta pagar o Pix", texto: `${p.loja_nome} recebe seu pedido assim que o Pix cair.${prazo}` };
  }
  if (faltaPagar(p)) {
    const demora = p.previsao_minutos ? ` ${p.retirada ? "Fica pronto" : "Chega"} em até ${p.previsao_minutos} minutos depois de pago.` : "";
    const prazo = `${demora}${ate ? ` Pague até ${ate}, senão o pedido é cancelado.` : ""}`;
    if (cartao) return { titulo: "Pedido aceito, falta pagar", texto: `Assim que o cartão for aprovado, a loja começa a preparar.${prazo}` };
    return p.pix_informado
      ? { titulo: "Conferindo seu Pix", texto: `${p.loja_nome} foi avisada e confirma assim que cair.` }
      : { titulo: "Pedido aceito, falta o Pix", texto: `Pague para a loja começar a preparar.${prazo}` };
  }
  switch (p.status) {
    case "recebido":
      if (p.retirada && p.pronto) {
        return { titulo: "Pedido pronto", texto: p.mesa ? `${p.loja_nome} já leva até a mesa ${p.mesa}.` : p.no_local ? "Pode pegar no balcão." : `Pode buscar em ${p.loja_nome}.` };
      }
      if (p.confirmado && p.para_depois) {
        return { titulo: "Pedido marcado", texto: `${p.loja_nome} prepara no horário que você escolheu.` };
      }
      return p.confirmado
        ? { titulo: "Pedido em preparo", texto: `${p.loja_nome} está preparando.` }
        : { titulo: "Esperando a loja", texto: ate
          ? `${p.loja_nome} tem até ${ate} para responder. Se não responder, o pedido é cancelado e ${p.pix_confirmado && !p.reservado ? "o Pix volta sozinho" : "nada é cobrado"}.`
          : `${p.loja_nome} vai responder em instantes.` };
    case "buscando":
      return { titulo: "Pedido pronto", texto: "A loja já está chamando um entregador." };
    case "aceito":
      return { titulo: "Entregador a caminho da loja", texto: `${entregador} vai buscar seu pedido.` };
    case "na_loja":
      return { titulo: "Entregador na loja", texto: `${entregador} está pegando seu pedido.` };
    case "coletado":
      if (p.chegou) return { titulo: "Pedido entregue", texto: "Bom apetite!" };
      if (p.antes === 0) return { titulo: "Você é a próxima parada", texto: `${entregador} está indo até você agora.` };
      return { titulo: "Saiu para entrega", texto: p.antes ? `${p.antes === 1 ? "Falta 1 parada" : `Faltam ${p.antes} paradas`} antes da sua.`
        : p.parada ? `${entregador} saiu com mais de uma entrega. A sua é a ${p.parada === 1 ? "primeira" : `${p.parada}ª`} parada.` : `${entregador} está indo até você.` };
    case "entregue":
      return { titulo: p.retirada && !p.no_local ? "Pedido retirado" : "Pedido entregue", texto: p.sem_codigo
        ? "Quem levou disse que entregou, mas sem o seu código. Se você não recebeu, fale com a loja agora." : "Bom apetite!" };
    case "nao_entregue":
      return { titulo: "Não conseguimos entregar", texto: "Fale com a loja para resolver." };
    case "cancelado":
      if (p.fim_automatico === "sem_resposta") {
        return { titulo: "A loja não respondeu", texto: `${p.loja_nome} não respondeu a tempo, e o pedido foi cancelado. ${p.reservado ? liberado : p.pix_automatico ? "O Pix volta sozinho para a sua conta." : "Nada foi cobrado."}` };
      }
      if (p.fim_automatico === "sem_pagamento" && !p.pix_automatico) {
        return { titulo: "Faltou pagar", texto: "O tempo para pagar acabou, e o pedido foi cancelado. Se ainda quiser, é só pedir de novo." };
      }
      if (p.reservado) return { titulo: "Pedido cancelado", texto: liberado };
      if (p.pix_automatico) {
        return { titulo: "Pedido cancelado", texto: cartao
          ? "O valor volta sozinho para o seu cartão. O banco pode levar até duas faturas para mostrar."
          : "O Pix volta sozinho para a sua conta." };
      }
      if (p.pix_confirmado || p.pix_informado) {
        return { titulo: "Pedido cancelado", texto: `Fale com a loja para receber o ${cartao ? "valor" : "Pix"} de volta.` };
      }
      return p.confirmado
        ? { titulo: "Pedido cancelado", texto: "Se tiver dúvida, fale com a loja." }
        : { titulo: "Pedido cancelado", texto: "Nada foi cobrado." };
  }
}

/** Etapas do pedido e quantas já aconteceram. */
export function etapas(p: Acompanhamento) {
  const pix = p.pagamento === "pix" || p.pagamento === "credito";
  const pago = p.pagamento === "credito" ? "Cartão aprovado" : "Pix recebido";
  // Quem paga antes vê o pagamento primeiro, e o pedido só depois vai para a loja.
  const comeco = pix && p.pagou_antes ? [pago, "Pedido enviado", "Loja aceitou"] : ["Pedido enviado", "Loja aceitou", ...(pix ? [pago] : [])];
  const enviado = pix && p.pagou_antes ? 2 : 1;
  if (p.retirada) {
    const nomes = [...comeco, ...(p.no_local ? ["Pronto", p.mesa ? `Entregue na ${ondeCome(p).toLowerCase()}` : "Entregue"] : ["Pronto para buscar", "Retirado"])];
    const feitas = p.status === "entregue" ? nomes.length : p.pronto ? nomes.length - 1 : !p.confirmado ? enviado : p.pix_confirmado ? 3 : 2;
    return { nomes, feitas };
  }
  const nomes = [...comeco, ...(p.entrega_propria ? [] : ["Entregador a caminho da loja"]), "Saiu para entrega", "Entregue"];
  const antes = pix ? 1 : 0;
  const feitas =
    p.status === "entregue" || p.chegou ? nomes.length
    : p.status === "coletado" ? nomes.length - 1
    : p.status === "aceito" || p.status === "na_loja" ? 3 + antes
    : !p.confirmado ? enviado
    : pix && p.pix_confirmado ? 3 : 2;
  return { nomes, feitas };
}
