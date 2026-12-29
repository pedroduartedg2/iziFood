import { useState } from "react";
import { BotaoAcao, Janela } from "../componentes/Base";
import { Escolha } from "../componentes/Campos";
import { esperaDesde, trocoALevar } from "../componentes/CartaoPedido";
import { duracao, minutosDesde, reais } from "../lib/formato";
import { faltaPagar, ondeCome, paraDepois, type Pedido } from "../lib/tipos";
import { FORMAS } from "./Balcao";

/** Aceito, com o pagamento em ordem e sem entregador do app a caminho da loja: dá para encerrar direto. */
export const daParaBaixar = (p: Pedido) =>
  Boolean(p.confirmado_em) && ["recebido", "buscando", "coletado"].includes(p.status) && !paraDepois(p) && (p.origem === "balcao" || !faltaPagar(p));

const emAberto = (p: Pedido) => p.origem === "balcao" && !p.pago_em;
export const quantos = (n: number) => (n === 1 ? "1 pedido" : `${n} pedidos`);
export const valor = (p: Pedido) => p.cliente?.valor_centavos ?? 0;
export const somar = (lista: Pedido[]) => lista.reduce((soma, p) => soma + valor(p), 0);

export function comoPagou(p: Pedido) {
  if (emAberto(p)) return "Falta receber";
  if (p.origem !== "balcao" && (p.pagamento === "dinheiro" || p.pagamento === "cartao")) return p.pagamento === "dinheiro" ? "Dinheiro" : "Cartão";
  return "Já pago";
}

