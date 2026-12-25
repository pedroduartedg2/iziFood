import { ChevronRight, ShoppingBag, X } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Janela } from "../../componentes/Base";
import { Foto } from "../../componentes/Foto";
import { esquecerSacola, lerSacolas, type SacolaAberta } from "../../lib/aparelho";
import { reais } from "../../lib/formato";

const itens = (n: number) => (n === 1 ? "1 item" : `${n} itens`);

/**
 * O pedido que ficou pela metade, em qualquer tela de quem pede. Leva de volta para a loja, já com a sacola aberta.
 * menos: a loja em que a pessoa está, que tem a barra dela. demo: só as sacolas das lojas de demonstração, que não se misturam com as outras.
 */
export function BarraSacola({ menos, demo = false }: { menos?: string; demo?: boolean }) {
  const [sacolas, setSacolas] = useState(lerSacolas);
  const [escolhendo, setEscolhendo] = useState(false);
  const navegar = useNavigate();
  const abertas = sacolas.filter((s) => s.slug !== menos && s.slug.startsWith("demo/") === demo);
  const abrir = (s: SacolaAberta) => {
    window.scrollTo(0, 0);
    void navegar(`/${s.slug}`, { state: { sacola: true } });
  };
  const unica = abertas.length === 1 ? abertas[0]! : null;
  if (!abertas.length) return null;
  return (
    <>
      <div className="barra-sacola">
        <button className={menos ? "botao secundario" : "botao principal"} onClick={() => (unica ? abrir(unica) : setEscolhendo(true))}>
          <ShoppingBag aria-hidden />
          {unica
            ? <><span><small>Continuar o pedido</small>{unica.nome}</span> <b>{reais(unica.subtotal)}</b></>
            : <><span><small>Continuar o pedido</small>{abertas.length} sacolas abertas</span> <ChevronRight aria-hidden /></>}
        </button>
      </div>
      {escolhendo && (
        <Janela espacada titulo="Suas sacolas" aoFechar={() => setEscolhendo(false)}>
          <p>Cada loja recebe o seu pedido separado.</p>
          <ul className="linhas sacolas">
            {abertas.map((s) => (
              <li key={s.slug}>
                <button className="linha" onClick={() => abrir(s)}>
                  <Foto caminho={s.logo} />
                  <div><b>{s.nome}</b><span>{itens(s.quantidade)}, {reais(s.subtotal)}</span></div>
                </button>
                <button className="icone" aria-label={`Esvaziar a sacola de ${s.nome}`} onClick={() => {
                  esquecerSacola(s.slug);
                  setSacolas(lerSacolas());
                  if (abertas.length === 1) setEscolhendo(false);
                }}><X aria-hidden /></button>
              </li>
            ))}
          </ul>
        </Janela>
      )}
    </>
  );
}
