import { Banknote, Bike, CreditCard, MapPin, QrCode, Store, Ticket, Utensils } from "lucide-react";
import type { ReactNode } from "react";
import { Aceite, Janela } from "../../componentes/Base";
import type { Endereco } from "../../lib/aparelho";
import { reais } from "../../lib/formato";
import { type Longe, porExtenso } from "../../lib/longe";
import type { Cardapio } from "../../lib/tipos";
import { nomeDoLugar } from "./Enderecos";

const ICONES = { pix: QrCode, credito: CreditCard, cartao: CreditCard, dinheiro: Banknote };

const Linha = (props: { icone: ReactNode; titulo: ReactNode; texto?: ReactNode; valor?: string }) => (
  <li>
    {props.icone}
    <div><b>{props.titulo}</b>{props.texto && <span>{props.texto}</span>}</div>
    {props.valor && <strong>{props.valor}</strong>}
  </li>
);

/** A última olhada antes de enviar: quando, onde e quanto. O resto a pessoa acabou de ver nas etapas. */
export function ConferirPedido(props: {
  loja: Cardapio;
  quantos: number;
  /** A pessoa está na loja e vai comer lá. mesa null: a loja chama pelo nome. */
  noLocal: { mesa: number | null } | null;
  /** null: a pessoa vai buscar, ou já está na loja. */
  destino: Endereco | null;
  cidade?: string;
  /** A loja entrega em mais de uma: a pessoa confere a dela. */
  variasCidades: boolean;
  /** A pessoa parece estar longe do endereço. */
  longe: Longe | null;
  /** O horário que a pessoa marcou. */
  marcado: string | null;
  /** Sem horário marcado: quanto a loja costuma demorar para entregar. */
  previsao: string | null;
  cupom: { codigo: string; desconto: number } | null;
  pagamento: { forma: keyof typeof ICONES; texto: string };
  total: number;
  erro: string;
  ocupado: boolean;
  bloqueado: boolean;
  /** Falta pagar para o pedido ir para a loja. */
  pagaAgora: boolean;
  aoTrocarPara: (e: Endereco) => void;
  aoTrocar: () => void;
  /** Volta para a primeira etapa. */
  aoAlterar: () => void;
  aoConfirmar: () => void;
  /** Volta para o pagamento. */
  aoFechar: () => void;
}) {
  const { loja, destino, noLocal, longe, ocupado, pagamento, cupom, quantos } = props;
  const Forma = ICONES[pagamento.forma];
  const fechar = () => !ocupado && props.aoFechar();
  return (
    <Janela espacada soVoltar titulo="Revise seu pedido" aoFechar={fechar} aoVoltar={() => { fechar(); return true; }}>
      <p className="revisao-loja">{loja.nome}, {quantos} {quantos === 1 ? "item" : "itens"}</p>
      <ul className="revisao">
        {noLocal ? <Linha icone={<Utensils aria-hidden />} titulo={noLocal.mesa ? `Comer no local, mesa ${noLocal.mesa}` : "Comer no local"}
            texto={noLocal.mesa ? "A loja leva até você" : "A loja chama pelo seu nome"} />
          : destino
          ? <Linha icone={<Bike aria-hidden />} titulo={props.marcado ? "Entrega marcada" : "Entrega hoje"} texto={props.marcado ?? props.previsao ?? "A loja informa o tempo quando aceitar"} />
          : <Linha icone={<Store aria-hidden />} titulo="Buscar na loja" texto={props.marcado ?? "A loja avisa quando estiver pronto"} />}
        {!noLocal && (destino
          ? <Linha icone={<MapPin aria-hidden />} titulo={destino.endereco}
              texto={[destino.apelido, destino.bairro, props.variasCidades && props.cidade, destino.complemento].filter(Boolean).join(" · ")} />
          : <Linha icone={<MapPin aria-hidden />} titulo={loja.endereco ?? loja.nome} texto={`${loja.cidade} - ${loja.uf}`} />)}
        {destino && longe && (
          <li className="alerta" role="alert">
            <div>
              <b>O endereço está certo?</b>
              <span>
                Você parece estar {longe.perto ? `em ${nomeDoLugar(longe.perto)}` : `a uns ${porExtenso(longe.km!)} de ${longe.ateCidade ? props.cidade : "lá"}`}.
              </span>
              {longe.perto
                ? <button type="button" className="botao secundario" disabled={ocupado} onClick={() => props.aoTrocarPara(longe.perto!)}>Trocar para {nomeDoLugar(longe.perto)}</button>
                : <button type="button" className="botao secundario" disabled={ocupado} onClick={props.aoTrocar}>Trocar o endereço</button>}
            </div>
          </li>
        )}
        {(cupom || loja.tem_cupom) && (
          <Linha icone={<Ticket aria-hidden />} titulo={cupom ? `Cupom ${cupom.codigo}` : "Nenhum cupom aplicado"}
            texto={cupom ? `${reais(cupom.desconto)} de desconto` : "Se tiver um, volte para o pagamento"} />
        )}
        <Linha icone={<Forma aria-hidden />} valor={reais(props.total)} texto={pagamento.texto}
          titulo={/pix|credito/.test(pagamento.forma) ? "Pagamento pelo app" : destino ? "Pagamento na entrega" : "Pagamento na loja"} />
      </ul>
      {props.erro && <p className="erro" role="alert">{props.erro}</p>}
      <div className="acoes">
        <button type="button" className="botao principal" disabled={ocupado || props.bloqueado} onClick={props.aoConfirmar}>
          {ocupado ? "Enviando..." : props.pagaAgora ? "Ir para o pagamento" : "Fazer pedido"}
        </button>
        <button type="button" className="botao texto" disabled={ocupado} onClick={props.aoAlterar}>Alterar pedido</button>
      </div>
      <Aceite ao="Ao pedir" />
    </Janela>
  );
}
