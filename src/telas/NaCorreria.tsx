import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { BotaoAcao, Janela } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { Quantidade } from "../componentes/Quantidade";
import { quando, reais } from "../lib/formato";
import { mensagemDeErro, supabase } from "../lib/supabase";
import { MOTIVOS, type Motivo, type Pedido } from "../lib/tipos";

type Executar = (funcao: string, parametros: Record<string, unknown>) => Promise<unknown>;

const TEMPOS = { entrega: [30, 40, 50, 60, 90], retirada: [15, 20, 30, 40, 60] };

/** O tempo que a loja prometeu da última vez já vem marcado: na correria, aceitar continua sendo um toque. */
export function Aceitar({ pedido: p, ultimo, executar }: { pedido: Pedido; ultimo: number | null; executar: Executar }) {
  const tempos = TEMPOS[p.retirada ? "retirada" : "entrega"];
  const sugerido = ultimo && tempos.includes(ultimo) ? ultimo : p.retirada ? 20 : 50;
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const minutos = escolhido ?? sugerido;
  const [mudando, setMudando] = useState(false);
  const verbo = p.retirada ? "Pronto em" : "Chega em";
  const noApp = p.pagamento === "pix" || p.pagamento === "credito";
  return (
    <>
      {mudando && (
        <div className="prometer" role="group" aria-label={`${verbo}, em minutos`}>
          <span>{verbo} quantos minutos{noApp && ", depois de pago"}?</span>
          <div>
            {tempos.map((t) => (
              <button key={t} aria-pressed={t === minutos} aria-label={`${t} minutos`} onClick={() => { setEscolhido(t); setMudando(false); }}>{t}</button>
            ))}
          </div>
        </div>
      )}
      <div className="aceitar">
        {!p.agendado_para && (
          <button className="tempo" aria-expanded={mudando} aria-label={`${verbo} ${minutos} minutos. Mudar o tempo`} onClick={() => setMudando(!mudando)}>
            <span>{verbo}<b>{minutos} min</b></span><ChevronDown aria-hidden />
          </button>
        )}
        <BotaoAcao classe="principal" acao={async () => void (await executar("confirmar_pedido", { p_id: p.id, ...(!p.agendado_para && { p_minutos: minutos }) }))}>
          Aceitar pedido
        </BotaoAcao>
      </div>
    </>
  );
}

const PARA_RECUSAR: Motivo[] = ["movimento", "em_falta", "longe", "sem_entregador", "fechando", "outro"];
const PARA_CANCELAR: Motivo[] = ["cliente", "em_falta", "sem_entregador", "movimento", "outro"];

/** Um toque no motivo já resolve. A pessoa lê o motivo na hora, e a loja não precisa explicar no WhatsApp. */
export function Recusar({ pedido: p, aviso, executar, aoTirar, aoFechar }: {
  pedido: Pedido;
  /** O que acontece com o dinheiro ou com quem está levando. */
  aviso: string;
  executar: Executar;
  /** Falta: dá para ficar com o resto do pedido. */
  aoTirar?: () => void;
  aoFechar: () => void;
}) {
  const novo = !p.confirmado_em;
  return (
    <Janela espacada titulo={`${novo ? "Recusar" : "Cancelar"} o pedido nº ${p.numero}?`} aoFechar={aoFechar}>
      <p>{aviso} Toque no motivo para {novo ? "recusar" : "cancelar"}:</p>
      <div className="motivos">
        {(novo ? PARA_RECUSAR : PARA_CANCELAR).filter((m) => !(p.retirada && (m === "longe" || m === "sem_entregador"))).map((m) => (
          <BotaoAcao key={m} classe="secundario" acao={async () => void (await executar("cancelar_pedido", { p_id: p.id, p_motivo: m }))}>{MOTIVOS[m].loja}</BotaoAcao>
        ))}
      </div>
      {aoTirar && (
        <div className="em-vez">
          <span><b>Faltou só um item?</b> Tire ele e fique com o resto da venda.</span>
          <button className="botao secundario pequeno" onClick={aoTirar}>Tirar item</button>
        </div>
      )}
      <button className="botao texto" onClick={aoFechar}>Voltar</button>
    </Janela>
  );
}

/** Avisar antes de a pessoa perguntar. */
export function Atrasar({ pedido: p, executar, aoFechar }: { pedido: Pedido; executar: Executar; aoFechar: () => void }) {
  return (
    <Janela espacada titulo="Vai demorar mais?" aoFechar={aoFechar}>
      <p>Você prometeu para {quando(p.previsto_para!)}. {p.cliente?.nome} recebe um aviso com a hora nova.</p>
      <div className="lado-a-lado tres">
        {[10, 20, 30].map((m) => (
          <BotaoAcao key={m} classe="secundario" acao={async () => void (await executar("avisar_atraso", { p_id: p.id, p_minutos: m }))}>+{m} min</BotaoAcao>
        ))}
      </div>
      <button className="botao texto" onClick={aoFechar}>Voltar</button>
    </Janela>
  );
}

