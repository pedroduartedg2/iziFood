import { Bell, BellRing, Check, CheckCheck, VolumeX, ChevronRight, ClipboardList, ChartNoAxesColumn, HandCoins, Pause, Plus, Store, UserRound, Utensils, Wallet } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useFotosDeQuemPediu } from "../componentes/Avatar";
import { BotaoAcao, Janela, Marca, Vazio, LinksLegais } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { Acertos } from "../componentes/Acertos";
import { Comanda, marcarImpressos, useImpressao, useImpressaoAutomatica } from "../componentes/Comanda";
import { CartaoEntregador, CartaoLoja, cobranca, esperaDesde, LinhaHistorico, type Online, trocoALevar } from "../componentes/CartaoPedido";
import { AppMudou, AvisosBloqueados, CartaoInstalar, ConviteInstalar, InstalarParaAvisos } from "../componentes/Instalar";
import { Ir } from "../componentes/Ir";
import { type Feito, Movimento } from "../componentes/Movimento";
import { SeletorUnidade } from "../componentes/SeletorUnidade";
import { PAINEL_DEMO } from "../lib/apps";
import { gravarImpressao, gravarNoBalcao, gravarVista, lerImpressao, lerNoBalcao, lerVista, type Vista } from "../lib/aparelho";
import { mostrarNaTela } from "../lib/destino";
import { ehHoje, minutosDesde, quando, reais } from "../lib/formato";
import { registrarAparelho, situacaoNotificacao, tocar, useSom } from "../lib/notificacoes";
import type { ContaMp } from "../lib/mercadoPago";
import { combina } from "../lib/texto";
import { chamar, mensagemDeErro, supabase } from "../lib/supabase";
import { type Acesso, type Aviso, type Conta, faltaPagar, type Fixo, finalizado, paraDepois, type Pedido, type Plano, ROTULO_PAPEL } from "../lib/tipos";
import { useRelogio, useTelaAcesa } from "../lib/telaAcesa";
import { useCatalogo } from "../lib/useCatalogo";
import { useDados } from "../lib/useDados";
import { BaixaEmVarios, daParaBaixar } from "./BaixaEmVarios";
import { Balcao, type Cobranca, CobrarPix, Receber } from "./Balcao";
import { BotaoConta } from "./Conta";
import { FormDocumentos, useDocumentos } from "./Documentos";
import { Campanhas } from "./Campanhas";
import { CampoDeBusca, Encerrados } from "./Encerrados";
import { Entregar } from "./Entregar";
import { FormPerfil } from "./FormPerfil";
import { Compartilhar, MeuCatalogo } from "./MeuCatalogo";
import { MinhaLoja } from "./MinhaLoja";
import { Aceitar, Atrasar, Pausar, Recusar, TirarItens } from "./NaCorreria";
import { NovoPedido } from "./NovoPedido";
import { PedidoFeito } from "./PedidoFeito";
import { Planilha } from "./Planilha";
import { anualAberta, JanelaPlano, noCartao, venceEm } from "./Plano";
import { Relatorio } from "./Relatorio";
import { Avaliacoes, Ganhos, Vendas } from "./Vendas";
import { LevarJuntas, Lista, MinhaRota, Saidas, TrocarVista, useJuntas } from "./VerPedidos";

type Etapa = "novos" | "preparo" | "prontos";
type Aba = "pedidos" | "balcao" | "catalogo" | "historico" | "perfil";

interface Confirmacao {
  titulo: string;
  texto: string;
  botao: string;
  perigo?: boolean;
  acao: () => Promise<unknown>;
}

/** Mexem em vários pedidos e devolvem os que ficaram de fora. */
const EM_GRUPO = ["dar_baixa", "sair_em_grupo", "chamar_em_grupo"];

const espera = (ms: number) => new Promise<void>((pronto) => setTimeout(pronto, ms));

/** O recado que aparece no cartão depois de cada ação. */
function oQueFoiFeito(funcao: string, parametros: Record<string, unknown>, p?: Pedido): Feito {
  const entregue = { titulo: "Pedido entregue", texto: "Está no histórico", encerrou: true };
  const semEntrega = { titulo: "Encerrado sem entrega", texto: "Está no histórico", neutro: true, encerrou: true };
  switch (funcao) {
    case "confirmar_pedido": return { titulo: "Pedido aceito", texto: p && faltaPagar(p) ? "Agora é esperar o pagamento" : p && paraDepois(p) ? "Ficou marcado para depois" : "Já pode preparar" };
    case "cancelar_pedido": return { titulo: p?.confirmado_em ? "Pedido cancelado" : "Pedido recusado", texto: "Está no histórico", neutro: true, encerrou: true };
    case "tirar_itens": return { titulo: "Pedido atualizado", texto: "Quem pediu recebe um aviso com o total novo" };
    case "avisar_atraso": return { titulo: "Aviso enviado", texto: "Quem pediu já vê a hora nova" };
    case "confirmar_pix": return { titulo: "Pagamento confirmado", texto: "Já pode preparar" };
    case "preparar_agora": return { titulo: "Foi para o preparo" };
    case "marcar_pronto": return { titulo: "Pedido pronto", texto: "Agora é só entregar no balcão" };
    case "chamar_entregador": return { titulo: "Chamando entregador", texto: "Você recebe um aviso quando alguém aceitar" };
    case "chamar_em_grupo": return { titulo: "Chamando entregador" };
    case "sair_em_grupo":
    case "sair_para_entrega": return { titulo: "Saiu para entrega" };
    case "trocar_entregador": return { titulo: "Chamando outra pessoa", texto: "Quem ia levar já foi avisado" };
    case "encerrar_entrega": return parametros.p_entregue ? entregue : semEntrega;
    case "entregar_no_balcao":
    case "dar_baixa": return entregue;
    case "recebi_dinheiro": return { titulo: "Dinheiro recebido", texto: "Acerto fechado" };
    case "nao_recebi_dinheiro": return { titulo: "Anotado", texto: "Confirme aqui quando receber", neutro: true };
    case "devolvi_dinheiro": return { titulo: "Devolução avisada", texto: "Falta a loja confirmar" };
    case "aceitar_juntos": return { titulo: "As entregas são suas", texto: "Vá até a loja" };
    case "aceitar_pedido": return { titulo: "A entrega é sua", texto: "Vá até a loja" };
    case "desistir_entrega": return { titulo: "Você desistiu da entrega", neutro: true };
    case "avancar_entrega": return parametros.p_status === "na_loja" ? { titulo: "A loja sabe que você chegou" }
      : parametros.p_status === "coletado" ? { titulo: "Pedido com você", texto: "Agora leve ao cliente" }
      : parametros.p_status === "entregue" ? { ...entregue, titulo: "Entrega concluída" } : semEntrega;
    default: return { titulo: "Feito" };
  }
}

