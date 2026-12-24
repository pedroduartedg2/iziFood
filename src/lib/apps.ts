/** O mesmo site atende três apps. O endereço diz qual é: izifood.app, loja.izifood.app ou entrega.izifood.app. */
export type NomeApp = "cliente" | "loja" | "entregador";

const { protocol, host, origin } = window.location;
const parte = /^(loja|entrega|www)\./.exec(host)?.[1];
const raiz = parte ? host.slice(parte.length + 1) : host;

/** Fora do endereço oficial (e do computador de quem programa) não há subdomínios: tudo continua junto. */
export const SEPARADOS = /^(izifood\.app|localhost(:\d+)?)$/.test(raiz);
export const ESTE_APP: NomeApp = !SEPARADOS ? "cliente" : parte === "loja" ? "loja" : parte === "entrega" ? "entregador" : "cliente";
/** O painel ainda aberto no endereço antigo, de antes de cada um ter seu app. */
export const PAINEL_ANTIGO = SEPARADOS && ESTE_APP === "cliente";

/** Os mesmos nomes estão nos manifestos, em public, e no index.html. */
export const NOMES: Record<NomeApp, string> = { cliente: "iziFood", loja: "iziFood Loja", entregador: "iziFood Entrega" };
const ICONES: Record<NomeApp, string> = { cliente: "/icone-192.png", loja: "/icone-loja-192.png", entregador: "/icone-entrega-192.png" };
export const ICONE = ICONES[ESTE_APP];

export const enderecoDo = (app: NomeApp) =>
  SEPARADOS ? `${protocol}//${{ cliente: "", loja: "loja.", entregador: "entrega." }[app]}${raiz}` : origin;