/** Pausa curta: a loja respira, e volta a receber sozinha. */
export function Pausar({ pausar, aoFechar }: { pausar: (minutos: number) => Promise<unknown>; aoFechar: () => void }) {
  return (
    <Janela espacada titulo="Pausar os pedidos?" aoFechar={aoFechar}>
      <p>Ninguém consegue pedir durante a pausa, e quem abre a loja vê a hora em que ela volta. Os pedidos que já chegaram continuam.</p>
      <div className="lado-a-lado tres">
        {[15, 30, 60].map((m) => (
          <BotaoAcao key={m} classe="secundario" acao={async () => void (await pausar(m))}>{m === 60 ? "1 hora" : `${m} min`}</BotaoAcao>
        ))}
      </div>
      <button className="botao texto" onClick={aoFechar}>Voltar</button>
    </Janela>
  );
}

interface Item {
  id: number;
  nome: string;
  opcoes: string | null;
  observacao: string | null;
  quantidade: number;
  preco_centavos: number;
}

/** Faltou um item: sai só ele, o total muda para todo mundo, e a pessoa diz se ainda quer. */
export function TirarItens({ pedido: p, executar, aoFechar }: { pedido: Pedido; executar: Executar; aoFechar: () => void }) {
  const [itens, setItens] = useState<Item[]>();
  const [fica, setFica] = useState<Record<number, number>>({});
  const [esgotado, setEsgotado] = useState(true);
  const [erro, setErro] = useState("");
  useEffect(() => {
    void supabase.from("pedido_itens").select("id, nome, opcoes, observacao, quantidade, preco_centavos").eq("pedido_id", p.id).order("id")
      .then(({ data, error }) => (error ? setErro(mensagemDeErro(error)) : setItens(data as Item[])));
  }, [p.id]);
  if (!itens) return <Janela titulo="O que faltou?" aoFechar={aoFechar}>{erro ? <p className="erro" role="alert">{erro}</p> : <Esqueleto />}</Janela>;

  const quantos = (i: Item) => fica[i.id] ?? i.quantidade;
  const mudou = itens.filter((i) => quantos(i) < i.quantidade);
  const tirando = mudou.reduce((soma, i) => soma + (i.quantidade - quantos(i)) * i.preco_centavos, 0);
  const sobra = itens.some((i) => quantos(i) > 0);
  const nome = p.cliente?.nome ?? "A pessoa";
  const dinheiro = !p.pix_confirmado_em ? "" : p.pix_automatico ? " A diferença volta sozinha para quem pagou." : ` Você devolve a diferença para ${nome}.`;
  return (
    <Janela espacada titulo="O que faltou?" aoFechar={aoFechar}>
      <ul className="tirar">
        {itens.map((i) => (
          <li key={i.id} className={quantos(i) ? undefined : "fora"}>
            <div>
              <b>{i.nome}</b>
              <small>{[i.opcoes, i.observacao, `${reais(i.preco_centavos)} cada`].filter(Boolean).join(". ")}</small>
            </div>
            {/* Só diminui: para pôr mais, a pessoa faz outro pedido. */}
            <Quantidade valor={quantos(i)} minimo={0} maximo={i.quantidade} nome={i.nome} aoMudar={(n) => setFica({ ...fica, [i.id]: n })} />
          </li>
        ))}
      </ul>
      {!sobra ? <p className="observacao">Não sobrou nada. Nesse caso, {p.confirmado_em ? "cancele" : "recuse"} o pedido e escolha o motivo “{MOTIVOS.em_falta.loja}”.</p> : (
        <>
          <label className="marcar">
            <input type="checkbox" checked={esgotado} onChange={(e) => setEsgotado(e.target.checked)} /> Tirar do cardápio também, até eu colocar de volta
          </label>
          <p>{mudou.length
            ? `Saem ${reais(tirando)} da conta${p.cliente?.desconto_centavos ? ", e o desconto do cupom é refeito" : ""}. ${nome} recebe um aviso e pode cancelar se não quiser assim.${dinheiro}`
            : "Toque no menos do que acabou."}</p>
          {mudou.length ? (
            <BotaoAcao classe="principal" acao={async () => void (await executar("tirar_itens", {
              p_id: p.id, p_itens: mudou.map((i) => ({ id: i.id, quantidade: quantos(i) })), p_esgotado: esgotado,
            }))}>Tirar do pedido</BotaoAcao>
          ) : <button className="botao principal" disabled>Tirar do pedido</button>}
        </>
      )}
    </Janela>
  );
}
