import { Bike, Briefcase, ChevronRight, KeyRound, Receipt, ShieldCheck, Store } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { AcertosPendentes } from "../componentes/Acertos";
import { BotaoAcao, Janela, Marca, Vazio } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { Media } from "../componentes/Estrelas";
import { Ir } from "../componentes/Ir";
import { mostrarNaTela } from "../lib/destino";
import { formatarTelefone, linkWhatsApp, quando } from "../lib/formato";
import { chamar } from "../lib/supabase";
import { simples } from "../lib/texto";
import { type Aviso, type Perfil, type Precos, type ResumoAnual, ROTULO_VEICULO } from "../lib/tipos";
import { Cobranca, JanelaAnual, JanelaPreco } from "./AdminCobranca";
import { QuemTrouxe, Representantes } from "./AdminRepresentantes";
import { Hoje } from "./AdminHoje";
import { BotaoConta } from "./Conta";
import { JanelaDocumentos } from "./Documentos";
import { JanelaLinkSenha } from "./LinkSenha";
import { descreverPrecos, situacaoAnual } from "./Plano";
import { type Entrada, JanelaSegundoPasso, PedirCodigo } from "./SegundoPasso";

type Cadastro = Perfil & Precos & {
  criado_em: string;
  loja_slug: string | null;
  vinculos: string[];
  preco_proprio: boolean;
  /** null: a loja ainda não foi aprovada. */
  anual: ResumoAnual | null;
  /** O que falta para o entregador poder trabalhar. */
  pendencia: string | null;
  nota: number | null;
  avaliacoes: number;
  /** Abre só pelo link, para o representante mostrar. */
  demonstracao: boolean;
  /** Quem trouxe a loja. email null: a pessoa excluiu a conta. */
  representante: { email: string | null; nome: string; no_cadastro: boolean } | null;
};

const ROTULO = { pendente: "Esperando aprovação", aprovado: "Aprovado", bloqueado: "Bloqueado" };

