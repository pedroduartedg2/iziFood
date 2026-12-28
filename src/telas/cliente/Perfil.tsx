import { Bike, ChevronRight, ClipboardList, CreditCard, MapPin, Store } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Avatar } from "../../componentes/Avatar";
import { BotaoAcao } from "../../componentes/Base";
import { CartaoInstalar } from "../../componentes/Instalar";
import { Ir } from "../../componentes/Ir";
import { lerCliente } from "../../lib/aparelho";
import { NOMES } from "../../lib/apps";
import { comCodigo } from "../../lib/indicacao";
import { sairDaConta } from "../../lib/conta";
import { JanelaConta } from "../Conta";
import { useArea } from "./AreaDoCliente";
import { MeusEnderecos, nomeDoLugar } from "./Enderecos";
import { MeusCartoes } from "./MeusCartoes";

export function Perfil() {
  const { usuario, conta, recarregarConta, entrar, cidades, cidade } = useArea();
  const [aberta, setAberta] = useState<"" | "conta" | "entrega" | "cartoes">("");
  const { enderecos } = lerCliente(); // lido a cada desenho: muda ao entrar, ao sair e ao salvar

  return (
    <main className="estreito">
      <h1 className="so-leitor">Perfil</h1>
      {usuario ? (
        <section className="cartao largo">
          <div className="quem">
            <Avatar grande nome={conta?.nome ?? null} foto={conta?.foto} />
            <div><b>{conta?.nome ?? "Sua conta"}</b><span>{conta?.email}</span></div>
          </div>
          <button className="botao secundario" onClick={() => { setAberta("conta"); if (!conta) void recarregarConta(); }}>Editar nome, foto e senha</button>
        </section>
      ) : usuario === null && (
        <section className="cartao largo">
          <h2>Você não entrou na sua conta</h2>
          <p>Com ela, seus pedidos e seus endereços aparecem em qualquer celular. É opcional: dá para pedir sem conta.</p>
          <div className="lado-a-lado junto">
            <button className="botao principal" onClick={() => entrar("entrar")}>Entrar</button>
            <button className="botao secundario" onClick={() => entrar("criar")}>Criar conta</button>
          </div>
        </section>
      )}

      <CartaoInstalar para="cliente" />

      <ul className="linhas menu">
        <li><Link className="linha" to="/pedidos"><ClipboardList aria-hidden /><div><b>Meus pedidos</b><small>Acompanhe e peça de novo</small></div><ChevronRight /></Link></li>
        <li>
          <button className="linha" onClick={() => setAberta("entrega")}>
            <MapPin aria-hidden />
            <div>
              <b>Meus endereços</b>
              <small>{enderecos.map(nomeDoLugar).join(", ") || "Deixe pronto para o próximo pedido"}</small>
            </div>
            <ChevronRight />
          </button>
        </li>
        {usuario && (
          <li>
            <button className="linha" onClick={() => setAberta("cartoes")}>
              <CreditCard aria-hidden /><div><b>Meus cartões</b><small>Os que você guardou ao pagar</small></div><ChevronRight />
            </button>
          </li>
        )}
        <li>
          <Ir app="loja" className="linha" to={comCodigo("/painel")}>
            <Store aria-hidden /><div><b>Tenho uma loja</b><small>Entrar ou se cadastrar no {NOMES.loja}</small></div><ChevronRight />
          </Ir>
        </li>
        <li>
          <Ir app="entregador" className="linha" to="/painel">
            <Bike aria-hidden /><div><b>Faço entregas</b><small>Entrar ou se cadastrar no {NOMES.entregador}</small></div><ChevronRight />
          </Ir>
        </li>
      </ul>
      {usuario && <BotaoAcao classe="texto" acao={() => sairDaConta(usuario)}>Sair da conta</BotaoAcao>}

      {aberta === "conta" && usuario && (
        <JanelaConta usuario={usuario} conta={conta} papeis={[]} aoMudar={recarregarConta} aoFechar={() => setAberta("")} />
      )}
      {aberta === "cartoes" && <MeusCartoes aoFechar={() => setAberta("")} />}
      {aberta === "entrega" && <MeusEnderecos cidades={cidades} cidade={cidade} naConta={Boolean(usuario)} aoFechar={() => setAberta("")} />}
    </main>
  );
}
