import { Banknote, Clock, CreditCard, MapPin, QrCode, Store, User } from "lucide-react";
import type { ReactNode } from "react";
import { Aceite, Janela } from "../../componentes/Base";
import { Foto } from "../../componentes/Foto";
import type { Endereco, ItemSacola } from "../../lib/aparelho";
import { formatarTelefone, reais } from "../../lib/formato";
import { type Longe, porExtenso } from "../../lib/longe";
import { descreverOpcoes, nomeDoItem } from "../../lib/preco";
import type { Cardapio } from "../../lib/tipos";
import { nomeDoLugar } from "./Enderecos";

const ICONES = { pix: QrCode, credito: CreditCard, cartao: CreditCard, dinheiro: Banknote };

/** Uma linha do resumo, com um toque para mudar. */
function Linha(props: { icone: ReactNode; rotulo: string; titulo: string; aoTrocar?: () => void; ocupado: boolean; children?: ReactNode }) {
  return (
    <li>
      <i aria-hidden>{props.icone}</i>
      <div><small>{props.rotulo}</small><b>{props.titulo}</b>{props.children}</div>
      {props.aoTrocar && <button type="button" className="trocar" disabled={props.ocupado} aria-label={`Trocar: ${props.rotulo.toLowerCase()}`} onClick={props.aoTrocar}>Trocar</button>}
    </li>
  );
}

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
  /** O horário que a pessoa marcou. */
  marcado: string | null;
  /** Sem horário marcado: quanto a loja costuma demorar. */
  previsao: string | null;
  pagamento: { forma: keyof typeof ICONES; nome: string; detalhe: string };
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
  /** Abre o mapa, para marcar ou acertar o local. */
  aoMarcar: () => void;
  aoConfirmar: () => void;
  aoFechar: () => void;
}) {
  const { loja, destino, longe, ocupado, pagamento } = props;
  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  const Forma = ICONES[pagamento.forma];
  const quantos = props.itens.reduce((soma, i) => soma + i.quantidade, 0);
  return (
    <Janela espacada titulo="Confira seu pedido" aoFechar={() => !ocupado && props.aoFechar()}>
      <div className="conferir-loja">
        {loja.logo ? <Foto caminho={loja.logo} /> : <span className="sem-logo" aria-hidden><Store /></span>}
        <div>
          <b>{loja.nome}</b>
          <span>{quantos} {quantos === 1 ? "item" : "itens"}</span>
        </div>
      </div>

      <ul className="conferir-itens" aria-label="Itens">
        {props.itens.map((i, n) => {
          const produto = produtos.get(i.produto_id);
          const detalhes = [descreverOpcoes(i), i.observacao.trim()].filter(Boolean).join(". ");
          return produto && (
            <li key={n}>
              {produto.foto
                ? <span className="prato"><Foto caminho={produto.foto} /><em>{i.quantidade}x</em></span>
                : <span className="prato so-numero"><em>{i.quantidade}x</em></span>}
              <div><b>{nomeDoItem(produto, i)}</b>{detalhes && <small>{detalhes}</small>}</div>
              <span className="valor">{reais(props.preco(i) * i.quantidade)}</span>
            </li>
          );
        })}
      </ul>

      <ul className="conferir">
        {destino ? (
          <Linha icone={<MapPin />} rotulo="Entregar em" titulo={nomeDoLugar(destino)} ocupado={ocupado} aoTrocar={props.aoTrocar}>
            {destino.apelido && <span>{destino.endereco}</span>}
            <span>{[destino.complemento, destino.bairro, props.cidade].filter(Boolean).join(", ")}</span>
            <button type="button" className="ligacao" disabled={ocupado} onClick={props.aoMarcar}>{destino.ponto && destino.leva ? "Local marcado. Ver no mapa" : "Marcar no mapa"}</button>
          </Linha>
        ) : (
          <Linha icone={<Store />} rotulo="Buscar na loja" titulo={loja.endereco ?? loja.nome} ocupado={ocupado} aoTrocar={props.aoFechar}>
            <span>{loja.cidade} - {loja.uf}</span>
          </Linha>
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
        {props.marcado
          ? <Linha icone={<Clock />} rotulo="Quando" titulo={props.marcado} ocupado={ocupado} aoTrocar={props.aoFechar} />
          : props.previsao && <Linha icone={<Clock />} rotulo="Costuma chegar em" titulo={props.previsao} ocupado={ocupado} />}
        <Linha icone={<User />} rotulo={destino ? "Quem recebe" : "Quem busca"} titulo={props.contato.nome} ocupado={ocupado}>
          <span>{formatarTelefone(props.contato.telefone)}</span>
        </Linha>
        <Linha icone={<Forma />} rotulo="Pagamento" titulo={pagamento.nome} ocupado={ocupado} aoTrocar={props.aoFechar}>
          {pagamento.detalhe && <span>{pagamento.detalhe}</span>}
        </Linha>
      </ul>

      {props.contas}
      <Aceite ao="Ao pedir" />
      <div className="conferir-pe">
        {props.erro && <p className="erro" role="alert">{props.erro}</p>}
        <button type="button" className="botao principal" disabled={ocupado || props.bloqueado} onClick={props.aoConfirmar}>
          {ocupado ? "Enviando..." : props.pagaAgora ? "Ir para o pagamento" : "Fazer pedido"} {!ocupado && <b>{reais(props.total)}</b>}
        </button>
      </div>
    </Janela>
  );
}