/** Quem opera o iziFood aprova ou bloqueia lojas e entregadores. */
export function Admin({ usuario }: { usuario: string }) {
  const [contaAberta, setContaAberta] = useState(false);
  const [entrada, setEntrada] = useState<Entrada>();
  const [segundoPasso, setSegundoPasso] = useState(false);
  const [lista, setLista] = useState<Cadastro[] | null>(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [aba, setAba] = useState<Perfil["tipo"] | "cobranca" | "vendas">("empresa");
  const [preco, setPreco] = useState<Cadastro | null>(null);
  const [anual, setAnual] = useState<Cadastro | null>(null);
  const [documentos, setDocumentos] = useState<Cadastro | null>(null);
  const [senha, setSenha] = useState(false);
  const [aberto, setAberto] = useState("");
  /** O aviso que trouxe a pessoa até aqui. */
  const { state } = useLocation();
  const navegar = useNavigate();
  const aviso = (state as { aviso?: Aviso } | null)?.aviso;

  const carregar = useCallback(async () => {
    try {
      const como = await chamar<Entrada>("entrada_do_admin");
      setEntrada(como);
      if (como === "codigo") return;
      const nova = await chamar<Cadastro[]>("admin_perfis");
      setLista(nova);
      setErro("");
      return nova;
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void carregar();
    const relogio = setInterval(carregar, 30_000);
    return () => clearInterval(relogio);
  }, [carregar]);
  useEffect(() => {
    if (!aviso) return;
    void navegar("/admin", { replace: true });
    setBusca("");
    if (aviso.tipo !== "novo_cadastro") return setAba(aviso.tipo === "acerto" ? "entregador" : "cobranca");
    void carregar().then((nova) => {
      const quem = nova?.find((c) => aviso.corpo === `${c.nome}, ${c.cidade} - ${c.uf}`);
      if (!quem) return;
      setAba(quem.tipo);
      // Quem espera aprovação tem cartão no alto da tela. Os outros abrem na janela.
      if (quem.situacao !== "pendente" || quem.pendencia) return setAberto(quem.id);
      setTimeout(() => {
        const cartao = document.getElementById(`cadastro-${quem.id}`);
        if (cartao) mostrarNaTela(cartao);
      });
    });
  }, [aviso]);

  const mudar = (funcao: string, parametros: Record<string, unknown>) => async () => {
    try {
      await chamar(funcao, parametros);
      await carregar();
    } catch (e) {
      await carregar();
      setErro((e as Error).message);
    }
  };

  const decidir = (c: Cadastro, situacao: Perfil["situacao"]) => mudar("admin_decidir", { p_id: c.id, p_situacao: situacao });

  /** Quem já foi conferido fica numa linha. O resto abre no toque. */
  const linha = (c: Cadastro) => (
    <li key={c.id}>
      <button className="linha" onClick={() => setAberto(c.id)}>
        <div>
          <b>{c.nome}</b>
          <span>{c.cidade} - {c.uf}</span>
          {(c.situacao !== "aprovado" || c.pendencia) && (
            <small className={c.situacao === "bloqueado" ? "erro" : undefined}>{c.pendencia && c.situacao !== "bloqueado" ? "Cadastro incompleto" : ROTULO[c.situacao]}</small>
          )}
          {c.representante && <small>Trazida por {c.representante.nome}</small>}
          {c.demonstracao && <small>Demonstração, fora da lista</small>}
        </div>
        <ChevronRight />
      </button>
    </li>
  );

  function detalhes(c: Cadastro) {
    return (
      <>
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
            {c.anual?.ate ? `${situacaoAnual(c.anual)}. Também paga ${descreverPrecos({ ...c, mensalidade_centavos: 0 })}`
              : c.comissao_bps || c.mensalidade_centavos ? `Paga ${descreverPrecos(c)}` : "Usa de graça"}
            {c.preco_proprio && ", preço combinado"}.
          </p>
        )}
        {c.tipo === "empresa" && <QuemTrouxe loja={c} aoMudar={(email) => mudar("admin_marcar_representante", { p_loja: c.id, p_email: email })()} />}
        {c.demonstracao && <p className="observacao">Loja de demonstração. Os clientes não acham na lista nem na busca. Só abre pelo link.</p>}
        {c.nota !== null && <p>Avaliação: <Media nota={c.nota} total={c.avaliacoes} /></p>}
        {c.pendencia && <p className="observacao">Cadastro incompleto. A pessoa vê no app o que falta.</p>}
        <div className="atalhos">
          <a className="botao secundario pequeno" href={linkWhatsApp(c.telefone)} target="_blank" rel="noreferrer">
            WhatsApp {formatarTelefone(c.telefone)}
          </a>
          {c.tipo === "entregador" && !c.pendencia && (
            <button className="botao secundario pequeno" onClick={() => setDocumentos(c)}>Ver CNH e dados</button>
          )}
          {c.loja_slug && (
            <Ir app="cliente" className="botao secundario pequeno" to={`/${c.loja_slug}`} target="_blank">Ver catálogo</Ir>
          )}
        </div>
        <div className="acoes">
          {c.tipo === "empresa" && c.situacao === "aprovado" && (
            <button className="botao secundario" onClick={() => setPreco(c)}>Mudar preço</button>
          )}
          {c.anual && c.situacao === "aprovado" && !c.demonstracao && (
            <button className="botao secundario" onClick={() => setAnual(c)}>Plano anual</button>
          )}
          {c.loja_slug && c.situacao === "aprovado" && (
            <BotaoAcao classe="secundario" acao={mudar("admin_demonstracao", { p_id: c.id, p_liga: !c.demonstracao })}>
              {c.demonstracao ? "Mostrar aos clientes" : "Usar só para demonstração"}
            </BotaoAcao>
          )}
          {c.situacao !== "aprovado" && !c.pendencia && <BotaoAcao classe="principal" acao={decidir(c, "aprovado")}>Aprovar</BotaoAcao>}
          {c.situacao !== "bloqueado" && <BotaoAcao classe="texto" acao={decidir(c, "bloqueado")}>{c.situacao === "pendente" ? "Recusar" : "Bloquear"}</BotaoAcao>}
        </div>
      </>
    );
  }

  const visto = lista?.find((c) => c.id === aberto);

  const paraAprovar = (lista ?? []).filter((c) => c.situacao === "pendente" && !c.pendencia);
  const pendentes = paraAprovar.filter((c) => c.tipo === aba);
  const todos = (lista ?? []).filter((c) => c.tipo === aba && !paraAprovar.includes(c));
  const achados = todos.filter((c) => simples(`${c.nome} ${c.cidade} ${c.telefone} ${c.representante?.nome ?? ""}`).includes(simples(busca.trim())));
  const lojas = aba === "empresa";

  if (entrada === "codigo") return <PedirCodigo aoEntrar={() => void carregar()} />;
  return (
    <div className="painel">
      <header className="topo">
        <Marca />
        {lista && (
          <nav aria-label="Principal">
            {([["empresa", "Lojas", Store], ["entregador", "Entregadores", Bike], ["cobranca", "Cobrança", Receipt], ["vendas", "Representantes", Briefcase]] as const).map(([valor, nome, Icone]) => {
              const novos = paraAprovar.filter((c) => c.tipo === valor).length;
              return (
                <button key={valor} aria-current={aba === valor ? "page" : undefined} onClick={() => { setAba(valor); setBusca(""); }}>
                  <Icone /> {nome}{novos > 0 && <em aria-label={`${novos} esperando`}>{novos}</em>}
                </button>
              );
            })}
          </nav>
        )}
        <BotaoConta usuario={usuario} papeis={lista ? ["Administra o iziFood"] : []} aberta={contaAberta} setAberta={setContaAberta}>
          {entrada && (
            <button className="botao secundario" onClick={() => { setContaAberta(false); setSegundoPasso(true); }}>Entrada em dois passos</button>
          )}
          <Link className="botao secundario" to="/painel">Ir para o meu painel</Link>
        </BotaoConta>
      </header>
      <main>
        {erro && <p className="faixa" role="status">{erro}</p>}
        {lista && entrada === "senha" && aba === "empresa" && (
          <div className="faixa">
            <ShieldCheck aria-hidden />
            <span><b>Proteja a administração.</b> Peça também um código do seu celular na entrada.</span>
            <button className="botao secundario pequeno" onClick={() => setSegundoPasso(true)}>Ligar</button>
          </div>
        )}
        {lista && lojas && <Hoje />}
        {lista && aba === "cobranca" ? <Cobranca /> : lista && aba === "vendas" ? <Representantes lojas={lista.filter((c) => c.representante)} abrir={setAberto} /> : !lista ? !erro && <Esqueleto como="cartoes" /> : (
          <>
            <h1>Para aprovar</h1>
            {pendentes.length
              ? (
                <div className="cartoes">
                  {pendentes.map((c) => (
                    <article key={c.id} id={`cadastro-${c.id}`} className="cartao">
                      <header>
                        <div>
                          <strong>{c.nome}</strong>
                          <small>Cadastro: {quando(c.criado_em)}</small>
                        </div>
                      </header>
                      {detalhes(c)}
                    </article>
                  ))}
                </div>
              )
              : <p className="faixa">Tudo em dia. {lojas ? "Lojas novas" : "Entregadores novos"} aparecem aqui.</p>}
            {!lojas && <AcertosPendentes />}
            <div className="titulo-acao">
              <h2>{lojas ? "Lojas" : "Entregadores"} ({todos.length})</h2>
              <button className="botao secundario pequeno" onClick={() => setSenha(true)}><KeyRound /> Nova senha</button>
            </div>
            <input type="search" aria-label={lojas ? "Buscar loja" : "Buscar entregador"} placeholder={lojas ? "Nome, cidade, telefone ou representante" : "Buscar por nome, cidade ou telefone"} value={busca}
              onChange={(e) => setBusca(e.target.value)} />
            {achados.length
              ? <ul className="linhas grade">{achados.map(linha)}</ul>
              : <Vazio titulo={busca ? "Nada encontrado" : lojas ? "Nenhuma loja aprovada ainda" : "Nenhum entregador aprovado ainda"} />}
          </>
        )}
        {visto && (
          <Janela espacada titulo={visto.nome} aoFechar={() => setAberto("")}>
            <small>{ROTULO[visto.situacao]}. Cadastro: {quando(visto.criado_em)}</small>
            {erro && <p className="erro" role="alert">{erro}</p>}
            {detalhes(visto)}
          </Janela>
        )}
        {documentos && <JanelaDocumentos id={documentos.id} nome={documentos.nome} aoFechar={() => setDocumentos(null)} />}
        {segundoPasso && <JanelaSegundoPasso aoFechar={() => setSegundoPasso(false)} aoMudar={() => void carregar()} />}
        {senha && <JanelaLinkSenha aoFechar={() => setSenha(false)} />}
        {anual?.anual && (
          <JanelaAnual loja={{ id: anual.id, nome: anual.nome, anual: anual.anual }} aoFechar={() => setAnual(null)} aoSalvar={async () => {
            setAnual(null);
            await carregar();
          }} />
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
