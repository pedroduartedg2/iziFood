import type { CSSProperties, ReactNode } from "react";
import { ESTE_APP } from "../lib/apps";
import { Marca } from "./Base";

/** Um pedaço cinza no lugar do que ainda vem. */
const Osso = ({ l, a = 12, redondo }: { l: CSSProperties["width"]; a?: number; redondo?: boolean }) => (
  <span className={redondo ? "osso redondo" : "osso"} style={{ width: l, height: a }} />
);
const vezes = (n: number, cada: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => cada(i));
/** Larguras diferentes, para não parecer uma tabela. */
const LARGURAS = ["62%", "48%", "70%", "55%", "40%", "66%"];
const largura = (i: number) => LARGURAS[i % LARGURAS.length];

// Usam as mesmas classes das telas de verdade: quando o conteúdo chega, nada muda de lugar.
const linhas = (n: number) => (
  <ul className="linhas">
    {vezes(n, (i) => <li key={i}><div className="linha"><div><Osso l={`calc(${largura(i)} + 40px)`} a={14} /><Osso l={largura(i + 2)} /></div></div></li>)}
  </ul>
);
const lojas = (
  <ul className="linhas grade">
    {vezes(5, (i) => (
      <li key={i}><div className="linha loja"><span className="osso foto" /><div><Osso l={largura(i)} a={15} /><Osso l={largura(i + 1)} /><Osso l={largura(i + 4)} /></div></div></li>
    ))}
  </ul>
);
const produtos = (n: number) => (
  <ul className="linhas grade">
    {vezes(n, (i) => (
      <li key={i}><div className="linha produto"><div><Osso l={largura(i)} a={15} /><Osso l="92%" /><Osso l={largura(i + 1)} /><Osso l={74} a={15} /></div><span className="osso foto" /></div></li>
    ))}
  </ul>
);
const cartoes = (n: number) => (
  <div className="cartoes">
    {vezes(n, (i) => (
      <div key={i} className="cartao compacto"><div className="osso-lado"><Osso l={64} a={26} /><Osso l={90} a={16} /></div><Osso l={largura(i)} a={16} /><Osso l="85%" /><Osso l={largura(i + 1)} /><Osso l="100%" a={50} /></div>
    ))}
  </div>
);

const FORMAS = {
  linhas: () => linhas(4),
  lojas: () => lojas,
  produtos: () => produtos(6),
  cartoes: () => cartoes(3),
  faixa: () => <Osso l="100%" a={132} />,
  campos: () => vezes(2, (i) => <div key={i} className="osso-campo"><Osso l={90} /><Osso l="100%" a={50} /></div>),
  texto: () => <><Osso l="55%" a={24} />{vezes(5, (i) => <Osso key={i} l={i === 4 ? "60%" : "100%"} />)}</>,
  resumo: () => <><Osso l="100%" a={92} /><div className="cartao"><Osso l={130} a={16} />{vezes(3, (i) => <Osso key={i} l={largura(i)} />)}</div></>,
  feitos: () => (
    <div className="feitos">
      {vezes(3, (i) => <div key={i} className="cartao"><div className="osso-lado comeca"><Osso l={44} a={44} /><div><Osso l={130} a={15} /><Osso l={80} /></div></div><Osso l="80%" /><div className="osso-lado"><Osso l={70} a={16} /><Osso l={130} a={40} /></div></div>)}
    </div>
  ),
  pedidos: () => ESTE_APP === "entregador" ? <><Osso l="100%" a={72} />{cartoes(1)}</> : ESTE_APP === "vendas" ? <><Osso l={150} a={26} /><Osso l="100%" a={132} />{linhas(4)}</> : (
    <>
      <Osso l="100%" a={76} />
      <div className="osso-lado"><Osso l={110} a={26} /><Osso l={132} a={40} /></div>
      {cartoes(3)}
    </>
  ),
  painel: () => (
    <div className="painel">
      <header className="topo">
        <Marca />
        {ESTE_APP !== "vendas" && <nav>{vezes(ESTE_APP === "entregador" ? 3 : 4, (i) => <a key={i}><Osso l={22} a={22} /><Osso l={46} a={10} /></a>)}</nav>}
        <div className="cantos"><Osso l={36} a={36} redondo /></div>
      </header>
      <main className={ESTE_APP === "loja" ? undefined : "estreito"}>{FORMAS.pedidos()}</main>
    </div>
  ),
  loja: () => (
    <div className="painel">
      <div className="topo-loja">
        <div className="osso tl-capa" />
        <div className="tl-corpo">
          <div className="tl-nome"><span className="osso foto" /><div><Osso l={170} a={22} /><Osso l={110} /></div></div>
          <Osso l={200} />
          <div className="tl-dados">{vezes(3, (i) => <div key={i} className="tl-dado"><Osso l={20} a={20} redondo /><Osso l={56} a={14} /><Osso l={44} a={10} /></div>)}</div>
        </div>
      </div>
      <div className="fixo"><div className="procurar"><Osso l="100%" a={44} /></div><div className="linha-secoes"><div className="secoes osso-secoes">{vezes(3, (i) => <Osso key={i} l={64 + i * 12} />)}</div></div></div>
      <main className="cardapio"><div className="grupo"><Osso l={140} a={20} />{produtos(5)}</div></main>
    </div>
  ),
  pedido: () => (
    <main className="acompanhar">
      <section className="cartao largo"><Osso l="70%" a={26} /><Osso l="90%" />{vezes(4, (i) => <div key={i} className="osso-lado comeca"><Osso l={26} a={26} redondo /><Osso l={largura(i)} a={14} /></div>)}<Osso l="100%" a={50} /></section>
      <section className="cartao largo"><Osso l={150} a={18} /><Osso l="85%" /><Osso l="60%" /></section>
    </main>
  ),
};

/** A forma da tela que está chegando, no lugar de um círculo girando. */
export const Esqueleto = ({ como = "linhas" }: { como?: keyof typeof FORMAS }) => (
  <div className="esqueleto" role="status">
    <span className="so-leitor">Carregando</span>
    <div aria-hidden>{FORMAS[como]()}</div>
  </div>
);
