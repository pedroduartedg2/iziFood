import { Bell, BellRing, ClipboardList, History, Plus, UserRound, Utensils } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BotaoAcao, Carregando, Janela, Vazio } from "../componentes/Base";
import { CartaoPedido, LinhaHistorico } from "../componentes/CartaoPedido";
import { ehHoje, quando, reais } from "../lib/formato";
import { desligarAparelho, registrarAparelho, situacaoNotificacao, tocar } from "../lib/notificacoes";
import { chamar, mensagemDeErro, supabase } from "../lib/supabase";
import { type Pedido, type Perfil, finalizado } from "../lib/tipos";
import { useDados } from "../lib/useDados";
import logo from "../logo.svg";
import { FormPerfil } from "./FormPerfil";
import { MeuCatalogo } from "./MeuCatalogo";
import { NovoPedido } from "./NovoPedido";

type Aba = "pedidos" | "catalogo" | "historico" | "perfil";
interface Confirmacao {
  titulo: string;
  texto: string;
  botao: string;
  acao: () => Promise<void>;
}

export function Painel({ perfil, setPerfil }: { perfil: Perfil; setPerfil: (p: Perfil) => void }) {
  const [aba, setAba] = useState<Aba>("pedidos");
  const [avisosAbertos, setAvisosAbertos] = useState(false);
  const [criando, setCriando] = useState(false);
  const [confirmacao, setConfirmacao] = useState<Confirmacao | null>(null);
  const [notificacao, setNotificacao] = useState(situacaoNotificacao);
  const [recado, setRecado] = useState<{ titulo: string; corpo?: string; erro?: boolean } | null>(null);
  const relogio = useRef<number>(undefined);

  const mostrar = useCallback((r: NonNullable<typeof recado>) => {
    setRecado(r);
    clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => setRecado(null), 6000);
  }, []);

  const { pedidos, avisos, semConexao, atualizar, marcarLidos } = useDados(perfil, mostrar);
  const naoLidos = avisos.filter((a) => !a.lido_em).length;
  const empresa = perfil.tipo === "empresa";

  useEffect(() => {
    registrarAparelho().catch((e) => console.error("push", e));
  }, []);

  const executar = async (funcao: string, parametros: Record<string, unknown>) => {
    try {
      await chamar(funcao, parametros);
    } catch (e) {
      mostrar({ titulo: (e as Error).message, erro: true });
    }
    await atualizar();
  };

  async function ativarNotificacoes() {
    await Notification.requestPermission();
    setNotificacao(situacaoNotificacao());
    try {
      await registrarAparelho();
    } catch (e) {
      console.error("push", e);
      mostrar({ titulo: "Não foi possível ativar neste aparelho. Os avisos só chegam com o app aberto.", erro: true });
    }
  }

  async function alternarOnline() {
    const { data, error } = await supabase
      .from("perfis")
      .update({ online: !perfil.online })
      .eq("id", perfil.id)
      .select()
      .single();
    if (error) return mostrar({ titulo: mensagemDeErro(error), erro: true });
    setPerfil(data as Perfil);
    await atualizar();
  }

  async function sair() {
    // Offline, o entregador para de ser chamado depois de sair.
    if (perfil.online) await supabase.from("perfis").update({ online: false }).eq("id", perfil.id);
    await desligarAparelho().catch((e) => console.error("push", e));
    await supabase.auth.signOut();
  }

  const ativos = (pedidos ?? [])
    .filter((p) => !finalizado(p.status))
    .sort((a, b) => Number(Boolean(a.confirmado_em)) - Number(Boolean(b.confirmado_em)));
  const novos = empresa ? ativos.filter((p) => !p.confirmado_em).length : 0;

  // Um toque só passa batido na correria da cozinha: repete até a loja responder.
  useEffect(() => {
    if (!novos) return;
    const alarme = setInterval(tocar, 8000);
    return () => clearInterval(alarme);
  }, [novos]);

  const historico = (pedidos ?? []).filter((p) => finalizado(p.status));

  function acoes(p: Pedido) {
    const id = { p_id: p.id };
    if (empresa) {
      const nome = p.entregador_nome;
      if (!p.confirmado_em) {
        return (
          <>
            <BotaoAcao classe="principal" acao={() => executar("confirmar_pedido", id)}>Aceitar pedido</BotaoAcao>
            <BotaoAcao classe="secundario" acao={() => executar("chamar_entregador", id)}>
              Aceitar e chamar entregador
            </BotaoAcao>
            <button
              className="botao texto"
              onClick={() =>
                setConfirmacao({
                  titulo: `Recusar o pedido nº ${p.numero}?`,
                  texto: "O cliente verá que a loja não pôde atender.",
                  botao: "Recusar pedido",
                  acao: () => executar("cancelar_pedido", id),
                })
              }
            >
              Recusar
            </button>
          </>
        );
      }
      return (
        <>
          {p.status === "recebido" && (
            <BotaoAcao classe="principal" acao={() => executar("chamar_entregador", id)}>Chamar entregador</BotaoAcao>
          )}
          {!p.pronto && p.status !== "coletado" && (
            <BotaoAcao classe={p.status === "recebido" ? "secundario" : "principal"} acao={() => executar("marcar_pronto", id)}>
              Pedido está pronto
            </BotaoAcao>
          )}
          {p.status !== "coletado" && (
            <button
              className="botao texto"
              onClick={() =>
                setConfirmacao({
                  titulo: `Cancelar o pedido nº ${p.numero}?`,
                  texto: nome ? `${nome} será avisado na hora.` : "Ele sai da lista dos entregadores.",
                  botao: "Cancelar pedido",
                  acao: () => executar("cancelar_pedido", id),
                })
              }
            >
              Cancelar pedido
            </button>
          )}
        </>
      );
    }
    const avancar = (p_status: string) => () => executar("avancar_entrega", { ...id, p_status });
    const desistir = (
      <button
        className="botao texto"
        onClick={() =>
          setConfirmacao({
            titulo: "Desistir desta entrega?",
            texto: "A loja será avisada e outro entregador será chamado.",
            botao: "Desistir da entrega",
            acao: () => executar("desistir_entrega", id),
          })
        }
      >
        Desistir
      </button>
    );
    switch (p.status) {
      case "buscando":
        return <BotaoAcao classe="principal" acao={() => executar("aceitar_pedido", id)}>Aceitar entrega</BotaoAcao>;
      case "aceito":
        return <><BotaoAcao classe="principal" acao={avancar("na_loja")}>Cheguei na loja</BotaoAcao>{desistir}</>;
      case "na_loja":
        return <><BotaoAcao classe="principal" acao={avancar("coletado")}>Peguei o pedido</BotaoAcao>{desistir}</>;
      default:
        return (
          <>
            <BotaoAcao classe="principal" acao={avancar("entregue")}>Entreguei ao cliente</BotaoAcao>
            <button
              className="botao texto"
              onClick={() =>
                setConfirmacao({
                  titulo: "Não conseguiu entregar?",
                  texto: "A loja será avisada para combinar a devolução com você.",
                  botao: "Encerrar sem entregar",
                  acao: avancar("nao_entregue"),
                })
              }
            >
              Não consegui entregar
            </button>
          </>
        );
    }
  }

  const lista = (itens: Pedido[]) => (
    <div className="cartoes">
      {itens.map((p) => (
        <CartaoPedido key={p.id} pedido={p} papel={perfil.tipo}>{acoes(p)}</CartaoPedido>
      ))}
    </div>
  );

  function telaPedidos() {
    if (!pedidos) return <Carregando />;
    if (empresa) {
      return ativos.length ? lista(ativos) : (
        <Vazio titulo="Nenhum pedido em andamento">
          Crie um pedido para chamar os entregadores online em {perfil.cidade}.
        </Vazio>
      );
    }
    const minhas = ativos.filter((p) => p.entregador_id === perfil.id);
    const abertas = ativos.filter((p) => p.status === "buscando");
    return (
      <>
        <button className="chave" role="switch" aria-checked={perfil.online} onClick={alternarOnline}>
          <span>
            <b>{perfil.online ? "Você está online" : "Você está offline"}</b>
            <small>{perfil.online ? `Recebendo entregas em ${perfil.cidade}` : "Toque para receber entregas"}</small>
          </span>
          <i />
        </button>
        {minhas.length > 0 && <><h2>Em andamento</h2>{lista(minhas)}</>}
        {perfil.online && (
          <>
            <h2>Disponíveis</h2>
            {abertas.length ? lista(abertas) : (
              <Vazio titulo="Nenhuma entrega agora">Assim que uma loja chamar, você recebe um aviso.</Vazio>
            )}
          </>
        )}
      </>
    );
  }

  function telaHistorico() {
    if (!pedidos) return <Carregando />;
    const hoje = historico.filter((p) => p.status === "entregue" && ehHoje(p.atualizado_em));
    const total = hoje.reduce((soma, p) => soma + p.taxa_centavos, 0);
    if (!historico.length) return <Vazio titulo="Nada por aqui ainda">Os pedidos encerrados aparecem nesta tela.</Vazio>;
    return (
      <>
        <div className="resumo">
          <span>{empresa ? "Gasto com entregas hoje" : "Ganhos de hoje"}</span>
          <b>{reais(total)}</b>
          <small>{hoje.length === 1 ? "1 entrega concluída" : `${hoje.length} entregas concluídas`}</small>
        </div>
        <ul className="linhas">
          {historico.map((p) => <LinhaHistorico key={p.id} pedido={p} papel={perfil.tipo} />)}
        </ul>
      </>
    );
  }

  return (
    <div className="painel">
      <header className="topo">
        <img src={logo} alt="iziFood" height={30} />
        <nav aria-label="Principal">
          {([
            ["pedidos", empresa ? "Pedidos" : "Entregas", ClipboardList],
            ...(empresa ? ([["catalogo", "Catálogo", Utensils]] as const) : []),
            ["historico", "Histórico", History],
            ["perfil", "Perfil", UserRound],
          ] as const).map(([valor, nome, Icone]) => (
            <button key={valor} aria-current={aba === valor ? "page" : undefined} onClick={() => setAba(valor)}>
              <Icone /> {nome}
            </button>
          ))}
        </nav>
        <button
          className="icone sino"
          aria-label={naoLidos ? `Avisos, ${naoLidos} não lidos` : "Avisos"}
          onClick={() => setAvisosAbertos(true)}
        >
          <Bell />
          {naoLidos > 0 && <span>{naoLidos > 9 ? "9+" : naoLidos}</span>}
        </button>
      </header>

      <main>
        {semConexao && <p className="faixa" role="status">Sem conexão. Os dados podem estar desatualizados.</p>}
        {notificacao === "pedir" && (
          <div className="faixa">
            <BellRing />
            <span>{empresa ? "Saiba na hora quando a entrega andar." : "Saiba na hora quando surgir uma entrega."}</span>
            <BotaoAcao classe="principal pequeno" acao={ativarNotificacoes}>Ativar avisos</BotaoAcao>
          </div>
        )}
        {notificacao === "bloqueada" && (
          <p className="faixa">Os avisos estão bloqueados. Libere as notificações deste site nas configurações do navegador.</p>
        )}
        {notificacao === "instalar" && (
          <p className="faixa">Para receber avisos no iPhone, toque em Compartilhar e em Adicionar à Tela de Início.</p>
        )}

        {aba === "pedidos" && telaPedidos()}
        {aba === "catalogo" && <MeuCatalogo perfil={perfil} mostrar={mostrar} />}
        {aba === "historico" && telaHistorico()}
        {aba === "perfil" && (
          <section className="cartao">
            <FormPerfil
              usuario={perfil.id}
              perfil={perfil}
              aoSalvar={(novo) => {
                setPerfil(novo);
                mostrar({ titulo: "Perfil salvo" });
              }}
            />
            <BotaoAcao classe="texto" acao={sair}>Sair da conta</BotaoAcao>
          </section>
        )}
      </main>

      {empresa && aba === "pedidos" && (
        <button className="botao principal flutuante" onClick={() => setCriando(true)}><Plus /> Novo pedido</button>
      )}

      {criando && (
        <NovoPedido
          aoFechar={() => setCriando(false)}
          aoCriar={(chamou) => {
            setCriando(false);
            mostrar({ titulo: chamou ? "Pedido criado, chamando entregadores" : "Pedido salvo" });
            void atualizar();
          }}
        />
      )}

      {avisosAbertos && (
        <Janela
          titulo="Avisos"
          aoFechar={() => {
            setAvisosAbertos(false);
            void marcarLidos();
          }}
        >
          {avisos.length ? (
            <ul className="linhas">
              {avisos.map((a) => (
                <li key={a.id} className={a.lido_em ? "linha" : "linha nova"}>
                  <div><b>{a.titulo}</b><span>{a.corpo}</span></div>
                  <small>{quando(a.criado_em)}</small>
                </li>
              ))}
            </ul>
          ) : <Vazio titulo="Nenhum aviso ainda" />}
        </Janela>
      )}

      {confirmacao && (
        <Janela titulo={confirmacao.titulo} aoFechar={() => setConfirmacao(null)}>
          <p>{confirmacao.texto}</p>
          <div className="acoes">
            <BotaoAcao classe="perigo" acao={async () => { await confirmacao.acao(); setConfirmacao(null); }}>
              {confirmacao.botao}
            </BotaoAcao>
            <button className="botao texto" onClick={() => setConfirmacao(null)}>Voltar</button>
          </div>
        </Janela>
      )}

      <div className="recados" aria-live="assertive">
        {recado && (
          <button className={recado.erro ? "falha" : ""} onClick={() => setRecado(null)}>
            <b>{recado.titulo}</b>
            {recado.corpo && <span>{recado.corpo}</span>}
          </button>
        )}
      </div>
    </div>
  );
}
