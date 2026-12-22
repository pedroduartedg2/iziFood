import { Receipt, UserRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { BotaoAcao, Carregando, Vazio } from "../componentes/Base";
import { formatarTelefone, linkWhatsApp, quando } from "../lib/formato";
import { chamar, supabase } from "../lib/supabase";
import { type Perfil, type Precos, ROTULO_VEICULO } from "../lib/tipos";
import logo from "../logo.svg";
import { Cobranca, JanelaPreco } from "./AdminCobranca";
import { descreverPrecos } from "./Plano";

type Cadastro = Perfil & Precos & {
  criado_em: string;
  loja_slug: string | null;
  vinculos: string[];
  preco_proprio: boolean;
};

const ROTULO = { pendente: "Esperando aprovação", aprovado: "Aprovado", bloqueado: "Bloqueado" };

/** Quem opera o iziFood aprova ou bloqueia lojas e entregadores. */
export function Admin() {
  const [lista, setLista] = useState<Cadastro[] | null>(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [aba, setAba] = useState<"cadastros" | "cobranca">("cadastros");
  const [preco, setPreco] = useState<Cadastro | null>(null);

  const carregar = useCallback(async () => {
    try {
      setLista(await chamar<Cadastro[]>("admin_perfis"));
      setErro("");
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void carregar();
    const relogio = setInterval(carregar, 30_000);
    return () => clearInterval(relogio);
  }, [carregar]);

  const decidir = (c: Cadastro, situacao: Perfil["situacao"]) => async () => {
    try {
      await chamar("admin_decidir", { p_id: c.id, p_situacao: situacao });
      await carregar();
    } catch (e) {
      await carregar();
      setErro((e as Error).message);
    }
  };

  function cadastro(c: Cadastro) {
    return (
      <article key={c.id} className="cartao">
        <header>
          <div>
            <strong>{c.nome}</strong>
            <small>{c.tipo === "empresa" ? "Loja" : "Entregador"}, {quando(c.criado_em)}</small>
          </div>
          <small>{ROTULO[c.situacao]}</small>
        </header>
        <p>
          {c.tipo === "empresa"
            ? `${c.endereco}, ${c.cidade} - ${c.uf}`
            : `${[c.veiculo && ROTULO_VEICULO[c.veiculo], c.placa].filter(Boolean).join(", ")}, ${c.cidade} - ${c.uf}`}
        </p>
        {c.vinculos.length > 0 && (
          <p>{c.tipo === "empresa" ? "Mesmo dono de" : "Entregador fixo de"} {c.vinculos.join(", ")}.</p>
        )}
        {c.tipo === "empresa" && c.situacao === "aprovado" && (
          <p>
            {c.comissao_bps || c.mensalidade_centavos ? `Paga ${descreverPrecos(c)}` : "Usa de graça"}
            {c.preco_proprio && ", preço combinado"}.
          </p>
        )}
        <div className="atalhos">
          <a className="botao secundario pequeno" href={linkWhatsApp(c.telefone)} target="_blank" rel="noreferrer">
            WhatsApp {formatarTelefone(c.telefone)}
          </a>
          {c.loja_slug && (
            <Link className="botao secundario pequeno" to={`/${c.loja_slug}`} target="_blank">Ver catálogo</Link>
          )}
        </div>
        <div className="acoes">
          {c.tipo === "empresa" && c.situacao === "aprovado" && (
            <button className="botao secundario" onClick={() => setPreco(c)}>Mudar preço</button>
          )}
          {c.situacao !== "aprovado" && <BotaoAcao classe="principal" acao={decidir(c, "aprovado")}>Aprovar</BotaoAcao>}
          {c.situacao !== "bloqueado" && <BotaoAcao classe="texto" acao={decidir(c, "bloqueado")}>{c.situacao === "pendente" ? "Recusar" : "Bloquear"}</BotaoAcao>}
        </div>
      </article>
    );
  }

  const pendentes = (lista ?? []).filter((c) => c.situacao === "pendente");
  const outros = (lista ?? []).filter(
    (c) => c.situacao !== "pendente" && `${c.nome} ${c.cidade} ${c.telefone}`.toLowerCase().includes(busca.trim().toLowerCase()),
  );

  return (
    <div className="painel">
      <header className="topo">
        <img src={logo} alt="iziFood" height={30} />
        {lista && (
          <nav aria-label="Principal">
            {([["cadastros", "Cadastros", UserRound], ["cobranca", "Cobrança", Receipt]] as const).map(([valor, nome, Icone]) => (
              <button key={valor} aria-current={aba === valor ? "page" : undefined} onClick={() => setAba(valor)}>
                <Icone /> {nome}
              </button>
            ))}
          </nav>
        )}
        <button className="botao texto" onClick={() => supabase.auth.signOut()}>Sair</button>
      </header>
      <main>
        {erro && <p className="faixa" role="status">{erro}</p>}
        {lista && aba === "cobranca" ? <Cobranca /> : !lista ? !erro && <Carregando /> : (
          <>
            <h1>Para aprovar</h1>
            {pendentes.length ? <div className="cartoes">{pendentes.map(cadastro)}</div> : <Vazio titulo="Tudo em dia">Novos cadastros aparecem aqui.</Vazio>}
            <h2>Todos os cadastros</h2>
            <input type="search" aria-label="Buscar cadastro" placeholder="Buscar por nome, cidade ou telefone" value={busca}
              onChange={(e) => setBusca(e.target.value)} />
            <div className="cartoes">{outros.map(cadastro)}</div>
          </>
        )}
        {preco && (
          <JanelaPreco loja={preco} aoFechar={() => setPreco(null)} aoSalvar={async () => {
            setPreco(null);
            await carregar();
          }} />
        )}
      </main>
    </div>
  );
}
