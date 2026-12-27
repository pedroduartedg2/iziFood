import { Clock, MapPin, Store, User, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { Aceite, Janela } from "../../componentes/Base";
import type { Endereco, ItemSacola } from "../../lib/aparelho";
import { formatarTelefone, reais } from "../../lib/formato";
import { type Longe, porExtenso } from "../../lib/longe";
import { descreverOpcoes, nomeDoItem } from "../../lib/preco";
import type { Cardapio } from "../../lib/tipos";
import { nomeDoLugar } from "./Enderecos";

/** A última olhada antes de enviar: o que vai, para onde, quando e como paga. */
export function ConferirPedido(props: {
  loja: Cardapio;
  itens: ItemSacola[];
  preco: (item: ItemSacola) => number;
  contato: { nome: string; telefone: string };
  /** null: a pessoa vai buscar na loja. */
  destino: Endereco | null;
  cidade?: string;
  /** A pessoa parece estar longe do endereço. */
  longe: Longe | null;
  quando: string | null;
  pagamento: { nome: string; detalhe: string };
  /** Subtotal, entrega e total. */
  contas: ReactNode;
  total: number;
  erro: string;
  ocupado: boolean;
  bloqueado: boolean;
  /** Falta pagar para o pedido ir para a loja. */
  pagaAgora: boolean;
  aoTrocarPara: (e: Endereco) => void;
  aoTrocar: () => void;
  aoConfirmar: () => void;
  aoFechar: () => void;
}) {
  const { loja, destino, longe, ocupado } = props;
  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  return (
    <Janela espacada titulo="Confira seu pedido" aoFechar={() => !ocupado && props.aoFechar()}>
      <ul className="conferir">
        {destino ? (
          <li>
            <MapPin aria-hidden />
            <div>
              <small>Entregar em</small>
              <b>{nomeDoLugar(destino)}</b>
              {destino.apelido && <span>{destino.endereco}</span>}
              <span>{[destino.complemento, destino.bairro, props.cidade].filter(Boolean).join(", ")}</span>
            </div>
          </li>
        ) : (
          <li>
            <Store aria-hidden />
            <div><small>Buscar na loja</small><b>{loja.endereco}</b><span>{loja.cidade} - {loja.uf}</span></div>
          </li>
        )}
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
        <li>
          <Wallet aria-hidden />
          <div><small>Pagamento</small><b>{props.pagamento.nome}</b>{props.pagamento.detalhe && <span>{props.pagamento.detalhe}</span>}</div>
        </li>
        {props.quando && (
          <li>
            <Clock aria-hidden />
            <div><small>Quando</small><b>{props.quando}</b></div>
          </li>
        )}
        <li>
          <User aria-hidden />
          <div><small>Quem {destino ? "recebe" : "busca"}</small><b>{props.contato.nome}</b><span>{formatarTelefone(props.contato.telefone)}</span></div>
        </li>
      </ul>
      <h3>{loja.nome}</h3>
      <ul className="resumo-itens">
        {props.itens.map((i, n) => {
          const produto = produtos.get(i.produto_id);
          const detalhes = [descreverOpcoes(i), i.observacao.trim()].filter(Boolean).join(". ");
          return produto && (
            <li key={n}>
              <span>{i.quantidade}x {nomeDoItem(produto, i)}{detalhes && <small>{detalhes}</small>}</span>
              <span>{reais(props.preco(i) * i.quantidade)}</span>
            </li>
          );
        })}
      </ul>
      {props.contas}
      {props.erro && <p className="erro" role="alert">{props.erro}</p>}
      <div className="acoes">
        <button type="button" className="botao principal" disabled={ocupado || props.bloqueado} onClick={props.aoConfirmar}>
          {ocupado ? "Enviando..." : props.pagaAgora ? "Ir para o pagamento" : "Fazer pedido"} {!ocupado && <b>{reais(props.total)}</b>}
        </button>
        <button type="button" className="botao texto" disabled={ocupado} onClick={props.aoFechar}>Voltar e mudar</button>
        <Aceite ao="Ao pedir" />
      </div>
    </Janela>
  );
}