export function Painel(props: {
  usuario: string;
  acesso: Acesso;
  acessos: Acesso[];
  abrir: (id: string) => void;
  recarregar: () => Promise<unknown>;
  /** O aviso que a pessoa tocou, aqui dentro ou na notificação do celular. */
  destino: Aviso | null;
  irPara: (aviso: Aviso) => void;
  aoChegar: () => void;
}) {
  const { usuario, acesso, acessos, abrir, recarregar, destino, irPara, aoChegar } = props;
  const { perfil, papel } = acesso;
  const [aba, setAba] = useState<Aba>(() => (lerNoBalcao() ? "balcao" : "pedidos"));
  const [emVendas, setEmVendas] = useState<"resumo" | "campanhas">("resumo");
  const [recebendo, setRecebendo] = useState<Pedido | null>(null);
  /** A lista vazia abre a escolha. Com pedidos, abre já na conferência. */
  const [busca, setBusca] = useState("");
  const [baixando, setBaixando] = useState<string[] | null>(null);
  const [vista, setVista] = useState(lerVista);
  const [entregando, setEntregando] = useState<Pedido | null>(null);
  const [revendo, setRevendo] = useState<Pedido | null>(null);
  /** A janela aberta sobre um pedido: recusar, tirar item ou avisar atraso. */
  const [mexendo, setMexendo] = useState<{ em: "recusar" | "tirar" | "atrasar"; id: string; aviso?: string } | null>(null);
  const [pausando, setPausando] = useState(false);
  /** No celular, com muitos pedidos, dá para ver uma etapa por vez. */
  const [etapa, setEtapa] = useState<Etapa | null>(null);
  const [cobrando, setCobrando] = useState<Cobranca | null>(null);
  const [contaMp, setContaMp] = useState<ContaMp | null>(null);
  const [avisosAbertos, setAvisosAbertos] = useState(false);
  const [criando, setCriando] = useState(false);
  const [confirmacao, setConfirmacao] = useState<Confirmacao | null>(null);
  const [notificacao, setNotificacao] = useState(situacaoNotificacao);
  const [recado, setRecado] = useState<{ titulo: string; corpo?: string; erro?: boolean; aviso?: Aviso } | null>(null);
  /** O que rolar até ficar à vista, assim que aparecer na tela. */
  const [foco, setFoco] = useState("");
  const [ajuste, setAjuste] = useState<"fixos" | "equipe" | "mercado-pago" | null>(null);
  const relogio = useRef<number>(undefined);
  const tela = useRef<HTMLElement>(null);
  /** Por pedido, porque dá para responder o próximo antes de o recado do primeiro sumir. */
  const [feitos, setFeitos] = useState<Record<string, Feito>>({});

  const mostrar = useCallback((r: NonNullable<typeof recado>) => {
    setRecado(r);
    clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => setRecado(null), r.aviso ? 8000 : r.corpo || r.erro ? 5000 : 2000);
  }, []);

  const catalogo = useCatalogo(perfil);
  const [conta, setConta] = useState<Conta | null>(null);
  const [contaAberta, setContaAberta] = useState(false);
  const [comanda, imprimir] = useImpressao();
  const [imprimeSozinha, setImprimeSozinha] = useState(lerImpressao);
  const [administra, setAdministra] = useState(false);
  const [online, setOnline] = useState<Online | null>(null);
  const [fixos, setFixos] = useState<Fixo[]>([]);
  const [plano, setPlano] = useState<Plano | null>(null);
  const [planoAberto, setPlanoAberto] = useState(false);
  const { situacao: documentos, recarregar: recarregarDocumentos } = useDocumentos(papel === "entregador");
  const [editandoDocumentos, setEditandoDocumentos] = useState(false);

  const recarregarFixos = useCallback(async () => {
    if (papel === "entregador") return;
    await chamar<Fixo[]>("listar_fixos", { p_empresa_id: perfil.id }).then(setFixos, () => {});
  }, [papel, perfil.id]);
  const recarregarPlano = useCallback(async () => {
    if (papel !== "dono") return;
    await chamar<Plano>("cobranca_da_loja", { p_empresa_id: perfil.id }).then(setPlano, () => {});
  }, [papel, perfil.id]);
  const recarregarContaMp = useCallback(async () => {
    if (papel === "entregador") return;
    await chamar<ContaMp | null>("mercado_pago", { p_empresa_id: perfil.id }).then(setContaMp, () => {});
  }, [papel, perfil.id]);
  useEffect(() => {
    void recarregarFixos();
    void recarregarPlano();
    void recarregarContaMp();
  }, [recarregarFixos, recarregarPlano, recarregarContaMp]);

  const { pedidos, acertos, avisos, novos: novosPorUnidade, semConexao, atualizar, marcarLidos } = useDados(usuario, perfil, (aviso) => {
    mostrar({ titulo: aviso.titulo, corpo: aviso.corpo, aviso });
    if (aviso.tipo === "cadastro") void recarregar();
    if (aviso.tipo === "equipe") void recarregarFixos();
    if (aviso.tipo === "pix") void recarregarContaMp();
    if (["fatura", "preco", "anual"].includes(aviso.tipo)) void recarregarPlano();
  });
  const empresa = perfil.tipo === "empresa";
  useImpressaoAutomatica(empresa && imprimeSozinha, pedidos, comanda, imprimir);
  const temBalcao = empresa && perfil.situacao === "aprovado" && Boolean(catalogo.loja) && catalogo.produtos.length > 0;
  const atual = aba === "balcao" && !temBalcao ? "pedidos" : aba;
  const naoLidos = avisos.filter((a) => !a.lido_em).length;

  useEffect(() => {
    registrarAparelho().catch((e) => console.error("push", e));
    chamar<string | null>("entrada_do_admin").then((entrada) => setAdministra(Boolean(entrada)), () => {});
  }, []);

  /** Devolve um texto só quando o servidor pede para a pessoa corrigir algo ali mesmo. */
  const executar = async (funcao: string, parametros: Record<string, unknown>): Promise<string | void> => {
    let ficaram: string[] = [];
    try {
      setRecado(null);
      const recusa = await chamar<unknown>(funcao, parametros);
      if (funcao === "avancar_entrega" && typeof recusa === "string") return recusa; // o código não bateu
      if (EM_GRUPO.includes(funcao)) ficaram = recusa as string[];
    } catch (e) {
      setEntregando(null);
      setMexendo(null);
      mostrar({ titulo: (e as Error).message, erro: true });
      return atualizar();
    }
    // A pessoa vê o que fez em cima do cartão, e só então ele vai para o lugar novo.
    const ids = ((parametros.p_ids as string[] | undefined) ?? [String(parametros.p_id)]).filter((id) => !ficaram.includes(id));
    if (funcao === "dar_baixa") {
      setBaixando(null);
    }
    if (EM_GRUPO.includes(funcao)) {
      const numeros = (pedidos ?? []).filter((p) => ficaram.includes(p.id)).map((p) => `nº ${p.numero}`).join(", ");
      mostrar({
        titulo: funcao === "dar_baixa" ? (ids.length === 1 ? "1 pedido encerrado" : ids.length ? `${ids.length} pedidos encerrados` : "Nenhum pedido foi encerrado")
          : funcao === "sair_em_grupo" ? `${ids.length === 1 ? "1 pedido saiu" : `${ids.length} pedidos saíram`}${parametros.p_quem ? ` com ${String(parametros.p_quem)}` : ""}`
          : `Chamando entregador para ${ids.length === 1 ? "1 pedido" : `${ids.length} pedidos`}`,
        ...(ficaram.length ? { corpo: `Ficou de fora: ${numeros}. Já tinha mudado em outro aparelho.`, erro: !ids.length } : {}),
      });
    }
    const feito = oQueFoiFeito(funcao, parametros, pedidos?.find((p) => p.id === ids[0]));
    const marcar = (f?: Feito) => setFeitos((atuais) => {
      const outros = Object.entries(atuais).filter(([id]) => !ids.includes(id));
      return Object.fromEntries([...outros, ...(f ? ids.map((id) => [id, f] as const) : [])]);
    });
    setConfirmacao(null);
    setRecebendo(null);
    setEntregando(null);
    setMexendo(null);
    if (parametros.p_esgotado) void catalogo.recarregar();
    marcar(feito);
    const lido = espera(feito.texto ? 720 : 600);
    await Promise.all([atualizar(lido), lido]);
    marcar({ ...feito, saindo: true });
    void espera(500).then(() => marcar());
  };

  /** Cada aviso abre onde ele se resolve: o pedido, o acerto, a fatura ou o ajuste. */
  async function levarAte({ id, tipo, titulo, pedido_id, empresa_id }: Aviso) {
    setRecado(null);
    setBusca("");
    setAvisosAbertos(false);
    setContaAberta(false);
    setConfirmacao(null);
    setEntregando(null);
    setRevendo(null);
    setMexendo(null);
    setBaixando(null);
    setPausando(false);
    setEtapa(null);
    setEditandoDocumentos(false);
    setPlanoAberto(false);
    if (id) void marcarLidos(id);
    if (pedido_id) {
      // Nas saídas só aparece quem vai para a rua.
      setVista((v) => (v === "saidas" ? "quadro" : v));
      void atualizar();
      const { data: p, error } = await supabase.from("pedidos").select("status, devolver_centavos, acertado_em").eq("id", pedido_id).maybeSingle();
      if (!p && !error) {
        setAba("pedidos");
        return mostrar({ titulo: tipo === "nova_entrega" || tipo === "entrega_esperando" ? "Esta entrega já foi para outra pessoa" : "Este pedido não está mais aqui" });
      }
      const encerrado = Boolean(p && finalizado(p.status));
      const acertar = encerrado && Boolean(p!.devolver_centavos) && !p!.acertado_em;
      setAba(encerrado && !acertar ? "historico" : "pedidos");
      return setFoco(acertar ? "acertos" : `pedido-${pedido_id}`);
    }
    const dono = papel === "dono";
    const ajustar = tipo === "equipe" && empresa_id ? (titulo.includes("entregador") ? "fixos" : dono ? "equipe" : null)
      : tipo === "pix" && dono ? "mercado-pago" : null;
    const faturas = dono && ["fatura", "preco", "anual"].includes(tipo);
    setAba(ajustar || faturas ? "perfil" : "pedidos");
    setAjuste(ajustar);
    setPlanoAberto(faturas);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (!destino) return;
    aoChegar();
    void levarAte(destino);
  }, [destino]);
  // Sem lista de dependências: o pedido pode demorar a chegar, e a tela dele também.
  useEffect(() => {
    const alvo = foco && document.getElementById(foco);
    if (!alvo) return;
    setFoco("");
    mostrarNaTela(alvo);
  });

  // Quem foi liberar os avisos nas configurações volta e encontra a tela certa.
  useEffect(() => {
    if (notificacao !== "bloqueada") return;
    const conferir = () => {
      const agora = situacaoNotificacao();
      if (document.visibilityState !== "visible" || agora === "bloqueada") return;
      setNotificacao(agora);
      if (agora === "ativa") void registrarAparelho().catch((e) => console.error("push", e));
    };
    document.addEventListener("visibilitychange", conferir);
    window.addEventListener("focus", conferir);
    return () => {
      document.removeEventListener("visibilitychange", conferir);
      window.removeEventListener("focus", conferir);
    };
  }, [notificacao]);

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
    const { error } = await supabase.from("perfis").update({ online: !perfil.online }).eq("id", perfil.id);
    if (error) {
      mostrar({ titulo: mensagemDeErro(error), erro: true });
      return recarregarDocumentos(); // a CNH pode ter vencido com o app aberto
    }
    await recarregar();
    await atualizar();
  }

  const ativos = (pedidos ?? [])
    .filter((p) => !finalizado(p.status))
    // Quem espera há mais tempo vem primeiro, e antes de todos quem ainda não teve resposta.
    .sort((a, b) => Number(Boolean(a.confirmado_em)) - Number(Boolean(b.confirmado_em)) || esperaDesde(a).localeCompare(esperaDesde(b)));
  const fotos = useFotosDeQuemPediu(empresa ? ativos.filter((p) => p.origem === "catalogo").map((p) => p.id) : []);
  const marcados = ativos.filter(paraDepois).sort((a, b) => a.agendado_para!.localeCompare(b.agendado_para!));
  const baixaveis = empresa ? ativos.filter(daParaBaixar) : [];
  const novos = Object.values(novosPorUnidade).reduce((soma, n) => soma + n, 0);
  const aguardando = empresa ? (novosPorUnidade[perfil.id] ?? 0) : 0;
  const outrasComNovos = acessos.filter((a) => a.perfil.id !== perfil.id && novosPorUnidade[a.perfil.id]);

  // Um toque só passa batido na correria da cozinha: repete até a loja responder.
  useEffect(() => {
    if (!novos) return;
    const alarme = setInterval(tocar, 8000);
    return () => clearInterval(alarme);
  }, [novos]);

  const juntas = useJuntas(empresa ? [] : ativos.filter((p) => p.status === "buscando"), empresa ? [] : ativos.filter((p) => p.entregador_id === perfil.id));

  const pausadaAte = empresa && catalogo.loja?.aberta && catalogo.loja.pausada_ate && Date.parse(catalogo.loja.pausada_ate) > Date.now() ? catalogo.loja.pausada_ate : null;
  useRelogio(ativos.length > 0 || Boolean(pausadaAte));
  const som = useSom();
  useTelaAcesa(empresa && !PAINEL_DEMO && (ativos.length > 0 || Boolean(catalogo.loja?.aberta)));

  const historico = (pedidos ?? []).filter((p) => finalizado(p.status));

  const procurando = empresa && ativos.some((p) => p.status === "buscando");
  useEffect(() => {
    if (!procurando) return;
    const contar = () => chamar<Online>("entregadores_online", { p_empresa_id: perfil.id }).then(setOnline, () => {});
    void contar();
    const relogio = setInterval(contar, 15_000);
    return () => clearInterval(relogio);
  }, [procurando, perfil.id]);

  async function alternarLoja() {
    const loja = catalogo.loja!;
    const { error } = await supabase.from("lojas").update({ aberta: !loja.aberta }).eq("id", loja.id);
    if (error) return mostrar({ titulo: mensagemDeErro(error), erro: true });
    catalogo.setLoja({ ...loja, aberta: !loja.aberta, pausada_ate: null });
  }

  /** null: volta a receber agora. */
  async function pausar(minutos: number | null) {
    const loja = catalogo.loja!;
    try {
      const pausada_ate = await chamar<string | null>("pausar_loja", { p_empresa_id: loja.id, p_minutos: minutos });
      catalogo.setLoja({ ...loja, pausada_ate });
      mostrar(pausada_ate ? { titulo: `Pedidos pausados até ${quando(pausada_ate)}`, corpo: "Depois disso, a loja volta sozinha." } : { titulo: "A loja voltou a receber pedidos" });
    } catch (e) {
      mostrar({ titulo: (e as Error).message, erro: true });
    }
    setPausando(false);
  }

  const acerto = <Acertos pedidos={acertos} feitos={feitos} tipo={perfil.tipo} executar={executar} confirmar={setConfirmacao} />;

  /** Na porta do cliente, quem leva é o entregador ou a própria loja. */
  function encerramento(p: Pedido, naRua: boolean, semEntrega: string, encerrar: (entregue: boolean) => Promise<unknown>, aoEntregar?: () => void) {
    const { texto, cobrar } = cobranca(p);
    return (
      <>
        <button className={`botao ${naRua ? "principal" : "secundario"}`} onClick={aoEntregar ?? (() =>
          setConfirmacao({
            titulo: `Entregou para ${p.cliente?.nome ?? "o cliente"}?`,
            texto: cobrar ? `${texto}. Só confirme depois de receber.` : "O pedido já está pago.",
            botao: "Sim, entreguei",
            acao: () => encerrar(true),
          }))}>
          Entreguei
        </button>
        <button className="botao texto" onClick={() =>
          setConfirmacao({
            titulo: "Não conseguiu entregar?",
            texto: `Tente ligar para o cliente antes. ${semEntrega}`,
            botao: "Encerrar sem entregar",
            perigo: true,
            acao: () => encerrar(false),
          })}>
          Não consegui entregar
        </button>
      </>
    );
  }

  /** Quem pegou o pedido não deu mais notícia: a loja fecha a entrega por ele. */
  function fecharPorQuemSumiu(p: Pedido) {
    const encerrar = (p_entregue: boolean) => () => executar("encerrar_entrega", { p_id: p.id, p_entregue });
    const dinheiro = p.pagamento === "dinheiro" ? ` O dinheiro que está com ${p.entregador_nome} fica para acertar.` : "";
    return (
      <>
        <button className="botao secundario" onClick={() =>
          setConfirmacao({
            titulo: "O pedido já chegou?",
            texto: `Confirme antes com ${p.cliente?.nome ?? "o cliente"}. ${p.entregador_nome} recebe um aviso.${dinheiro}`,
            botao: "Sim, já chegou",
            acao: encerrar(true),
          })}>
          O cliente já recebeu
        </button>
        <button className="botao texto" onClick={() =>
          setConfirmacao({
            titulo: "O pedido não foi entregue?",
            texto: `Tente ligar para ${p.entregador_nome} antes. O cliente é avisado na hora.`,
            botao: "Encerrar sem entregar",
            perigo: true,
            acao: encerrar(false),
          })}>
          Não foi entregue
        </button>
      </>
    );
  }

  /** agora: o próximo passo, sempre à vista. mais: o que só faz falta de vez em quando, e abre com os detalhes. */
  function acoesLoja(p: Pedido, naRua: boolean): { agora: ReactNode; mais?: ReactNode } {
    const id = { p_id: p.id };
    const valor = reais(p.cliente?.valor_centavos ?? 0);
    // Quem pediu pelo app lê o motivo na tela dele. No balcão e no pedido lançado à mão, basta confirmar.
    const cancelar = (rotulo: string, titulo: string, texto: string) => (
      <button className="botao texto" onClick={() => p.origem === "catalogo"
        ? setMexendo({ em: "recusar", id: p.id, aviso: texto })
        : setConfirmacao({ titulo, texto, botao: rotulo, perigo: true, acao: () => executar("cancelar_pedido", id) })}>
        {rotulo}
      </button>
    );
    const faltou = daParaTirar(p) && (
      <button className="botao texto" onClick={() => setMexendo({ em: "tirar", id: p.id })}>Faltou um item</button>
    );
    const atrasar = p.previsto_para && !(p.retirada && p.pronto) && (
      <button className="botao secundario" onClick={() => setMexendo({ em: "atrasar", id: p.id })}>Avisar que vai demorar</button>
    );
    const volta = (x: Pedido) => x.reservado ? "O cartão do cliente não é cobrado."
      : x.pix_automatico ? `${x.pagamento === "credito" ? "O valor" : "O Pix"} de ${valor} volta sozinho para quem pagou.` : "";
    if (!p.confirmado_em) {
      return {
        agora: <Aceitar pedido={p} ultimo={ultimoTempo(p.retirada)} executar={executar} />,
        mais: (
          <div className="lado-a-lado junto">
            {faltou}
            {cancelar("Recusar pedido", `Recusar o pedido nº ${p.numero}?`, volta(p) || "O cliente é avisado na hora.")}
          </div>
        ),
      };
    }
    if (p.status === "coletado") {
      if (!p.entrega_propria) return minutosDesde(p.atualizado_em) >= 40 ? { agora: fecharPorQuemSumiu(p), mais: atrasar } : { agora: null, mais: <>{atrasar}{fecharPorQuemSumiu(p)}</> };
      return {
        agora: encerramento(p, naRua, "O cliente é avisado na hora.", (entregue) => executar("encerrar_entrega", { ...id, p_entregue: entregue })),
        mais: atrasar,
      };
    }
    const balcao = p.origem === "balcao";
    const cancelamento = <>{atrasar}{faltou}{cancelar(
      "Cancelar pedido",
      `Cancelar o pedido nº ${p.numero}?`,
      p.pix_automatico ? volta(p)
        : balcao ? (p.pago_em ? `Lembre de devolver ${valor}.` : "Ele sai da lista e não conta nas vendas.")
        : p.pix_confirmado_em
        ? `Lembre de devolver ${p.pagamento === "credito" ? "o valor" : "o Pix"} de ${valor} para ${p.cliente?.nome}.`
        : p.entregador_nome ? `${p.entregador_nome} recebe um aviso na hora.` : "O cliente é avisado na hora.",
    )}</>;
    if (p.status === "aceito" || p.status === "na_loja") {
      const trocar = (
        <button className="botao secundario" onClick={() =>
          setConfirmacao({
            titulo: `Trocar ${p.entregador_nome}?`,
            texto: `${p.entregador_nome} recebe um aviso para não vir mais, e os outros são chamados na hora. Se ninguém puder, você mesmo leva.`,
            botao: "Chamar outra pessoa",
            acao: () => executar("trocar_entregador", id),
          })}>
          Trocar de entregador
        </button>
      );
      return minutosDesde(p.atualizado_em) >= 15 ? { agora: trocar, mais: cancelamento } : { agora: null, mais: <>{trocar}{cancelamento}</> };
    }
    const recebido = p.status === "recebido";
    const falta = faltaPagar(p);
    const depois = marcados.includes(p);
    const todosDaCidade = (
      <BotaoAcao classe="secundario" acao={() => executar("chamar_entregador", id)}>
        {p.pronto ? "Chamar todos da cidade" : "Pronto, chamar todos da cidade"}
      </BotaoAcao>
    );
    /** A loja escolheu, nos ajustes, não usar os entregadores do iziFood. Os que ela convidou continuam valendo. */
    const semApp = Boolean(catalogo.loja?.entrega_propria);
    const lojaLeva = recebido && (p.entrega_propria || semApp);
    const levar = (
      <button className={lojaLeva ? "botao principal" : "botao secundario"} onClick={() =>
        setConfirmacao({
          titulo: "O pedido já está saindo?",
          texto: `${p.cliente?.nome} recebe um aviso de que o pedido está a caminho.`,
          botao: "Sim, saiu para entrega",
          acao: () => executar("sair_para_entrega", id),
        })}>
        {lojaLeva ? "Saiu para entrega" : "Nós vamos levar"}
      </button>
    );
    if (p.status === "buscando") return { agora: <>{p.so_fixos && !semApp && todosDaCidade}{levar}</>, mais: cancelamento };
    if (falta) {
      // Com o Pix automático, confirmar à mão cancela o código do app. Fica guardado, e só para quem responde pela loja.
      const automatico = Boolean(contaMp);
      const pode = p.pagamento === "pix" && (!automatico || papel === "dono" || papel === "gerente");
      const recebi = pode && (
        <button className={automatico ? "botao texto" : "botao principal"} onClick={() =>
          setConfirmacao(automatico ? {
            titulo: "O Pix caiu por fora do app?",
            texto: `Quando a pessoa paga pelo código do iziFood, o pedido anda sozinho: não toque aqui. Só confirme se você viu ${valor} no app do seu banco. O código do iziFood é cancelado.`,
            botao: "Vi no banco, confirmar",
            perigo: true,
            acao: () => executar("confirmar_pix", id),
          } : {
            titulo: `O Pix de ${valor} caiu na sua conta?`,
            texto: "Confira no app do seu banco antes de confirmar.",
            botao: "Sim, recebi",
            acao: () => executar("confirmar_pix", id),
          })}>
          {automatico ? "O Pix caiu por fora do app" : "Recebi o Pix"}
        </button>
      );
      return automatico && !p.pix_informado_em ? { agora: null, mais: <>{recebi}{cancelamento}</> } : { agora: recebi, mais: cancelamento };
    }
    if (depois) {
      return { agora: <BotaoAcao classe="secundario" acao={() => executar("preparar_agora", id)}>Preparar agora</BotaoAcao>, mais: cancelamento };
    }
    if (p.retirada) {
      return {
        agora: p.pronto ? (
          <button className="botao principal" onClick={() => {
            if (balcao && !p.pago_em) return setRecebendo(p);
            const { texto, cobrar } = cobranca(p);
            setConfirmacao({
              titulo: balcao ? `Entregou o pedido nº ${p.numero}?` : `Entregou para ${p.cliente?.nome}?`,
              texto: cobrar ? `${texto}. Só confirme depois de receber.` : "O pedido já está pago.",
              botao: "Sim, entreguei",
              acao: () => executar("entregar_no_balcao", id),
            });
          }}>
            {balcao && !p.pago_em ? "Receber e entregar" : p.mesa ? `Entreguei na mesa ${p.mesa}` : p.no_local ? "Cliente recebeu" : "Cliente retirou"}
          </button>
        ) : <BotaoAcao classe="principal" acao={() => executar("marcar_pronto", id)}>{p.no_local ? "Pronto para servir" : "Pronto para retirar"}</BotaoAcao>,
        mais: cancelamento,
      };
    }
    const pronto = (classe: string, rotulo: string, extra = {}) => (
      <BotaoAcao classe={classe} acao={() => executar("chamar_entregador", { ...id, ...extra })}>{rotulo}</BotaoAcao>
    );
    const meus = (classe: string) => pronto(classe, "Pronto, chamar meus entregadores", { p_so_fixos: true });
    if (lojaLeva) {
      return { agora: levar, mais: <>{fixos.length > 0 && meus("secundario")}{!semApp && (fixos.length ? todosDaCidade : pronto("secundario", "Pronto, chamar entregador"))}{cancelamento}</> };
    }
    return fixos.length
      ? { agora: meus("principal"), mais: <>{todosDaCidade}{levar}{cancelamento}</> }
      : { agora: pronto("principal", "Pronto, chamar entregador"), mais: <>{levar}{cancelamento}</> };
  }

  /** Ainda na cozinha, e feito pelo cardápio: pedido lançado à mão não tem os itens separados. */
  const daParaTirar = (p: Pedido) => p.origem === "catalogo" && p.status === "recebido" && !p.pronto && !(p.pix_informado_em && !p.pix_confirmado_em);
  /** Quantos minutos a loja prometeu da última vez. */
  const ultimoTempo = (retirada: boolean) => (pedidos ?? []).filter((p) => p.previsao_minutos && p.retirada === retirada)
    .reduce<Pedido | null>((m, p) => (!m || p.confirmado_em! > m.confirmado_em! ? p : m), null)?.previsao_minutos ?? null;

  function acoesEntregador(p: Pedido, naRua: boolean) {
    const id = { p_id: p.id };
    const avancar = (p_status: string) => () => executar("avancar_entrega", { ...id, p_status });
    const desistir = (
      <button className="botao texto desistir" onClick={() =>
        setConfirmacao({
          titulo: "Desistir desta entrega?",
          texto: "A loja será avisada e outro entregador será chamado.",
          botao: "Desistir da entrega",
          perigo: true,
          acao: () => executar("desistir_entrega", id),
        })}>
        Desistir
      </button>
    );
    switch (p.status) {
      case "buscando":
        return <BotaoAcao classe="principal" acao={() => executar("aceitar_pedido", id)}>Aceitar entrega</BotaoAcao>;
      case "aceito":
        return <><BotaoAcao classe={naRua ? "principal" : "secundario"} acao={avancar("na_loja")}>Cheguei na loja</BotaoAcao>{desistir}</>;
      case "na_loja": {
        const troco = trocoALevar(p);
        if (!troco) return <><BotaoAcao classe="principal" acao={avancar("coletado")}>Peguei o pedido</BotaoAcao>{desistir}</>;
        const pegar = (p_troco_da_loja: boolean) => () =>
          executar("avancar_entrega", { ...id, p_status: "coletado", p_troco_da_loja });
        return (
          <>
            <BotaoAcao classe="principal" acao={pegar(true)}>Peguei, com {reais(troco)} de troco</BotaoAcao>
            <BotaoAcao classe="secundario" acao={pegar(false)}>Peguei, o troco é meu</BotaoAcao>
            {desistir}
          </>
        );
      }
      default:
        return encerramento(p, naRua, "A loja será avisada para combinar a devolução.", (entregue) => executar("avancar_entrega", { ...id, p_status: entregue ? "entregue" : "nao_entregue" }),
          // Só quem pediu pelo app tem código.
          p.origem === "catalogo" ? () => setEntregando(p) : undefined);
    }
  }

  /** No computador cada etapa é uma coluna. No celular viram uma lista só, na mesma ordem, com um filtro quando enche. */
  function quadro(itens: Pedido[]) {
    const novo = (p: Pedido) => !p.confirmado_em || faltaPagar(p);
    const saindo = (p: Pedido) => p.pronto || p.status === "coletado";
    const grupos = ([
      ["novos", "Novos", itens.filter(novo)],
      ["preparo", "Em preparo", itens.filter((p) => !novo(p) && !saindo(p))],
      ["prontos", "Prontos e a caminho", itens.filter((p) => !novo(p) && saindo(p))],
    ] as const);
    const escolhida = itens.length > 5 && grupos.some(([qual, , grupo]) => qual === etapa && grupo.length) ? etapa : null;
    const trocar = (nova: Vista) => {
      setVista(nova);
      gravarVista(nova);
    };
    const vistas = <TrocarVista vista={vista} mudar={trocar} />;
    if (vista === "saidas") {
      const nomes = [...new Set((pedidos ?? []).flatMap((p) => p.levado_por ?? []))].slice(0, 6);
      return (
        <>
          {vistas}
          <Saidas pedidos={itens} nomes={nomes} temFixos={fixos.length > 0} semApp={Boolean(catalogo.loja?.entrega_propria)} aoVerQuadro={() => trocar("quadro")}
            sair={(p_ids, p_quem) => executar("sair_em_grupo", { p_ids, p_quem: p_quem.trim() || null })}
            chamar={(p_ids, p_so_fixos) => executar("chamar_em_grupo", { p_ids, p_so_fixos })} darBaixa={setBaixando}
            empresa={papel === "dono" || papel === "gerente" ? perfil.id : null} />
        </>
      );
    }
    return (
      <>
        {vistas}
        {itens.length > 5 && (
          <div className={vista === "lista" ? "filtros" : "filtros so-celular"} role="group" aria-label="Ver uma etapa">
            <button aria-pressed={!escolhida} onClick={() => setEtapa(null)}>Todos {itens.length}</button>
            {grupos.map(([qual, nome, grupo]) => grupo.length > 0 && (
              <button key={qual} aria-pressed={escolhida === qual} onClick={() => setEtapa(qual)}>{qual === "prontos" ? "Prontos" : nome} {grupo.length}</button>
            ))}
          </div>
        )}
        {vista === "lista" ? (
          <Lista pedidos={escolhida ? grupos.find(([qual]) => qual === escolhida)![2] : itens} feitos={feitos} acao={(p) => acoesLoja(p, false).agora}
            cartao={cartaoLoja} darBaixa={setBaixando} />
        ) : <>
        {baixaveis.length > 1 && (
          <button className="botao secundario pequeno dar-baixa" onClick={() => setBaixando([])}><CheckCheck aria-hidden /> Dar baixa em vários</button>
        )}
        <div className="quadro" data-etapa={escolhida ?? undefined}>
          {grupos.map(([qual, nome, grupo]) => (
            <section key={nome} aria-label={nome} data-qual={qual}>
              <h2>{nome} <span key={grupo.length}>{grupo.length}</span></h2>
              {cartoes(grupo)}
            </section>
          ))}
        </div>
        </>}
      </>
    );
  }

  function achados(texto: string) {
    const agora = ativos.filter((p) => combina(texto, p));
    return (
      <>
        {agora.length > 0 && (
          <section className="grupo">
            <h2>Em andamento</h2>
            <Lista pedidos={agora} feitos={feitos} acao={(p) => acoesLoja(p, false).agora} cartao={cartaoLoja} darBaixa={setBaixando} />
          </section>
        )}
        <section className="grupo">
          <h2>Encerrados</h2>
          <Encerrados pedidos={historico} empresa={perfil.id} aoAbrir={setRevendo} procurado={texto} />
        </section>
      </>
    );
  }

  const cartaoLoja = (p: Pedido, aoRecolher?: () => void) => (
    <CartaoLoja key={p.id} pedido={p} online={online} semApp={Boolean(catalogo.loja?.entrega_propria)} foto={fotos[p.id]} feito={feitos[p.id]} aoRecolher={aoRecolher}
      pixAutomatico={Boolean(contaMp)} aoImprimir={() => imprimir(p)} mais={acoesLoja(p, false).mais}>{(naRua) => acoesLoja(p, naRua).agora}</CartaoLoja>
  );
  const cartoes = (itens: Pedido[]) => (
    <div className="cartoes">
      {itens.map((p) => {
        if (!empresa) return <CartaoEntregador key={p.id} pedido={p} feito={feitos[p.id]}>{(naRua) => acoesEntregador(p, naRua)}</CartaoEntregador>;
        return cartaoLoja(p);
      })}
    </div>
  );

  function primeirosPassos() {
    const { loja, produtos } = catalogo;
    const monta = papel === "dono" || papel === "gerente";
    if (!monta) return <Vazio titulo="Loja em preparação">Os pedidos aparecem aqui quando a loja abrir.</Vazio>;
    const passos = [
      { feito: Boolean(loja), texto: "Criar seu catálogo", botao: "Criar catálogo", acao: () => setAba("catalogo") },
      { feito: produtos.length > 0, texto: "Colocar o primeiro produto", botao: "Adicionar produto", acao: () => setAba("catalogo") },
      { feito: perfil.situacao === "aprovado", texto: "Cadastro aprovado pelo iziFood" },
      { feito: Boolean(loja?.aberta), texto: "Abrir a loja", botao: "Abrir a loja", acao: alternarLoja },
    ];
    const proximo = passos.find((x) => !x.feito);
    return (
      <section className="cartao">
        <h1>Vamos começar</h1>
        <ol className="etapas">
          {passos.map((x) => (
            <li key={x.texto} className={x.feito ? "feita" : ""} aria-current={x === proximo ? "step" : undefined}>
              <span>{x.feito && <Check aria-hidden />}</span>{x.texto}
            </li>
          ))}
        </ol>
        {proximo?.acao
          ? <BotaoAcao classe="principal" acao={async () => void (await proximo.acao())}>{proximo.botao}</BotaoAcao>
          : <p className="observacao">Estamos conferindo seu cadastro. Você recebe um aviso e um e-mail assim que for aprovado.</p>}
        {perfil.situacao === "aprovado" && !catalogo.loja?.entrega_propria && (
          <button className="botao texto" onClick={() => setCriando(true)}>Só quero chamar um entregador</button>
        )}
      </section>
    );
  }

  function telaPedidos() {
    if (perfil.situacao === "bloqueado" && !ativos.length) {
      return <>{acerto}<Vazio titulo="Cadastro suspenso">Fale com o iziFood para entender o motivo.</Vazio></>;
    }
    if (!pedidos) return <Esqueleto como="pedidos" />;
    if (empresa) {
      const { loja, produtos, agora } = catalogo;
      if (loja === undefined && !catalogo.falhou) return <Esqueleto como="pedidos" />;
      const montada = loja && produtos.length > 0 && perfil.situacao === "aprovado";
      if (!ativos.length && !acertos.length && (!montada || (!loja.aberta && !historico.length))) return primeirosPassos();
      return (
        <>
          <div className="comando">
            {loja && (
              <div className="ligar">
                <button className="chave" role="switch" aria-checked={loja.aberta && !pausadaAte} onClick={() => (pausadaAte ? pausar(null) : alternarLoja())}>
                  <span>
                    <b>{!loja.aberta || plano?.em_atraso ? "Loja fechada" : pausadaAte ? "Pedidos pausados" : agora && !agora.aberta ? "Fora do horário" : "Loja aberta"}</b>
                    <small>
                      {!loja.aberta ? "Toque para receber pedidos"
                        : plano?.em_atraso ? (plano.anual?.vencido ? "Volta assim que o plano for renovado" : "Volta assim que a fatura for paga")
                        : pausadaAte ? `Volta às ${quando(pausadaAte)}. Toque para voltar agora`
                        : agora && !agora.aberta ? (agora.abre ? `Abre sozinha ${agora.abre}` : (papel === "dono" ? "Confira o horário em Loja" : "Fale com quem é dono da loja"))
                        : loja.horarios ? "Fecha sozinha" : "Recebendo pedidos"}
                    </small>
                  </span>
                  <i />
                </button>
                {loja.aberta && !pausadaAte && !plano?.em_atraso && (!agora || agora.aberta) && (
                  <button className="botao secundario" onClick={() => setPausando(true)}><Pause /> Pausar</button>
                )}
              </div>
            )}
            <div className="titulo-acao">
              <h1>Pedidos</h1>
              <button className="botao secundario pequeno" onClick={() => setCriando(true)}><Plus /> Anotar pedido</button>
            </div>
          </div>
          {(ativos.length > 1 || historico.length > 0) && <CampoDeBusca valor={busca} mudar={setBusca} />}
          {busca.trim() ? achados(busca) : <>
          {acerto}
          {ativos.length > marcados.length ? quadro(ativos.filter((p) => !marcados.includes(p))) : !marcados.length && (
            <div className="vazio">
              <h2>Nenhum pedido agora</h2>
              <p>Quando chegar, o app toca e o pedido aparece aqui.</p>
              {loja?.aberta && !pausadaAte && <Compartilhar loja={loja} nome={perfil.nome} mostrar={mostrar} />}
            </div>
          )}
          {marcados.length > 0 && (
            <>
              <div>
                <h2>Marcados para depois</h2>
                <small>Você recebe um aviso 50 minutos antes de cada um.</small>
              </div>
              {cartoes(marcados)}
            </>
          )}
          </>}
        </>
      );
    }
    const minhas = ativos.filter((p) => p.entregador_id === perfil.id).sort((a, b) => (a.parada ?? 99) - (b.parada ?? 99));
    const comigo = minhas.filter((p) => p.status === "coletado");
    const rota = comigo.length > 1 && <MinhaRota pedidos={comigo} aoSeguir={atualizar} />;
    const abertas = ativos.filter((p) => p.status === "buscando");
    const pares = juntas.filter((j) => !j.com);
    const combina = new Map(juntas.flatMap((j) => (j.com ? [[j.ids[0]!, minhas.find((p) => p.id === j.com)] as const] : [])));
    if (!documentos) return <>{rota}{cartoes(minhas)}{acerto}<Esqueleto como="cartoes" /></>;
    if (documentos.pendencia) {
      return (
        <>
          {rota}{cartoes(minhas)}
          {acerto}
          <section className="cartao">
            <h1>{documentos.documentos ? "Atualize seu cadastro" : "Complete seu cadastro"}</h1>
            <p>{documentos.documentos ? documentos.pendencia : "Falta só isto para você poder fazer entregas."}</p>
            <FormDocumentos usuario={usuario} veiculo={perfil.veiculo} atual={documentos.documentos} aoSalvar={async () => {
              await Promise.all([recarregar(), recarregarDocumentos()]);
              window.scrollTo(0, 0);
            }} />
            {(perfil.veiculo === "moto" || perfil.veiculo === "carro") && (
              <button className="botao texto" onClick={() => setAba("perfil")}>Não tenho CNH: entrego de bicicleta ou a pé</button>
            )}
          </section>
        </>
      );
    }
    if (perfil.situacao === "pendente") {
      return (
        <>
          {rota}{cartoes(minhas)}
          {acerto}
          <Vazio titulo="Cadastro em análise">
            Estamos conferindo seus dados. Assim que for aprovado, você recebe um aviso e um e-mail e já pode fazer entregas.
          </Vazio>
        </>
      );
    }
    return (
      <>
        {/* Com entrega na mão, o próximo passo vem primeiro. */}
        {rota}{cartoes(minhas)}
        {acerto}
        {conta && !conta.foto && !minhas.length && (
          <div className="faixa">
            <span>Coloque sua foto. Quem pediu vê quem está levando e fica mais tranquilo.</span>
            <button className="botao secundario pequeno" onClick={() => setContaAberta(true)}>Colocar foto</button>
          </div>
        )}
        <button className="chave" role="switch" aria-checked={perfil.online} onClick={alternarOnline}>
          <span>
            <b>{perfil.online ? "Você está online" : "Você está offline"}</b>
            <small>{perfil.online ? "Recebendo novas entregas" : "Toque para receber entregas"}</small>
          </span>
          <i />
        </button>
        {perfil.online && (abertas.length ? <>
          <h2>Disponíveis agora</h2>
          {pares.map((j) => (
            <LevarJuntas key={j.ids.join()} pedidos={j.ids.map((id) => abertas.find((p) => p.id === id)!)} minutos={j.minutos}>
              <BotaoAcao classe="principal" acao={() => executar("aceitar_juntos", { p_ids: j.ids })}>Aceitar as duas</BotaoAcao>
            </LevarJuntas>
          ))}
          <div className="cartoes">
            {abertas.toSorted((a, b) => Number(combina.has(b.id)) - Number(combina.has(a.id))).map((p) => (
              <CartaoEntregador key={p.id} pedido={p} feito={feitos[p.id]} combina={combina.get(p.id)}>{(naRua) => acoesEntregador(p, naRua)}</CartaoEntregador>
            ))}
          </div>
        </> : !minhas.length && (
          <Vazio titulo="Nenhuma entrega agora">Deixe o app aberto. Quando uma loja chamar, ele toca.</Vazio>
        ))}
      </>
    );
  }

  function telaHistorico() {
    if (!pedidos) return <Esqueleto />;
    const hoje = historico.filter((p) => p.status === "entregue" && ehHoje(p.atualizado_em));
    const total = hoje.reduce((soma, p) => soma + (p.cliente?.valor_centavos ?? 0), 0);
    const gere = papel === "dono" || papel === "gerente";
    const troca = gere && (
      <div className="troca" role="group" aria-label="O que ver">
        {([["resumo", "Resumo"], ["campanhas", "Campanhas"]] as const).map(([valor, nome]) => (
          <button key={valor} aria-pressed={emVendas === valor} onClick={() => setEmVendas(valor)}>{nome}</button>
        ))}
      </div>
    );
    if (gere && emVendas === "campanhas") {
      return <>{troca}<Campanhas empresa={perfil.id} loja={catalogo.loja} nome={perfil.nome} mostrar={mostrar}
        versao={historico.reduce((m, p) => (p.atualizado_em > m ? p.atualizado_em : m), "")} /></>;
    }
    if (!historico.length) return <>{troca}<Vazio titulo="Nada por aqui ainda">{empresa ? "Suas vendas e os pedidos encerrados aparecem" : "Seus ganhos e as entregas feitas aparecem"} nesta tela.</Vazio></>;
    const ultimo = historico.reduce((m, p) => (p.atualizado_em > m ? p.atualizado_em : m), "");
    return <>
      {troca}
      <div className={gere ? "duas" : "grupo"}>
        {gere ? (
          <div className="grupo">
            <Vendas empresa={perfil.id} versao={ultimo} />
            <Relatorio empresa={perfil.id} nome={perfil.nome} />
            <Avaliacoes empresa={perfil.id} versao={ultimo} />
            <Planilha empresa={perfil.id} />
          </div>
        ) : !empresa ? <Ganhos versao={`${ultimo} ${acertos.length}`} esperando={acertos.filter((p) => p.status === "entregue")} /> : <div className="resumo">
          <span>Vendas de hoje</span>
          <b>{reais(total)}</b>
          <small>{hoje.length === 1 ? "1 pedido entregue" : `${hoje.length} pedidos entregues`}, já com a taxa de entrega</small>
        </div>}
        <section className="grupo">
          <h2>{empresa ? "Pedidos encerrados" : "Entregas encerradas"}</h2>
          {empresa
            ? <Encerrados pedidos={historico} empresa={perfil.id} aoAbrir={setRevendo} />
            : <ul className="linhas">{historico.map((p) => <LinhaHistorico key={p.id} pedido={p} papel={perfil.tipo} />)}</ul>}
        </section>
      </div>
    </>;
  }

  const emQual = mexendo && ativos.find((p) => p.id === mexendo.id);
  return (
    <div className="painel">
      <header className="topo">
        <Marca />
        <nav aria-label="Principal">
          {([
            ["pedidos", empresa ? "Pedidos" : "Entregas", ClipboardList],
            ...(temBalcao ? ([["balcao", "Balcão", HandCoins]] as const) : []),
            ...(empresa ? ([["catalogo", "Catálogo", Utensils]] as const) : []),
            ["historico", empresa ? "Vendas" : "Ganhos", empresa ? ChartNoAxesColumn : Wallet],
            ["perfil", empresa ? "Loja" : "Perfil", empresa ? Store : UserRound],
          ] as const).map(([valor, nome, Icone]) => (
            <button key={valor} className={valor === "historico" && Object.values(feitos).some((f) => f.encerrou && f.saindo) ? "recebeu" : undefined} aria-current={atual === valor ? "page" : undefined} onClick={() => {
              setAba(valor);
              setFoco("");
              if (temBalcao && (valor === "balcao" || valor === "pedidos")) gravarNoBalcao(valor === "balcao");
              window.scrollTo(0, 0);
            }}>
              <Icone /> {nome}
              {valor === "pedidos" && aguardando > 0 && <em key={aguardando}>{aguardando}<span className="so-leitor"> esperando resposta</span></em>}
            </button>
          ))}
        </nav>
        <div className="cantos">
          <button
            className="icone sino"
            aria-label={naoLidos ? `Avisos, ${naoLidos} não lidos` : "Avisos"}
            onClick={() => setAvisosAbertos(true)}
          >
            <Bell />
            {naoLidos > 0 && <span>{naoLidos > 9 ? "9+" : naoLidos}</span>}
          </button>
          {!PAINEL_DEMO && <BotaoConta
            usuario={usuario}
            papeis={acessos.map((a) => a.papel === "entregador" ? "Entregador" : `${ROTULO_PAPEL[a.papel]}, ${a.perfil.nome}`)}
            versao={perfil.tipo === "entregador" ? perfil.nome : ""}
            aoMudar={recarregar}
            aoCarregar={setConta}
            aberta={contaAberta}
            setAberta={setContaAberta}
          >
            {administra && <Link className="botao secundario" to="/admin">Administrar o iziFood</Link>}
            <Ir app="cliente" className="botao secundario" to="/">Fazer um pedido</Ir>
          </BotaoConta>}
        </div>
      </header>

      <main ref={tela} className={empresa ? undefined : "estreito"}>
        {acessos.length > 1 && (
          <SeletorUnidade acessos={acessos} atual={perfil.id} logoAtual={catalogo.loja?.logo} conta={conta} novos={novosPorUnidade} abrir={abrir} />
        )}
        {outrasComNovos.map(({ perfil: p }) => (
          <div key={p.id} className="faixa">
            <span><b>{p.nome}</b> tem {novosPorUnidade[p.id] === 1 ? "1 pedido novo" : `${novosPorUnidade[p.id]} pedidos novos`}</span>
            <button className="botao principal pequeno" onClick={() => abrir(p.id)}>Ver</button>
          </div>
        ))}
        {plano?.em_atraso && (
          <div className="faixa">
            <span>{plano.anual?.vencido ? <><b>Seu plano anual venceu.</b> A loja não recebe pedidos novos até a renovação.</> : "Seu catálogo está fechado por fatura em atraso."}</span>
            <button className="botao principal pequeno" onClick={() => setPlanoAberto(true)}>{plano.anual?.vencido ? "Renovar" : "Pagar"}</button>
          </div>
        )}
        {plano?.anual && !plano.em_atraso && plano.anual.dias <= 7 && !anualAberta(plano)?.informada_em && !noCartao(plano, anualAberta(plano)) && (
          <div className="faixa">
            <span>Seu plano anual {venceEm(plano.anual.dias)}. Depois disso, a loja para de receber pedidos.</span>
            <button className="botao principal pequeno" onClick={() => setPlanoAberto(true)}>Renovar</button>
          </div>
        )}
        <AppMudou para={empresa ? "loja" : "entregador"} />
        {semConexao && <p className="faixa" role="status">Sem conexão. Os dados podem estar desatualizados.</p>}
        {!som && (empresa ? Boolean(catalogo.loja?.aberta) || ativos.length > 0 : perfil.online) && (
          <button className="faixa som" onClick={() => setTimeout(tocar, 150)}>
            <VolumeX aria-hidden />
            <span><b>O som está desligado.</b> Toque aqui para ouvir {empresa ? "os pedidos novos" : "as entregas novas"}.</span>
          </button>
        )}
        {notificacao === "pedir" && (
          <div className="faixa">
            <BellRing />
            <span>{empresa ? "Saiba na hora quando chegar um pedido." : "Saiba na hora quando surgir uma entrega."}</span>
            <BotaoAcao classe="secundario pequeno" acao={ativarNotificacoes}>Ativar avisos</BotaoAcao>
          </div>
        )}
        {notificacao === "bloqueada" && (
          <AvisosBloqueados para={empresa ? "loja" : "entregador"} />
        )}
        {notificacao === "instalar" && (
          <InstalarParaAvisos para={empresa ? "loja" : "entregador"} />
        )}

        {atual === "pedidos" && <Movimento area={tela}>{telaPedidos()}</Movimento>}
        {atual === "balcao" && (
          <Balcao perfil={perfil} loja={catalogo.loja!} catalogo={catalogo} mostrar={mostrar} aoVender={atualizar}
            pixAutomatico={Boolean(contaMp)} aoCobrar={setCobrando} />
        )}
        {atual === "catalogo" && <MeuCatalogo acesso={acesso} catalogo={catalogo} mostrar={mostrar} />}
        {atual === "historico" && telaHistorico()}
        {atual === "perfil" && (
          <>
            {empresa ? (
              <MinhaLoja
                usuario={usuario}
                acesso={acesso}
                acessos={acessos}
                catalogo={catalogo}
                fixos={fixos}
                recarregarFixos={recarregarFixos}
                plano={plano}
                recarregarPlano={recarregarPlano}
                contaMp={contaMp}
                recarregarContaMp={recarregarContaMp}
                abrir={abrir}
                recarregar={recarregar}
                mostrar={mostrar}
                imprimeSozinha={imprimeSozinha}
                setImprimeSozinha={(ligada) => {
                  if (ligada) marcarImpressos(pedidos ?? []);
                  gravarImpressao(ligada);
                  setImprimeSozinha(ligada);
                }}
                imprimir={imprimir}
                ajuste={ajuste}
                aoAbrirAjuste={() => setAjuste(null)}
              />
            ) : (
              <section className="cartao">
                <FormPerfil usuario={usuario} perfil={perfil} aoSalvar={async () => {
                  await Promise.all([recarregar(), recarregarDocumentos()]);
                  mostrar({ titulo: "Perfil salvo" });
                }} />
                {documentos?.documentos && (
                  <button className="botao secundario" onClick={() => setEditandoDocumentos(true)}>CNH, contato e seguro</button>
                )}
              </section>
            )}
            {!PAINEL_DEMO && <CartaoInstalar para={empresa ? "loja" : "entregador"} />}
            <LinksLegais />
          </>
        )}
      </main>
      {atual !== "balcao" && atual !== "perfil" && !PAINEL_DEMO && <ConviteInstalar para={empresa ? "loja" : "entregador"} />}

      {editandoDocumentos && documentos && (
        <Janela titulo="CNH, contato e seguro" aoFechar={() => setEditandoDocumentos(false)}>
          <FormDocumentos usuario={usuario} veiculo={perfil.veiculo} atual={documentos.documentos} aoSalvar={async () => {
            await Promise.all([recarregar(), recarregarDocumentos()]);
            setEditandoDocumentos(false);
            mostrar({ titulo: "Dados salvos" });
          }} />
        </Janela>
      )}

      {comanda && <Comanda pedido={comanda} />}

      {criando && (
        <NovoPedido
          empresa={perfil.id}
          local={perfil}
          temFixos={fixos.length > 0}
          temBalcao={temBalcao}
          loja={catalogo.loja ?? null}
          produtos={catalogo.produtos}
          aoFechar={() => setCriando(false)}
          aoCriar={(chamou) => {
            setCriando(false);
            mostrar({ titulo: chamou ? "Pedido criado, chamando entregadores" : "Pedido salvo" });
            void atualizar();
          }}
        />
      )}

      {planoAberto && plano && (
        <JanelaPlano plano={plano} empresa={perfil.id} recarregar={recarregarPlano} aoFechar={() => setPlanoAberto(false)} />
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
                <li key={a.id}>
                  <button className={a.lido_em ? "linha" : "linha nova"} onClick={() => {
                    setAvisosAbertos(false);
                    void marcarLidos();
                    irPara(a);
                  }}>
                    <div><b>{a.titulo}</b><span>{a.corpo}</span></div>
                    <small>{quando(a.criado_em)}</small>
                    <ChevronRight aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : <Vazio titulo="Nenhum aviso ainda" />}
        </Janela>
      )}

      {entregando && (
        <Entregar pedido={entregando} aoFechar={() => setEntregando(null)} entregar={(codigo) =>
          executar("avancar_entrega", { p_id: entregando.id, p_status: "entregue", ...(codigo ? { p_codigo: codigo } : { p_sem_codigo: true }) })} />
      )}

      {pausando && <Pausar pausar={pausar} aoFechar={() => setPausando(false)} />}
      {emQual && (mexendo!.em === "recusar"
        ? <Recusar pedido={emQual} aviso={mexendo!.aviso!} executar={executar} aoFechar={() => setMexendo(null)}
            aoTirar={daParaTirar(emQual) ? () => setMexendo({ em: "tirar", id: emQual.id }) : undefined} />
        : mexendo!.em === "tirar" ? <TirarItens pedido={emQual} executar={executar} aoFechar={() => setMexendo(null)} />
        : <Atrasar pedido={emQual} executar={executar} aoFechar={() => setMexendo(null)} />)}

      {revendo && (
        <PedidoFeito pedido={revendo} podeBloquear={papel === "dono" || papel === "gerente"} aoImprimir={() => imprimir(revendo)} aoFechar={() => setRevendo(null)} mostrar={mostrar} />
      )}

      {baixando && (
        <BaixaEmVarios pedidos={baixaveis} inicio={baixando} fora={ativos.length - baixaveis.length} aoFechar={() => setBaixando(null)}
          darBaixa={(p_ids, p_pagamento) => executar("dar_baixa", { p_ids, p_pagamento })} />
      )}

      {recebendo && (
        <Receber pedido={recebendo} aoFechar={() => setRecebendo(null)} aoReceber={async (p_pagamento) => {
          if (p_pagamento === "pix" && contaMp) {
            setCobrando({ id: recebendo.id, numero: recebendo.numero, centavos: recebendo.cliente?.valor_centavos ?? 0, entregar: true });
            return setRecebendo(null);
          }
          await executar("entregar_no_balcao", { p_id: recebendo.id, p_pagamento });
          setRecebendo((aberto) => (aberto === recebendo ? null : aberto));
        }} />
      )}

      {cobrando && (
        <CobrarPix {...cobrando} perfil={perfil} loja={catalogo.loja ?? null} atualizar={atualizar} aoFechar={() => setCobrando(null)}
          aoEntregar={(p_pagamento) => chamar("entregar_no_balcao", { p_id: cobrando.id, p_pagamento })} />
      )}

      {confirmacao && (
        <Janela titulo={confirmacao.titulo} aoFechar={() => setConfirmacao(null)}>
          <p>{confirmacao.texto}</p>
          <div className="acoes">
            <BotaoAcao classe={confirmacao.perigo ? "perigo" : "principal"} acao={async () => { await confirmacao.acao(); setConfirmacao((aberta) => (aberta === confirmacao ? null : aberta)); }}>
              {confirmacao.botao}
            </BotaoAcao>
            <button className="botao texto" onClick={() => setConfirmacao(null)}>Voltar</button>
          </div>
        </Janela>
      )}

      <div className="recados" aria-live="assertive">
        {recado && (
          <button className={recado.erro ? "falha" : recado.aviso ? "abre" : ""} onClick={() => {
            setRecado(null);
            if (recado.aviso) irPara(recado.aviso);
          }}>
            <b>{recado.titulo}</b>
            {recado.corpo && <span className="copiavel">{recado.corpo}</span>}
            {recado.aviso && <ChevronRight aria-label="Abrir" />}
          </button>
        )}
      </div>
    </div>
  );
}
