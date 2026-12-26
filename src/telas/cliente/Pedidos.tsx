import { Link } from "react-router";
import { Vazio } from "../../componentes/Base";
import { Esqueleto } from "../../componentes/Esqueleto";
import { finalizado } from "../../lib/tipos";
import { useArea } from "./AreaDoCliente";
import { CartaoFeito, EmAndamento, useRepetir } from "./PedidosFeitos";

export function Pedidos() {
  const { pedidos, usuario, entrar } = useArea();
  const repetir = useRepetir();
  const andando = pedidos?.filter((p) => !finalizado(p.status)) ?? [];
  const feitos = pedidos?.filter((p) => finalizado(p.status)) ?? [];
  return (
    <main className="inicio">
      <h1>Seus pedidos</h1>
      {usuario === null && (
        <div className="faixa">
          <span>{pedidos?.length ? "Estes são os pedidos deste aparelho. Entre para ver em qualquer celular." : "Já pediu em outro aparelho? Entre para ver aqui."}</span>
          <button className="botao secundario pequeno" onClick={() => entrar("entrar")}>Entrar</button>
        </div>
      )}
      {!pedidos ? <Esqueleto como="feitos" /> : !pedidos.length ? (
        <Vazio titulo="Nenhum pedido ainda"><Link className="botao principal" to="/">Ver lojas</Link></Vazio>
      ) : (
        <>
          {andando.length > 0 && <section className="grupo"><h2>Em andamento</h2><EmAndamento pedidos={andando} /></section>}
          {feitos.length > 0 && (
            <section className="grupo">
              {andando.length > 0 && <h2>Anteriores</h2>}
              <div className="feitos">{feitos.map((p) => <CartaoFeito key={p.token} pedido={p} aoRepetir={repetir} />)}</div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
