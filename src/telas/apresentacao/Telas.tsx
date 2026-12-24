import { Bell, Check, MapPin, Star, Store } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { reais } from "../../lib/formato";
import type { Visita } from "../../lib/visitas";
import { paraSlug } from "../Ajustes";
import { EXEMPLOS } from "./exemplos";

export const enderecoDa = (v: Visita) => paraSlug(v.nome) || "sua-loja";

export const Logo = ({ visita: v }: { visita: Visita }) => (
  <span className="ap-logo">{v.logo ? <img src={v.logo} alt="" /> : <b aria-hidden>{v.nome.trim().charAt(0).toUpperCase() || <Store />}</b>}</span>
);

const Fone = ({ rotulo, children }: { rotulo: string; children: ReactNode }) => (
  <figure className="ap-fone"><div role="img" aria-label={rotulo}><div aria-hidden>{children}</div></div><figcaption>Exemplo de tela</figcaption></figure>
);

/** Como o cliente vê a loja: a cor, o logo e o tipo de comida são dela. */
export function TelaCardapio({ visita: v }: { visita: Visita }) {
  const e = EXEMPLOS[v.tipo];
  return (
    <Fone rotulo={`Cardápio de exemplo com o nome, o logo e a cor de ${v.nome}`}>
      <div className="ap-topo"><Logo visita={v} /><b>{v.nome}</b><small>Entrega ou retirada na loja</small></div>
      <div className="ap-corpo">
        <h4>{e.secao}</h4>
        {e.itens.map(([nome, detalhe, preco], i) => (
          <div className="ap-item" key={nome}>
            <span><b>{nome}</b><small>{detalhe}</small><strong>{reais(preco)}</strong></span>
            {i === 0 && <img src={e.foto} alt="" />}
          </div>
        ))}
      </div>
      <div className="ap-barra">Ver sacola (2) <b>{reais(e.itens[0]![2] + e.itens[2]![2])}</b></div>
    </Fone>
  );
}

export function TelaPedido({ visita: v }: { visita: Visita }) {
  const [um, , dois] = EXEMPLOS[v.tipo].itens;
  return (
    <Fone rotulo={`Pedido novo na tela de ${v.nome}`}>
      <div className="ap-aviso"><Bell /><span><b>Pedido novo</b><small>{v.nome}, agora</small></span></div>
      <div className="ap-corpo">
        <div className="ap-pedido">
          <span className="ap-linha"><b>Pedido 27</b><b>{reais(um![2] + dois![2] + 600)}</b></span>
          <span>1x {um![0]}</span><span>1x {dois![0]}</span>
          <small><MapPin /> Centro, entrega {reais(600)}</small>
          <small className="ap-pago"><Check /> Pix confirmado</small>
          <i>Aceitar pedido</i>
        </div>
      </div>
    </Fone>
  );
}

const ETAPAS = ["Pedido aceito", "Em preparo", "Saiu para entrega", "Entregue"];
export function TelaAcompanhar({ visita: v }: { visita: Visita }) {
  return (
    <Fone rotulo={`Cliente acompanhando o pedido de ${v.nome}`}>
      <div className="ap-topo"><Logo visita={v} /><b>Seu pedido está a caminho</b><small>{v.nome}</small></div>
      <div className="ap-corpo">
        <ol className="ap-etapas">
          {ETAPAS.map((t, i) => <li key={t} className={i < 3 ? "feita" : undefined} style={{ "--i": i } as CSSProperties}><i>{i < 3 && <Check />}</i>{t}</li>)}
        </ol>
        <div className="ap-nota"><span>Depois, o cliente dá nota</span><span>{[1, 2, 3, 4, 5].map((n) => <Star key={n} />)}</span></div>
      </div>
    </Fone>
  );
}