/** Depois da correria: a loja marca o que já foi entregue e encerra tudo com uma confirmação. */
export function BaixaEmVarios(props: {
  pedidos: Pedido[];
  /** Os que estão na tela de pedidos e não dá para encerrar por aqui. */
  fora: number;
  /** Já escolhidos em outra tela: começa pela conferência. */
  inicio?: string[];
  aoFechar: () => void;
  darBaixa: (ids: string[], pagamento: string | null) => Promise<unknown>;
}) {
  const [marcados, setMarcados] = useState<string[]>(props.inicio ?? []);
  const [conferindo, setConferindo] = useState(Boolean(props.inicio?.length));
  const [forma, setForma] = useState<(typeof FORMAS)[number][0] | "">("");
  const [erro, setErro] = useState("");
  const escolhidos = props.pedidos.filter((p) => marcados.includes(p.id));
  const grupos = ([
    ["A caminho", (p: Pedido) => p.status === "coletado"],
    ["Para comer no local", (p: Pedido) => Boolean(p.no_local)],
    ["Para retirar", (p: Pedido) => p.status !== "coletado" && p.retirada && !p.no_local],
    ["Em preparo", (p: Pedido) => p.status !== "coletado" && !p.retirada],
  ] as const).map(([nome, cabe]) => [nome, props.pedidos.filter(cabe)] as const).filter(([, lista]) => lista.length);
  const marcar = (ids: string[], sim: boolean) => setMarcados((atuais) => [...atuais.filter((id) => !ids.includes(id)), ...(sim ? ids : [])]);

  // Com o entregador do app, o troco entra no acerto dele.
  const troco = escolhidos.reduce((soma, p) => soma + (p.status === "coletado" && !p.entregador_id ? trocoALevar(p) : 0), 0);

  if (conferindo && escolhidos.length) {
    const comEntregador = escolhidos.filter((p) => p.entregador_id);
    const daLoja = escolhidos.filter((p) => !p.entregador_id);
    const abertos = escolhidos.filter(emAberto);
    const contas = ([
      ["Dinheiro", daLoja.filter((p) => comoPagou(p) === "Dinheiro")],
      ["Cartão na maquininha", daLoja.filter((p) => comoPagou(p) === "Cartão")],
      ["Com quem entregou", comEntregador.filter((p) => comoPagou(p) !== "Já pago")],
      ["Já pagos", escolhidos.filter((p) => comoPagou(p) === "Já pago")],
      ["Balcão, falta receber", abertos],
    ] as const).filter(([, lista]) => lista.length);
    return (
      <Janela key="conferir" titulo={`Dar baixa em ${quantos(escolhidos.length)}?`} aoFechar={() => setConferindo(false)}>
        <div className="varios">
          <ul className="nomes">{escolhidos.map((p) => <li key={p.id}>nº {p.numero}, {p.cliente?.nome}</li>)}</ul>
          <div>
            <h3>Confira o que você recebeu</h3>
            <dl className="contas-baixa">
              {contas.map(([nome, lista]) => <div key={nome}><dt>{nome}<small>{quantos(lista.length)}</small></dt><dd>{reais(somar(lista))}</dd></div>)}
              <div className="total"><dt>Total</dt><dd>{reais(somar(escolhidos))}</dd></div>
            </dl>
            {troco > 0 && <small>Mais {reais(troco)} do troco que saiu da loja.</small>}
          </div>
          {abertos.length > 0 && (
            <>
              <Escolha rotulo={abertos.length === 1 ? `Como pagou o nº ${abertos[0]!.numero}, do balcão?` : `Como pagaram os ${abertos.length} do balcão?`}
                valor={forma} opcoes={FORMAS} aoMudar={(f) => { setForma(f); setErro(""); }} />
              {abertos.length > 1 && <small>Se cada um pagou de um jeito, volte e dê baixa neles separados.</small>}
            </>
          )}
          <p>Eles vão para o histórico, e quem pediu pelo app é avisado que chegou.{comEntregador.length > 0 && ` Quem levou também recebe um aviso${comEntregador.some((p) => p.pagamento === "dinheiro") ? ", e o dinheiro fica para acertar" : ""}.`} Não dá para desfazer.</p>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="acoes">
            <BotaoAcao classe="principal" acao={async () => {
              if (abertos.length && !forma) return setErro("Escolha como pagaram no balcão.");
              await props.darBaixa(escolhidos.map((p) => p.id), abertos.length ? forma : null);
            }}>{escolhidos.length === 1 ? "Sim, foi entregue" : "Sim, todos foram entregues"}</BotaoAcao>
            <button className="botao texto" onClick={() => setConferindo(false)}>Voltar</button>
          </div>
        </div>
      </Janela>
    );
  }

  return (
    <Janela key="escolher" espacada titulo="Dar baixa em vários" aoFechar={props.aoFechar}>
      <p>Marque os que já foram entregues.</p>
      {grupos.map(([nome, lista]) => {
        const ids = lista.map((p) => p.id);
        const todos = ids.every((id) => marcados.includes(id));
        return (
          <section key={nome} className="baixa" aria-label={nome}>
            <div className="titulo-acao">
              <h3>{nome}</h3>
              {lista.length > 1 && <button className="botao texto" onClick={() => marcar(ids, !todos)}>{todos ? "Desmarcar" : `Marcar os ${lista.length}`}</button>}
            </div>
            <ul>
              {lista.map((p) => (
                <li key={p.id}>
                  <label>
                    <input type="checkbox" checked={marcados.includes(p.id)} onChange={(e) => marcar([p.id], e.target.checked)} />
                    <span>
                      <b>{p.cliente?.nome}</b>
                      <small>nº {p.numero}, {p.origem === "balcao" ? "balcão" : p.no_local ? ondeCome(p).toLowerCase() : p.retirada ? "vai buscar" : p.destino_bairro}, há {duracao(Math.max(1, minutosDesde(esperaDesde(p))))}</small>
                      {(p.entregador_nome ?? p.levado_por) && <small>Com {p.entregador_nome ?? p.levado_por}</small>}
                    </span>
                    <span><b>{reais(valor(p))}</b><small>{comoPagou(p)}</small></span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {props.fora > 0 && (
        <small>{props.fora === 1 ? "1 pedido não aparece" : `${props.fora} pedidos não aparecem`} aqui: ainda sem aceite, esperando o pagamento, marcado para depois ou com o entregador indo buscar.</small>
      )}
      <div className="conferir-pe">
        <button className="botao principal" disabled={!escolhidos.length} onClick={() => setConferindo(true)}>
          {escolhidos.length ? <>Dar baixa em {quantos(escolhidos.length)} <b>{reais(somar(escolhidos))}</b></> : "Marque os pedidos"}
        </button>
      </div>
    </Janela>
  );
}
