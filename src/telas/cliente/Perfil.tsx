import { Bike, ChevronRight, ClipboardList, MapPin, Store } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Avatar } from "../../componentes/Avatar";
import { BotaoAcao, Campo, Janela } from "../../componentes/Base";
import { CamposEndereco } from "../../componentes/CamposEndereco";
import { CampoTelefone } from "../../componentes/Campos";
import { Formulario } from "../../componentes/Formulario";
import { CartaoInstalar } from "../../componentes/Instalar";
import { Ir } from "../../componentes/Ir";
import { Pesquisavel } from "../../componentes/Pesquisavel";
import { type DadosCliente, gravarCliente, lerCliente } from "../../lib/aparelho";
import { NOMES } from "../../lib/apps";
import { chaveCidade } from "../../lib/cidades";
import { guardarEntrega, sairDaConta } from "../../lib/conta";
import { telefoneValido } from "../../lib/formato";
import { JanelaConta } from "../Conta";
import { useArea } from "./AreaDoCliente";

export function Perfil() {
  const { usuario, conta, recarregarConta, entrar } = useArea();
  const [aberta, setAberta] = useState<"" | "conta" | "entrega">("");
  const dados = lerCliente(); // lido a cada desenho: muda ao entrar, ao sair e ao salvar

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
          <p>Com ela, seus pedidos e seu endereço aparecem em qualquer celular. É opcional: dá para pedir sem conta.</p>
          <div className="lado-a-lado junto">
            <button className="botao principal" onClick={() => entrar("entrar")}>Entrar</button>
            <button className="botao secundario" onClick={() => entrar("criar")}>Criar conta</button>
          </div>
        </section>
      )}

      <CartaoInstalar para="cliente" />

      <ul className="linhas menu">
        <li><Link className="linha" to="/pedidos"><ClipboardList aria-hidden /><div><b>Meus pedidos</b></div><ChevronRight /></Link></li>
        <li>
          <button className="linha" onClick={() => setAberta("entrega")}>
            <MapPin aria-hidden />
            <div>
              <b>Dados de entrega</b>
              <small>{dados.endereco ? `${dados.endereco}, ${dados.bairro}` : "Deixe pronto para o próximo pedido"}</small>
            </div>
            <ChevronRight />
          </button>
        </li>
        <li>
          <Ir app="loja" className="linha" to="/painel">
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
      {aberta === "entrega" && <DadosDeEntrega dados={dados} aoFechar={() => setAberta("")} />}
    </main>
  );
}

function DadosDeEntrega({ dados, aoFechar }: { dados: Partial<DadosCliente>; aoFechar: () => void }) {
  const { cidades, cidade: atual, usuario } = useArea();
  const [cidade, setCidade] = useState(dados.cidade ?? atual);
  const [bairro, setBairro] = useState(dados.bairro ?? "");
  const [ocupado, setOcupado] = useState(false);
  return (
    <Janela titulo="Dados de entrega" aoFechar={aoFechar}>
      <Formulario ocupado={ocupado} botao="Salvar" aoEnviar={async (form) => {
        const texto = (nome: string) => String(form.get(nome) ?? "").trim();
        const novos = {
          nome: texto("nome"), telefone: telefoneValido(texto("telefone"))!, endereco: texto("endereco"),
          bairro: texto("bairro"), complemento: texto("complemento"), cidade: cidade || undefined,
        };
        setOcupado(true);
        gravarCliente(novos);
        await guardarEntrega(novos);
        aoFechar();
      }}>
        <p>{usuario ? "Ficam na sua conta e já vêm preenchidos na sacola." : "Ficam só neste aparelho e já vêm preenchidos na sacola."}</p>
        <div className="lado-a-lado">
          <Campo rotulo="Seu nome">
            {(id) => <input id={id} name="nome" autoComplete="name" defaultValue={dados.nome} minLength={2} maxLength={80} required />}
          </Campo>
          <CampoTelefone rotulo="Seu celular" inicial={dados.telefone} />
        </div>
        <CamposEndereco inicial={dados.endereco} aoAchar={(achado) => {
          const chave = chaveCidade(achado.cidade, achado.uf);
          if (cidades.length && !cidades.some(([c]) => c === chave)) return `Ainda não temos lojas que entregam em ${achado.cidade} - ${achado.uf}.`;
          setCidade(chave);
          if (achado.bairro) setBairro(achado.bairro);
        }}>
          {cidades.length > 0 && (
            <Campo rotulo="Cidade">
              {(id) => (
                <Pesquisavel id={id} valor={cidade} vazio="Digite para achar" required aoEscolher={setCidade}
                  opcoes={cidades.map(([valor, nome]) => ({ valor, nome }))} />
              )}
            </Campo>
          )}
        </CamposEndereco>
        <div className="lado-a-lado">
          <Campo rotulo="Bairro">
            {(id) => <input id={id} name="bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} minLength={2} maxLength={60} required />}
          </Campo>
          <Campo rotulo="Complemento (opcional)">
            {(id) => <input id={id} name="complemento" placeholder="Apto, bloco, referência" defaultValue={dados.complemento} maxLength={200} />}
          </Campo>
        </div>
      </Formulario>
    </Janela>
  );
}
