import { Bike, Store } from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router";
import { Carregando, TelaMarca } from "../componentes/Base";
import { Ir } from "../componentes/Ir";
import { enderecoDo, NOMES } from "../lib/apps";
import { comCodigo } from "../lib/indicacao";
import type { Perfil } from "../lib/tipos";

/** Quem chega em izifood.app/painel escolhe o app dele. criar: já disse o que é e vai direto. */
export function AbrirApp({ criar }: { criar: Perfil["tipo"] | null }) {
  useEffect(() => {
    if (criar) window.location.replace(criar === "empresa" ? comCodigo(`${enderecoDo("loja")}/painel?criar=loja`) : `${enderecoDo("entregador")}/painel?criar=entregador`);
  }, [criar]);
  if (criar) return <Carregando />;
  return (
    <TelaMarca>
      <h1>Qual app você quer abrir?</h1>
      <div className="escolha">
        <Ir app="loja" to="/painel"><Store aria-hidden /> {NOMES.loja}<small>Para quem vende</small></Ir>
        <Ir app="entregador" to="/painel"><Bike aria-hidden /> {NOMES.entregador}<small>Para quem entrega</small></Ir>
      </div>
      <p>São apps separados, cada um com seu ícone. Se já tem conta, entre com o mesmo e-mail e senha.</p>
      <div className="alternativas"><Link className="botao texto" to="/">Quero fazer um pedido</Link></div>
    </TelaMarca>
  );
}
