import { ShoppingBag } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { lerSacolaAberta } from "../../lib/aparelho";
import { reais } from "../../lib/formato";

/**
 * O pedido que ficou pela metade, em qualquer tela de quem pede. Leva de volta para a loja, já com a sacola aberta.
 * menos: a loja em que a pessoa está, que tem a barra dela. demo: só a sacola das lojas de demonstração.
 */
export function BarraSacola({ menos, demo = false }: { menos?: string; demo?: boolean }) {
  const [sacola] = useState(() => lerSacolaAberta(demo));
  const navegar = useNavigate();
  if (!sacola || sacola.slug === menos) return null;
  return (
    <div className="barra-sacola">
      <button className={menos ? "botao secundario" : "botao principal"} onClick={() => {
        window.scrollTo(0, 0);
        void navegar(`/${sacola.slug}`, { state: { sacola: true } });
      }}>
        <ShoppingBag aria-hidden />
        <span><small>Continuar o pedido</small>{sacola.nome}</span> <b>{reais(sacola.subtotal)}</b>
      </button>
    </div>
  );
}
