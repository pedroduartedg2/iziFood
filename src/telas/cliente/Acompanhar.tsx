import { Check, Clock, Gift, MapPin, MessageCircle, Utensils } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Avatar } from "../../componentes/Avatar";
import { BotaoAcao, Carregando, Janela, Marca, Rodape, Vazio } from "../../componentes/Base";
import { Esqueleto } from "../../componentes/Esqueleto";
import { Media } from "../../componentes/Estrelas";
import { ConviteInstalar } from "../../componentes/Instalar";
import { comoPaga, etapas, faltaPagar, mensagem, oQueVolta, previsao, resumoDoPedido } from "../../lib/acompanhamento";
import { gravarPremio, lerPedidos } from "../../lib/aparelho";
import { useTema } from "../../lib/cores";
import { dia, linkWhatsApp, marcado, quando, reais } from "../../lib/formato";
import { linkMapa } from "../../lib/rota";
import { tocar } from "../../lib/notificacoes";
import { chamar } from "../../lib/supabase";
import { type Acompanhamento, finalizado, ondeCome, ROTULO_VEICULO } from "../../lib/tipos";
import { Avaliar } from "./Avaliar";
import { AvisosDoPedido } from "./AvisosDoPedido";
import { BarraSacola } from "./BarraSacola";
import { NavCliente } from "./NavCliente";
import { Novidades } from "./Novidades";
import { PagarCartao } from "./PagarCartao";
import { PagarPix, PagarPixAutomatico } from "./PagarPix";

const INTERVALO = 10_000;

