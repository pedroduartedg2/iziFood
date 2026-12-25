/** O mesmo site atende quatro apps. O endereço diz qual é: izifood.app, ou loja., entrega. e vendas. na frente. */
export type NomeApp = "cliente" | "loja" | "entregador" | "vendas";

const { protocol, host, origin } = window.location;
const parte = /^(loja|entrega|vendas|www)\./.exec(host)?.[1];
/**
 * O tipo da loja de mentira, quando a página abre em /demo/<tipo>/painel. Vale até a página recarregar:
 * nela, tudo o que iria para o servidor é respondido por servidorDemo, dentro do próprio navegador.
 */
export const PAINEL_DEMO = !parte || parte === "www" ? (/^\/demo\/([^/]+)\/painel\/*$/i.exec(window.location.pathname)?.[1]?.toLowerCase() ?? null) : null;
const raiz = parte ? host.slice(parte.length + 1) : host;

/** Fora do endereço oficial (e do computador de quem programa) não há subdomínios: tudo continua junto. */
export const SEPARADOS = /^(izifood\.app|localhost(:\d+)?)$/.test(raiz);
export const ESTE_APP: NomeApp = PAINEL_DEMO ? "loja" : !SEPARADOS ? "cliente" : parte === "loja" ? "loja" : parte === "entrega" ? "entregador" : parte === "vendas" ? "vendas" : "cliente";
/** O painel ainda aberto no endereço antigo, de antes de cada um ter seu app. */
export const PAINEL_ANTIGO = SEPARADOS && ESTE_APP === "cliente";

/** Os mesmos nomes estão nos manifestos, em public, e no index.html. */
export const NOMES: Record<NomeApp, string> = { cliente: "iziFood", loja: "iziFood Loja", entregador: "iziFood Entrega", vendas: "iziFood Vendas" };
const ICONES: Record<NomeApp, string> = {
  cliente: "/icone-192.png", loja: "/icone-loja-192.png", entregador: "/icone-entrega-192.png", vendas: "/icone-vendas-192.png",
};
export const ICONE = ICONES[ESTE_APP];

export const enderecoDo = (app: NomeApp) =>
  SEPARADOS ? `${protocol}//${{ cliente: "", loja: "loja.", entregador: "entrega.", vendas: "vendas." }[app]}${raiz}` : origin;

/** A área do representante. Fora do endereço oficial, ela é uma página do site. */
export const AREA_DE_VENDAS = SEPARADOS ? enderecoDo("vendas") : `${origin}/representante`;
