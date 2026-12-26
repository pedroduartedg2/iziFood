import { Check, ChevronDown, MapPin } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, Outlet, useLocation, useOutletContext } from "react-router";
import { Avatar } from "../../componentes/Avatar";
import { Carregando, Janela, Marca, Rodape } from "../../componentes/Base";
import { Esqueleto } from "../../componentes/Esqueleto";
import { BotaoLocalizacao } from "../../componentes/BotaoLocalizacao";
import { ConviteInstalar } from "../../componentes/Instalar";
import { sincronizarConta, useSessao } from "../../lib/conta";
import { chamar, voltouComErro } from "../../lib/supabase";
import { acha } from "../../lib/texto";
import { type Conta, finalizado, type ItemAchado } from "../../lib/tipos";
import { useLojas } from "../../lib/useLojas";
import { usePedidos } from "../../lib/usePedidos";
import { BarraSacola } from "./BarraSacola";
import { NavCliente } from "./NavCliente";

// Quem não entra na conta não baixa estes formulários.
const FormEntrar = lazy(() => import("../Entrar").then((m) => ({ default: m.FormEntrar })));
const NovaSenha = lazy(() => import("../Entrar").then((m) => ({ default: m.NovaSenha })));

/** O que as telas de quem pede dividem entre si. */
export type AreaCliente = ReturnType<typeof useLojas> & ReturnType<typeof usePedidos> & {
  usuario: string | null | undefined;
  conta: Conta | null;
  recarregarConta: () => Promise<void>;
  entrar: (modo: "entrar" | "criar") => void;
  /** Onde ficam Início e Buscar: na raiz, ou em /demo no marketplace de demonstração. */
  base: "" | "/demo";
  buscarItens: (texto: string, cidade: string) => Promise<ItemAchado[]>;
};
const buscarItens = (texto: string, cidade: string) => chamar<ItemAchado[]>("buscar_produtos", { p_busca: texto, p_cidade: cidade || null });
export const useArea = () => useOutletContext<AreaCliente>();

export function AreaDoCliente() {
  const { usuario, recuperando, setRecuperando } = useSessao();
  const { pathname } = useLocation();
  const lojas = useLojas();
  const pedidos = usePedidos(usuario);
  const { recarregar } = pedidos;
  const [conta, setConta] = useState<Conta | null>(null);
  const [entrando, setEntrando] = useState<"entrar" | "criar" | null>(() => (voltouComErro() ? "entrar" : null));
  const [escolhendo, setEscolhendo] = useState(false);

  const recarregarConta = useCallback(() => chamar<Conta>("minha_conta").then(setConta, () => {}), []);
  useEffect(() => {
    setConta(null);
    if (!usuario) return;
    setEntrando(null);
    void sincronizarConta().catch((e) => console.error("conta", e)).then(() => Promise.all([recarregarConta(), recarregar()]));
  }, [usuario, recarregarConta, recarregar]);

  if (recuperando && usuario) {
    return <Suspense fallback={<Carregando />}><NovaSenha aoTerminar={() => setRecuperando(false)} /></Suspense>;
  }

  const contexto: AreaCliente = { ...lojas, ...pedidos, usuario, conta, recarregarConta, entrar: setEntrando, base: "", buscarItens };
  const procura = pathname === "/" || pathname === "/buscar";
  return (
    <div className="painel com-nav">
      <header className="topo">
        <Link className="logo" to="/"><Marca /></Link>
        <NavCliente andando={pedidos.pedidos?.filter((p) => !finalizado(p.status)).length} />
        <div className="cantos">
          {procura && lojas.cidades.length > 0 && (
            <button className="onde" onClick={() => setEscolhendo(true)}>
              <MapPin aria-hidden /> <b><span className="so-leitor">Sua cidade: </span>{lojas.nomeCidade}</b> <ChevronDown aria-hidden />
            </button>
          )}
          {usuario ? (
            <Link className="conta" to="/perfil">
              <Avatar nome={conta?.nome ?? null} foto={conta?.foto} />
              <span className="so-leitor">Sua conta</span>
              {conta?.nome && <b>{conta.nome.split(" ")[0]}</b>}
            </Link>
          ) : usuario === null && (
            <button className="botao texto entrar" onClick={() => setEntrando("entrar")}>Entrar</button>
          )}
        </div>
      </header>
      <Suspense fallback={<main className="inicio"><Esqueleto /></main>}><Outlet context={contexto} /></Suspense>
      <Rodape />
      <BarraSacola />
      {pathname !== "/perfil" && <ConviteInstalar para="cliente" />}

      {entrando && (
        <Janela titulo="Sua conta iziFood" aoFechar={() => setEntrando(null)}>
          <Suspense fallback={<Esqueleto como="campos" />}>
            <div className="entrar-cliente">
              <p>Entre para ver seus pedidos e seus endereços em qualquer celular. É opcional: dá para pedir sem conta.</p>
              <FormEntrar key={entrando} inicial={entrando} volta="/perfil" />
            </div>
          </Suspense>
        </Janela>
      )}
      {escolhendo && <EscolherCidade {...lojas} aoFechar={() => setEscolhendo(false)} />}
    </div>
  );
}

function EscolherCidade(props: ReturnType<typeof useLojas> & { aoFechar: () => void }) {
  const { cidades, cidade, origem, escolherCidade, aoFechar } = props;
  const [busca, setBusca] = useState("");
  const escolher = (chave: string) => {
    escolherCidade(chave);
    aoFechar();
  };
  const opcoes = [...cidades.filter(([, nome]) => acha(busca, nome)), ...(cidades.length > 1 && !busca ? [["", "Todas as cidades"] as const] : [])];
  return (
    <Janela espacada titulo="Onde você está?" aoFechar={aoFechar}>
      <p>{origem ? "Escolhemos pela sua localização. Se não for a sua, troque aqui." : "Mostramos as lojas que entregam na sua cidade."}</p>
      {cidades.length > 1 && (
        <BotaoLocalizacao cidades={cidades.map(([chave]) => chave)} semNada="Ainda não temos lojas perto de você." aoAchar={escolher} />
      )}
      {cidades.length > 8 && (
        <input type="search" aria-label="Buscar cidade" placeholder="Buscar cidade" value={busca} onChange={(e) => setBusca(e.target.value)} />
      )}
      <ul className="linhas">
        {opcoes.map(([chave, nome]) => (
          <li key={chave}>
            <button className="linha" aria-pressed={chave === cidade} onClick={() => escolher(chave)}>
              <div><b>{nome}</b></div>{chave === cidade && <Check aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
      {!opcoes.length && <p>Ainda não temos lojas nessa cidade.</p>}
    </Janela>
  );
}