export function Acompanhar() {
  const { token = "" } = useParams();
  const [pedido, setPedido] = useState<Acompanhamento | null | undefined>(
    /^[0-9a-f-]{36}$/i.test(token) ? undefined : null, // link cortado ao copiar
  );
  const [erro, setErro] = useState("");
  const [cancelando, setCancelando] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  const atualizar = useCallback(async () => {
    try {
      const novo = await chamar<Acompanhamento | null>("acompanhar", { p_token: token });
      // Arredonda para o minuto, para a hora não ficar mudando a cada conferida.
      if (novo && novo.resta_segundos !== null) novo.ate = new Date(Math.round((Date.now() + novo.resta_segundos * 1000) / 60_000) * 60_000).toISOString();
      setPedido(novo);
      setErro("");
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [token]);

  const titulo = pedido ? mensagem(pedido).titulo : "";
  // Tirar um item não muda a etapa, mas a pessoa precisa saber.
  const novidade = titulo + (pedido?.tirados ?? "");
  const anterior = useRef("");
  useEffect(() => {
    if (!titulo) return;
    // Quem deixou a página aberta em outra aba percebe a mudança.
    document.title = `${titulo} | iziFood`;
    if (anterior.current && anterior.current !== novidade) {
      tocar();
      navigator.vibrate?.(200);
    }
    anterior.current = novidade;
    return () => void (document.title = "iziFood");
  }, [titulo, novidade]);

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

  if (pedido === undefined) return erro ? <Carregando texto={erro} /> : (
    <div className="painel">
      <header className="topo"><Link className="logo" to="/"><Marca /></Link><NavCliente /></header>
      <Esqueleto como="pedido" />
    </div>
  );
  if (pedido === null) {
    return (
      <Vazio titulo="Pedido não encontrado">
        <Link className="botao secundario" to="/">Ver lojas</Link>
      </Vazio>
    );
  }

  const { texto } = mensagem(pedido);
  const { nomes, feitas } = etapas(pedido);
  const pagando = faltaPagar(pedido) && pedido.pix;
  const chave = !pedido.a_pagar && pagando && pagando.chave;
  const naChave = pagando && chave && {
    pix: { ...pagando, chave }, centavos: pedido.total_centavos, referencia: `PEDIDO${pedido.numero}`,
    informado: pedido.pix_informado, aoInformar: async () => void (await agir("informar_pix")),
  };
  const novo = pedido.status === "recebido" && !pedido.pronto;
  const chega = previsao(pedido);
  /** A loja tirou um item, e a pessoa ainda não disse se quer assim. */
  const responder = pedido.mudanca_aceita === false && !encerrado;
  const podeDesistir = pedido.status === "recebido" && (!pedido.confirmado || (responder && !pedido.pronto));
  const outraLoja = pedido.fim_automatico === "sem_resposta" || (pedido.motivo !== null && ["movimento", "longe", "fechando", "sem_entregador"].includes(pedido.motivo));
  const interrompido = pedido.status === "cancelado" || pedido.status === "nao_entregue";

  function repetir() {
    // A loja confere os itens, descarta o que não existe mais e põe na sacola.
    void navegar(`/${pedido!.loja_slug}`, { state: { repetir: lerPedidos().find((p) => p.token === token)?.itens } });
  }

  async function agir(funcao: string) {
    try {
      await chamar(funcao, { p_token: token });
      await atualizar();
      return true;
    } catch (e) {
      await atualizar();
      setErro((e as Error).message);
      return false;
    }
  }

  /** Ainda não pagou: desfaz este e volta para a sacola, com tudo como estava. */
  async function voltarParaSacola() {
    if (!await agir("cancelar_meu_pedido")) return;
    if (pedido!.cupom && pedido!.loja_slug) gravarPremio(pedido!.loja_slug, pedido!.cupom);
    repetir();
  }

  return (
    <div className="painel">
      <header className="topo">
        <Link className="logo" to="/"><Marca /></Link>
        <NavCliente />
        <small>nº {pedido.numero}, {quando(pedido.criado_em)}</small>
      </header>
      <main className="acompanhar">
        {erro && <p className="faixa" role="status">{erro}</p>}
        {!encerrado && !pedido.a_pagar && <AvisosDoPedido token={token} />}
        <section className="cartao largo">
          <div aria-live="polite">
            <h1>{titulo}</h1>
            <p>{texto}</p>
          </div>
          {chega && <p className={chega.passou ? "marcado passou" : "marcado"} role="status"><Clock aria-hidden /> {chega.texto}</p>}
          {responder && (
            <div className="mudou" role="status">
              <b>Faltou {pedido.tirados}</b>
              <span>Seu total agora é {reais(pedido.total_centavos)}. {oQueVolta(pedido)}</span>
              <div className="acoes">
                <BotaoAcao classe="principal" acao={() => agir("aceitar_mudanca")}>Está bom assim</BotaoAcao>
                {podeDesistir && <BotaoAcao classe="texto" acao={() => agir("cancelar_meu_pedido")}>Não quero mais, cancelar</BotaoAcao>}
              </div>
            </div>
          )}
          {pedido.agendado_para && !encerrado && (
            <p className="marcado"><Clock aria-hidden /> Para {marcado(pedido.agendado_para)}</p>
          )}
          {pagando && (pagando.automatico
            ? <PagarPixAutomatico key={`${pedido.total_centavos}-${tentativa}`} alvo={{ token }} centavos={pedido.total_centavos} aoPagar={atualizar}
                manual={naChave ? <PagarPix {...naChave} /> : (
                  <>
                    <p className="erro" role="alert">O código Pix não abriu.</p>
                    <button className="botao principal" onClick={() => setTentativa((t) => t + 1)}>Tentar de novo</button>
                  </>
                )} />
            : naChave && <PagarPix {...naChave} />)}
          {pedido.cartao && <PagarCartao key={pedido.total_centavos} token={token} pedido={pedido} cartao={pedido.cartao} aoMudar={atualizar} />}
          {!interrompido && !(pagando && !pedido.pix_informado) && !pedido.cartao && (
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
          {pedido.codigo && !encerrado && (
            <div className="codigo-entrega">
              <div>
                <b>Código de entrega</b>
                <span>Diga estes números só quando o pedido estiver na sua mão.</span>
              </div>
              <strong aria-label={pedido.codigo.split("").join(" ")}>{pedido.codigo}</strong>
            </div>
          )}
          {pedido.no_local && !encerrado && (
            <div className="endereco">
              <Utensils aria-hidden />
              <div><b>{ondeCome(pedido)}</b><span>{pedido.mesa ? "A loja leva até você" : "A loja chama pelo seu nome"}</span></div>
            </div>
          )}
          {pedido.retirada && !pedido.no_local && !encerrado && (
            <div className="endereco">
              <div><span>Buscar em</span><b className="copiavel">{pedido.loja_endereco}</b></div>
              <a className="icone" href={linkMapa(pedido.loja_endereco!)} target="_blank" rel="noreferrer" aria-label="Abrir no mapa"><MapPin /></a>
            </div>
          )}
          {pedido.status === "entregue" && (
            <Avaliar token={token} pedido={pedido} aoEnviar={atualizar} />
          )}
          {pedido.status === "entregue" && pedido.novidades !== null && <Novidades token={token} loja={pedido.loja_nome} inicial={pedido.novidades} />}
          {pedido.fidelidade && <CartaoFidelidade {...pedido.fidelidade} />}
          <div className="acoes">
            {outraLoja && <Link className="botao principal" to="/">Ver outras lojas</Link>}
            {encerrado && pedido.loja_slug && (
              <button className={outraLoja ? "botao secundario" : "botao principal"} onClick={repetir}>Pedir de novo</button>
            )}
            {pedido.a_pagar && !encerrado && <BotaoAcao classe="texto" acao={voltarParaSacola}>Mudar o pedido ou o pagamento</BotaoAcao>}
            {pedido.zap && !pedido.a_pagar && (
              <a className="botao secundario" target="_blank" rel="noreferrer"
                href={linkWhatsApp(pedido.zap.numero, `${novo ? resumoDoPedido(pedido) : `Olá! É sobre o pedido nº ${pedido.numero} do iziFood.`}\n\nQuero receber os avisos por aqui, código ${pedido.zap.codigo}`)}>
                <MessageCircle /> Receber avisos no WhatsApp
              </a>
            )}
            {!pedido.a_pagar && <a className={pedido.zap || novo ? "botao texto" : "botao secundario"} target="_blank" rel="noreferrer"
              href={linkWhatsApp(pedido.loja_telefone, novo && !pedido.zap ? resumoDoPedido(pedido) : `Olá! É sobre o pedido nº ${pedido.numero} do iziFood.`)}>
              <MessageCircle /> {novo && !pedido.zap ? "Enviar resumo no WhatsApp" : "Falar com a loja"}
            </a>}
            {pedido.loja_slug && !(pedido.a_pagar && !encerrado) && <Link className="botao texto" to={`/${pedido.loja_slug}`}>Voltar para a loja</Link>}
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
            {!pedido.no_local && <div><dt>{pedido.retirada ? "Retirada" : "Entrega"}</dt><dd>{pedido.taxa_centavos ? reais(pedido.taxa_centavos) : "Grátis"}</dd></div>}
            <div><dt>Total</dt><dd>{reais(pedido.total_centavos)}</dd></div>
          </dl>
          <p>
            {comoPaga(pedido)}.
          </p>
          {podeDesistir && !responder && (
            <button className="botao texto cancelar" onClick={() => setCancelando(true)}>Cancelar pedido</button>
          )}
          {pedido.tirados && !responder && <p className="observacao">Faltou {pedido.tirados}. {pedido.status !== "cancelado" && oQueVolta(pedido)}</p>}
        </section>
      </main>
      {cancelando && podeDesistir && (
        <Janela espacada titulo="Cancelar este pedido?" aoFechar={() => setCancelando(false)}>
          <p>{pedido.a_pagar ? "Nada foi cobrado." : `${pedido.loja_nome} é avisada na hora.${pedido.reservado ? " O valor reservado no cartão é liberado pelo seu banco em alguns dias." : pedido.pix_automatico ? " O Pix volta sozinho." : ""}`} Para pedir de novo, você começa outro pedido.</p>
          <div className="acoes">
            <button className="botao principal" onClick={() => setCancelando(false)}>Continuar com o pedido</button>
            <BotaoAcao classe="texto" acao={() => agir("cancelar_meu_pedido").then(() => setCancelando(false))}>Cancelar pedido</BotaoAcao>
          </div>
        </Janela>
      )}
      <Rodape />
      <BarraSacola />
      {/* Na hora de pagar, nada fica por cima do botão. */}
      {!pedido.pix && !pedido.cartao && <ConviteInstalar para="cliente" />}
    </div>
  );
}

function CartaoFidelidade({ selo, pedidos, porcento, premio }: NonNullable<Acompanhamento["fidelidade"]>) {
  if (premio) {
    return (
      <div className="fidelidade" role="status">
        <b><Gift aria-hidden /> Você ganhou {premio.porcento}% de desconto</b>
        <span>Ele entra sozinho no próximo pedido feito neste celular. Em outro, use o cupom <strong className="copiavel">{premio.codigo}</strong>. Vale até {dia(premio.valido_ate)}.</span>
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
