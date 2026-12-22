import { Check, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { BotaoAcao, Carregando, Vazio } from "../../componentes/Base";
import { linkWhatsApp, quando, reais } from "../../lib/formato";
import { chamar } from "../../lib/supabase";
import { type Acompanhamento, finalizado, ROTULO_VEICULO } from "../../lib/tipos";
import logo from "../../logo.svg";

const INTERVALO = 10_000;

const ETAPAS = ["Pedido enviado", "Loja confirmou", "Entregador a caminho da loja", "Saiu para entrega", "Entregue"];

/** Quantas etapas já aconteceram. */
function progresso(p: Acompanhamento) {
  if (p.status === "entregue") return 5;
  if (p.status === "coletado") return 4;
  if (p.status === "aceito" || p.status === "na_loja") return 3;
  return p.confirmado ? 2 : 1;
}

function mensagem(p: Acompanhamento): { titulo: string; texto: string } {
  const entregador = p.entregador_nome ?? "O entregador";
  switch (p.status) {
    case "recebido":
      return p.confirmado
        ? { titulo: "Pedido em preparo", texto: `${p.loja_nome} confirmou e está preparando.` }
        : { titulo: "Esperando a loja", texto: `${p.loja_nome} vai confirmar seu pedido em instantes.` };
    case "buscando":
      return {
        titulo: p.pronto ? "Pedido pronto" : "Pedido em preparo",
        texto: "A loja já está chamando um entregador.",
      };
    case "aceito":
      return { titulo: "Entregador a caminho da loja", texto: `${entregador} vai buscar seu pedido.` };
    case "na_loja":
      return { titulo: "Entregador na loja", texto: `${entregador} está pegando seu pedido.` };
    case "coletado":
      return { titulo: "Seu pedido está a caminho", texto: `${entregador} está indo até você.` };
    case "entregue":
      return { titulo: "Pedido entregue", texto: "Bom apetite!" };
    case "nao_entregue":
      return { titulo: "Não conseguimos entregar", texto: "Fale com a loja para resolver." };
    case "cancelado":
      return p.confirmado
        ? { titulo: "Pedido cancelado", texto: "Se tiver dúvida, fale com a loja." }
        : { titulo: "Pedido cancelado", texto: "Ele não foi confirmado e nada será cobrado." };
  }
}

export function Acompanhar() {
  const { token = "" } = useParams();
  const [pedido, setPedido] = useState<Acompanhamento | null | undefined>(
    /^[0-9a-f-]{36}$/i.test(token) ? undefined : null, // link cortado ao copiar
  );
  const [erro, setErro] = useState("");

  const atualizar = useCallback(async () => {
    try {
      setPedido(await chamar<Acompanhamento | null>("acompanhar", { p_token: token }));
      setErro("");
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [token]);

  const encerrado = pedido ? finalizado(pedido.status) : pedido === null;
  useEffect(() => {
    if (encerrado) return;
    void atualizar();
    const relogio = setInterval(atualizar, INTERVALO);
    const aoVoltar = () => document.visibilityState === "visible" && void atualizar();
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [atualizar, encerrado]);

  if (pedido === undefined) return <Carregando texto={erro || undefined} />;
  if (pedido === null) {
    return (
      <Vazio titulo="Pedido não encontrado">
        <Link className="botao secundario" to="/">Ver lojas</Link>
      </Vazio>
    );
  }

  const { titulo, texto } = mensagem(pedido);
  const feitas = progresso(pedido);
  const interrompido = pedido.status === "cancelado" || pedido.status === "nao_entregue";

  async function cancelar() {
    try {
      await chamar("cancelar_meu_pedido", { p_token: token });
      await atualizar();
    } catch (e) {
      await atualizar();
      setErro((e as Error).message);
    }
  }

  return (
    <div className="painel">
      <header className="topo">
        <Link to="/"><img src={logo} alt="iziFood" height={30} /></Link>
        <small>nº {pedido.numero}, {quando(pedido.criado_em)}</small>
      </header>
      <main className="estreito">
        {erro && <p className="faixa" role="status">{erro}</p>}
        <section className="cartao largo">
          <div aria-live="polite">
            <h1>{titulo}</h1>
            <p>{texto}</p>
          </div>
          {!interrompido && (
            <ol className="etapas">
              {ETAPAS.map((etapa, i) => (
                <li key={etapa} className={i < feitas ? "feita" : ""} aria-current={i === feitas - 1 ? "step" : undefined}>
                  <span>{i < feitas && <Check aria-hidden />}</span>
                  {etapa}
                </li>
              ))}
            </ol>
          )}
          {pedido.entregador_nome && !encerrado && (
            <p className="entregador">
              {pedido.entregador_nome}
              {pedido.entregador_veiculo && `, ${ROTULO_VEICULO[pedido.entregador_veiculo].toLowerCase()}`}
            </p>
          )}
          <div className="acoes">
            <a className="botao secundario" href={linkWhatsApp(pedido.loja_telefone)} target="_blank" rel="noreferrer">
              <MessageCircle /> Falar com a loja
            </a>
            {pedido.status === "recebido" && !pedido.confirmado && (
              <BotaoAcao classe="texto" acao={cancelar}>Cancelar pedido</BotaoAcao>
            )}
          </div>
        </section>

        <section className="cartao largo">
          <h2>{pedido.loja_nome}</h2>
          <ul className="resumo-itens">
            {pedido.itens.map((i, n) => (
              <li key={n}>
                <span>{i.quantidade}x {i.nome}{i.observacao && <small>{i.observacao}</small>}</span>
                <span>{reais(i.preco_centavos * i.quantidade)}</span>
              </li>
            ))}
          </ul>
          <dl className="contas">
            <div><dt>Entrega</dt><dd>{pedido.taxa_centavos ? reais(pedido.taxa_centavos) : "Grátis"}</dd></div>
            <div><dt>Total</dt><dd>{reais(pedido.total_centavos)}</dd></div>
          </dl>
          <p>
            Pagar na entrega com {pedido.pagamento === "dinheiro" ? "dinheiro" : "cartão"}
            {pedido.troco_centavos && `, troco para ${reais(pedido.troco_centavos)}`}.
          </p>
          {encerrado && pedido.loja_slug && (
            <Link className="botao principal" to={`/loja/${pedido.loja_slug}`}>Pedir de novo</Link>
          )}
        </section>
      </main>
    </div>
  );
}
