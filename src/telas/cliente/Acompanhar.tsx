import { Check, Clock, Gift, MapPin, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Avatar } from "../../componentes/Avatar";
import { BotaoAcao, Carregando, LinksLegais, Marca, Vazio } from "../../componentes/Base";
import { Media } from "../../componentes/Estrelas";
import { faltaPix, mensagem } from "../../lib/acompanhamento";
import { gravarPremio, gravarSacola, lerPedidos } from "../../lib/aparelho";
import { useTema } from "../../lib/cores";
import { dia, linkMapa, linkWhatsApp, marcado, quando, reais } from "../../lib/formato";
import { tocar } from "../../lib/notificacoes";
import { chamar } from "../../lib/supabase";
import { type Acompanhamento, finalizado, ROTULO_VEICULO } from "../../lib/tipos";
import { Avaliar } from "./Avaliar";
import { AvisosDoPedido } from "./AvisosDoPedido";
import { PagarPix, PagarPixAutomatico } from "./PagarPix";

const INTERVALO = 10_000;

/** Etapas do pedido e quantas já aconteceram. */
function etapas(p: Acompanhamento) {
  const pix = p.pagamento === "pix";
  if (p.retirada) {
    const nomes = ["Pedido enviado", "Loja aceitou", ...(pix ? ["Pix recebido"] : []), "Pronto para buscar", "Retirado"];
    const feitas = p.status === "entregue" ? nomes.length : p.pronto ? nomes.length - 1 : !p.confirmado ? 1 : p.pix_confirmado ? 3 : 2;
    return { nomes, feitas };
  }
  const nomes = ["Pedido enviado", "Loja aceitou", ...(pix ? ["Pix recebido"] : []), ...(p.entrega_propria ? [] : ["Entregador a caminho da loja"]), "Saiu para entrega", "Entregue"];
  const antes = pix ? 1 : 0;
  const feitas =
    p.status === "entregue" ? nomes.length
    : p.status === "coletado" ? nomes.length - 1
    : p.status === "aceito" || p.status === "na_loja" ? 3 + antes
    : !p.confirmado ? 1
    : pix && p.pix_confirmado ? 3 : 2;
  return { nomes, feitas };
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

  const titulo = pedido ? mensagem(pedido).titulo : "";
  const anterior = useRef("");
  useEffect(() => {
    if (!titulo) return;
    // Quem deixou a página aberta em outra aba percebe a mudança.
    document.title = `${titulo} | iziFood`;
    if (anterior.current && anterior.current !== titulo) {
      tocar();
      navigator.vibrate?.(200);
    }
    anterior.current = titulo;
    return () => void (document.title = "iziFood");
  }, [titulo]);

  const premio = pedido?.fidelidade?.premio?.codigo;
  const loja = pedido?.loja_slug;
  useEffect(() => {
    // Só no aparelho de quem pediu: o link pode ter sido compartilhado.
    if (premio && loja && lerPedidos().some((p) => p.token === token)) gravarPremio(loja, premio);
  }, [premio, loja, token]);

  const navegar = useNavigate();
  useTema(pedido?.cor);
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

  const { texto } = mensagem(pedido);
  const { nomes, feitas } = etapas(pedido);
  const pagando = faltaPix(pedido) && pedido.pix;
  const dadosDoPix = pagando && {
    pix: pagando, centavos: pedido.total_centavos, referencia: `PEDIDO${pedido.numero}`,
    informado: pedido.pix_informado, aoInformar: () => agir("informar_pix"),
  };
  const interrompido = pedido.status === "cancelado" || pedido.status === "nao_entregue";

  function repetir() {
    // O cardápio confere os itens e descarta o que não existe mais.
    const feito = lerPedidos().find((p) => p.token === token);
    if (feito) gravarSacola(feito.slug, feito.itens);
    void navegar(`/${pedido!.loja_slug}`);
  }

  async function agir(funcao: string) {
    try {
      await chamar(funcao, { p_token: token });
      await atualizar();
    } catch (e) {
      await atualizar();
      setErro((e as Error).message);
    }
  }

  return (
    <div className="painel">
      <header className="topo">
        <Link className="logo" to="/"><Marca /></Link>
        <small>nº {pedido.numero}, {quando(pedido.criado_em)}</small>
      </header>
      <main className="acompanhar">
        {erro && <p className="faixa" role="status">{erro}</p>}
        {!encerrado && <AvisosDoPedido token={token} />}
        <section className="cartao largo">
          <div aria-live="polite">
            <h1>{titulo}</h1>
            <p>{texto}</p>
          </div>
          {pedido.agendado_para && !encerrado && (
            <p className="marcado"><Clock aria-hidden /> Para {marcado(pedido.agendado_para)}</p>
          )}
          {dadosDoPix && (pagando.automatico
            ? <PagarPixAutomatico alvo={{ token }} centavos={dadosDoPix.centavos} manual={<PagarPix {...dadosDoPix} />} aoPagar={atualizar} />
            : <PagarPix {...dadosDoPix} />)}
          {!interrompido && !(pagando && !pedido.pix_informado) && (
            <ol className="etapas">
              {nomes.map((etapa, i) => (
                <li key={etapa} className={i < feitas ? "feita" : ""} aria-current={i === feitas - 1 ? "step" : undefined}>
                  <span>{i < feitas && <Check aria-hidden />}</span>
                  {etapa}
                </li>
              ))}
            </ol>
          )}
          {pedido.entregador_nome && !encerrado && (
            <div className="quem-leva">
              <Avatar medio nome={pedido.entregador_nome} foto={pedido.entregador_foto} />
              <div>
                <b>{pedido.entregador_nome}</b>
                <span>Seu entregador{pedido.entregador_veiculo && `, ${ROTULO_VEICULO[pedido.entregador_veiculo].toLowerCase()}`}</span>
                {pedido.entregador_nota && <Media nota={pedido.entregador_nota} />}
              </div>
            </div>
          )}
          {pedido.retirada && !encerrado && (
            <div className="endereco">
              <div><span>Buscar em</span><b>{pedido.loja_endereco}</b></div>
              <a className="icone" href={linkMapa(pedido.loja_endereco!)} target="_blank" rel="noreferrer" aria-label="Abrir no mapa"><MapPin /></a>
            </div>
          )}
          {pedido.status === "entregue" && (
            <Avaliar token={token} pedido={pedido} aoEnviar={atualizar} />
          )}
          {pedido.fidelidade && <CartaoFidelidade {...pedido.fidelidade} />}
          <div className="acoes">
            {encerrado && pedido.loja_slug && (
              <button className="botao principal" onClick={repetir}>Pedir de novo</button>
            )}
            <a className="botao secundario" href={linkWhatsApp(pedido.loja_telefone)} target="_blank" rel="noreferrer">
              <MessageCircle /> Falar com a loja
            </a>
            {pedido.status === "recebido" && !pedido.confirmado && (
              <BotaoAcao classe="texto" acao={() => agir("cancelar_meu_pedido")}>Cancelar pedido</BotaoAcao>
            )}
            {pedido.loja_slug && <Link className="botao texto" to={`/${pedido.loja_slug}`}>Voltar para a loja</Link>}
          </div>
        </section>

        <section className="cartao largo">
          <h2>{pedido.loja_nome}</h2>
          <ul className="resumo-itens">
            {pedido.itens.map((i, n) => (
              <li key={n}>
                <span>
                  {i.quantidade}x {i.nome}
                  {(i.opcoes || i.observacao) && <small>{[i.opcoes, i.observacao].filter(Boolean).join(". ")}</small>}
                </span>
                <span>{reais(i.preco_centavos * i.quantidade)}</span>
              </li>
            ))}
          </ul>
          <dl className="contas">
            {pedido.desconto_centavos > 0 && (
              <div><dt>Cupom {pedido.cupom}</dt><dd>- {reais(pedido.desconto_centavos)}</dd></div>
            )}
            <div><dt>{pedido.retirada ? "Retirada" : "Entrega"}</dt><dd>{pedido.taxa_centavos ? reais(pedido.taxa_centavos) : "Grátis"}</dd></div>
            <div><dt>Total</dt><dd>{reais(pedido.total_centavos)}</dd></div>
          </dl>
          <p>
            {pedido.pagamento === "pix" ? (pedido.pix_confirmado ? "Pago com Pix" : "Pagamento com Pix")
              : `Pagar na ${pedido.retirada ? "loja" : "entrega"} com ${pedido.pagamento === "dinheiro" ? "dinheiro" : "cartão"}`}
            {pedido.troco_centavos && `, troco para ${reais(pedido.troco_centavos)}`}.
          </p>
        </section>
        <LinksLegais />
      </main>
    </div>
  );
}

function CartaoFidelidade({ selo, pedidos, porcento, premio }: NonNullable<Acompanhamento["fidelidade"]>) {
  if (premio) {
    return (
      <div className="fidelidade" role="status">
        <b><Gift aria-hidden /> Você ganhou {premio.porcento}% de desconto</b>
        <span>Ele entra sozinho no próximo pedido feito neste celular. Em outro, use o cupom <strong>{premio.codigo}</strong>. Vale até {dia(premio.valido_ate)}.</span>
      </div>
    );
  }
  if (!pedidos || selo >= pedidos) return null;
  return (
    <div className="fidelidade">
      <b><Gift aria-hidden /> Cartão fidelidade: {selo} de {pedidos}</b>
      {pedidos <= 20 && (
        <span className="selos" aria-hidden>
          {Array.from({ length: pedidos }, (_, i) => <i key={i} className={i < selo ? "cheio" : ""} />)}
        </span>
      )}
      <span>{pedidos - selo === 1 ? "Falta 1 pedido" : `Faltam ${pedidos - selo} pedidos`} para ganhar {porcento}% de desconto.</span>
    </div>
  );
}
