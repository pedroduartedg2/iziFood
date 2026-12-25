import { Clock, MapPin, MessageCircle, Phone, Printer, Star, Store } from "lucide-react";
import type { ReactNode } from "react";
import { formatarTelefone, haQuanto, linkMapa, linkWhatsApp, marcado, quando, reais } from "../lib/formato";
import { Avatar } from "./Avatar";
import { Media } from "./Estrelas";
import { type Feito, Selo } from "./Movimento";
import { type Pedido, type Perfil, ROTULO_STATUS, ROTULO_VEICULO, rotuloParaLoja } from "../lib/tipos";

function Contato({ nome, telefone }: { nome: string; telefone: string }) {
  return (
    <span className="contato">
      <a className="icone" href={`tel:+55${telefone}`} aria-label={`Ligar para ${nome}, ${formatarTelefone(telefone)}`}>
        <Phone />
      </a>
      <a className="icone" href={linkWhatsApp(telefone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${nome}`}>
        <MessageCircle />
      </a>
    </span>
  );
}

export const trocoALevar = ({ pagamento, cliente }: Pedido) =>
  pagamento === "dinheiro" && cliente?.troco_centavos ? Math.max(cliente.troco_centavos - cliente.valor_centavos, 0) : 0;

export function cobranca(p: Pedido): { texto: string; cobrar: boolean } {
  const valor = p.cliente ? ` ${reais(p.cliente.valor_centavos)}` : "";
  if (p.origem === "balcao") {
    if (!p.pago_em) return { texto: `Falta receber${valor}`, cobrar: true };
    return { texto: `Pago ${p.pagamento === "dinheiro" ? "em dinheiro" : p.pagamento === "pix" ? "com Pix" : "no cartão"}`, cobrar: false };
  }
  if (p.pagamento === "cartao") return { texto: `Cobrar${valor} no cartão`, cobrar: true };
  if (p.pagamento === "dinheiro") {
    const troco = trocoALevar(p);
    return { texto: `Cobrar${valor} em dinheiro${troco ? `, levar ${reais(troco)} de troco${p.troco_da_loja === false ? " do entregador" : p.troco_da_loja ? " da loja" : ""}` : ""}`, cobrar: true };
  }
  return { texto: "Já está pago", cobrar: false };
}

const Cobranca = ({ pedido }: { pedido: Pedido }) => {
  const { texto, cobrar } = cobranca(pedido);
  return <p className={cobrar ? "cobranca cobrar" : "cobranca"}>{texto}</p>;
};

function situacaoNoApp(p: Pedido, automatico: boolean) {
  if (p.pagamento === "credito") {
    if (p.pix_confirmado_em) return "Pago com cartão no app";
    return p.confirmado_em ? "Esperando a pessoa pagar com cartão no app" : "Vai pagar com cartão no app quando você aceitar";
  }
  if (p.pix_confirmado_em) return "Pix recebido";
  if (!p.confirmado_em) return "Vai pagar com Pix quando você aceitar";
  if (automatico && !p.pix_informado_em) return "Esperando o Pix. O iziFood confirma sozinho quando cair";
  return p.pix_informado_em ? "O cliente avisou que pagou" : "O cliente já recebeu o código para pagar";
}

export interface Online {
  fixos: number;
  todos: number;
}

function quemFoiChamado({ so_fixos }: Pedido, { fixos, todos }: Online, semApp: boolean) {
  if (so_fixos) {
    if (!fixos) return `Nenhum dos seus entregadores está online agora. Se tiver pressa, ${semApp ? "leve você mesmo" : "chame todos da cidade"}.`;
    return fixos === 1 ? "1 entregador seu foi avisado." : `${fixos} entregadores seus foram avisados.`;
  }
  if (!todos) return "Nenhum entregador online agora. Espere alguém entrar ou leve você mesmo.";
  return todos === 1 ? "1 entregador online foi avisado." : `${todos} entregadores online foram avisados.`;
}

/** O que a loja precisa saber: o que preparar, para quem e quem está levando. */
export function CartaoLoja(props: { pedido: Pedido; online: Online | null; semApp: boolean; foto?: string; feito?: Feito; pixAutomatico: boolean; aoImprimir: () => void; children: ReactNode }) {
  const { pedido: p, online, children } = props;
  const { cliente } = p;
  if (!cliente) return null;
  return (
    <article id={`pedido-${p.id}`} data-cartao={p.id} className={p.confirmado_em ? "cartao" : "cartao novo"}>
      <header>
        <div>
          <strong className={`estado ${p.status}`}>{rotuloParaLoja(p)}</strong>
          <small>nº {p.numero}, {haQuanto(p.criado_em)}</small>
        </div>
        <div className="taxa">
          <b>{reais(cliente.valor_centavos)}</b>
          <small>{p.origem === "balcao" ? "balcão" : p.retirada ? "retirada" : `entrega ${reais(p.taxa_centavos)}`}</small>
        </div>
        <button className="icone" aria-label={`Imprimir pedido nº ${p.numero}`} onClick={props.aoImprimir}><Printer /></button>
      </header>
      {p.agendado_para && <p className="marcado"><Clock aria-hidden /> Para {marcado(p.agendado_para)}</p>}
      <p className="itens">{cliente.itens}</p>
      {cliente.observacao && <p className="observacao copiavel">{cliente.observacao}</p>}
      {cliente.desconto_centavos > 0 && (
        <p className="cobranca">Cupom {cliente.cupom}, {reais(cliente.desconto_centavos)} de desconto já no total</p>
      )}
      {(p.pagamento === "pix" || p.pagamento === "credito") && p.origem !== "balcao"
        ? <p className={p.pix_informado_em && !p.pix_confirmado_em ? "cobranca cobrar" : "cobranca"}>{situacaoNoApp(p, props.pixAutomatico)}</p>
        : <Cobranca pedido={p} />}
      <div className="pessoa">
        {p.origem !== "balcao" && <Avatar medio nome={cliente.nome} foto={props.foto} />}
        <div>
          <b>{cliente.nome}</b>
          <span className="copiavel">{p.origem === "balcao" ? "Pediu no balcão" : p.retirada ? "Vai buscar no balcão" : cliente.endereco}{cliente.complemento && ` (${cliente.complemento})`}</span>
        </div>
        {cliente.telefone && <Contato nome={cliente.nome} telefone={cliente.telefone} />}
      </div>
      {p.entrega_propria && <p className="observacao">Entrega feita pela loja.</p>}
      {p.entregador_nome && (
        <div className="pessoa entregador">
          <div>
            <b>{p.entregador_nome}</b>
            <span>
              {[p.entregador_veiculo && ROTULO_VEICULO[p.entregador_veiculo], p.entregador_placa].filter(Boolean).join(", ")}
              {p.entregador_nota && <> <Media nota={p.entregador_nota} /></>}
            </span>
          </div>
          <Contato nome={p.entregador_nome} telefone={p.entregador_telefone!} />
        </div>
      )}
      {p.status === "buscando" && online !== null && (
        <p className="observacao">{quemFoiChamado(p, online, props.semApp)}</p>
      )}
      <div className="acoes">{children}</div>
      <Selo feito={props.feito} />
    </article>
  );
}

/** O entregador vê o trajeto, mas só os contatos e detalhes da parada em que está. */
export function CartaoEntregador({ pedido: p, feito, children }: { pedido: Pedido; feito?: Feito; children: ReactNode }) {
  const { cliente } = p;
  const naColeta = p.status === "aceito" || p.status === "na_loja";
  const indoAoCliente = p.status === "coletado";
  return (
    <article id={`pedido-${p.id}`} data-cartao={p.id} className="cartao">
      <header>
        <strong className={`estado ${p.status}`}>
          {p.status === "buscando" ? "Entrega disponível" : p.status === "aceito" ? "Vá até a loja" : p.status === "na_loja" ? "Pegue o pedido" : "Leve ao cliente"}
        </strong>
        <div className="taxa"><b>{reais(p.taxa_centavos)}</b><small>você recebe</small></div>
      </header>
      <ol className="trajeto">
        <li className={naColeta ? "atual" : indoAoCliente ? "feita" : ""}>
          <Store aria-hidden />
          <div>
            <b>{p.loja_nome}</b>
            {!indoAoCliente && <span className="copiavel">{p.loja_endereco}</span>}
          </div>
          {naColeta && <Contato nome={p.loja_nome} telefone={p.loja_telefone} />}
        </li>
        <li className={indoAoCliente ? "atual" : ""}>
          <MapPin aria-hidden />
          <div>
            <b>{indoAoCliente && cliente ? cliente.nome : p.destino_bairro}</b>
            {indoAoCliente && cliente && (
              <span className="copiavel">{cliente.endereco}{cliente.complemento && ` (${cliente.complemento})`}</span>
            )}
          </div>
          {indoAoCliente && cliente?.telefone && <Contato nome={cliente.nome} telefone={cliente.telefone} />}
        </li>
      </ol>
      {p.status === "na_loja" && cliente && (
        <div className="retirada">
          <span>Diga na loja</span>
          <b>Pedido nº {p.numero}, {cliente.nome}</b>
          <p className="itens">{cliente.itens}</p>
        </div>
      )}
      {indoAoCliente && cliente?.observacao && <p className="observacao copiavel">{cliente.observacao}</p>}
      <Cobranca pedido={p} />
      <div className="acoes">
        {(p.status === "aceito" || indoAoCliente) && (
          <a className="botao secundario" target="_blank" rel="noreferrer"
            href={linkMapa(indoAoCliente ? (cliente?.endereco ?? p.destino_bairro) : p.loja_endereco)}>
            Abrir rota no mapa
          </a>
        )}
        {children}
      </div>
      <Selo feito={feito} />
    </article>
  );
}

export function LinhaHistorico({ pedido: p, papel }: { pedido: Pedido; papel: Perfil["tipo"] }) {
  const empresa = papel === "empresa";
  return (
    <li id={`pedido-${p.id}`} className="linha">
      <div>
        <b>{empresa ? (p.cliente?.nome ?? p.destino_bairro) : `${p.loja_nome} → ${p.destino_bairro}`}</b>
        <small>
          nº {p.numero}, {quando(p.atualizado_em)}
          {empresa && (p.origem === "balcao" ? ", balcão" : p.retirada ? ", retirada" : p.entrega_propria ? ", entrega da loja" : p.entregador_nome && `, com ${p.entregador_nome}`)}
          {p.devolver_centavos && !p.acertado_em && ", falta acertar o dinheiro"}
          {empresa && p.cliente?.nota && <>. Nota <span className="nota"><Star aria-hidden /> {p.cliente.nota}<span className="so-leitor"> de 5</span></span></>}
        </small>
      </div>
      <div className="taxa">
        <strong className={`estado ${p.status}`}>{ROTULO_STATUS[p.status]}</strong>
        <small>{reais(empresa && p.cliente ? p.cliente.valor_centavos : p.taxa_centavos)}</small>
      </div>
    </li>
  );
}
