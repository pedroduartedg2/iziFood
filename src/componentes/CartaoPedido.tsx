import { MapPin, MessageCircle, Navigation, Phone, Store } from "lucide-react";
import type { ReactNode } from "react";
import { formatarTelefone, linkMapa, linkWhatsApp, quando, reais } from "../lib/formato";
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

function cobranca(p: Pedido) {
  const valor = p.cliente ? ` ${reais(p.cliente.valor_centavos)}` : "";
  if (p.pagamento === "pago") return "Já está pago";
  if (p.pagamento === "cartao") return `Cobrar${valor} no cartão`;
  const troco = p.cliente?.troco_centavos
    ? `, levar ${reais(p.cliente.troco_centavos - p.cliente.valor_centavos)} de troco`
    : "";
  return `Cobrar${valor} em dinheiro${troco}`;
}

/** Cartão de um pedido em andamento, com o trajeto da loja até o cliente. */
export function CartaoPedido(props: { pedido: Pedido; papel: Perfil["tipo"]; children?: ReactNode }) {
  const { pedido: p, papel } = props;
  const { cliente } = p;
  const entregador = papel === "entregador";
  const emRota = p.status === "aceito" || p.status === "na_loja" || p.status === "coletado";
  const paradaLoja = p.status === "aceito" || p.status === "na_loja" ? "atual" : p.status === "coletado" ? "feita" : "";
  const paradaCliente = p.status === "coletado" ? "atual" : "";

  return (
    <article className={p.confirmado_em ? "cartao" : "cartao novo"}>
      <header>
        <div>
          <strong className={`estado ${p.status}`}>
            {!entregador ? rotuloParaLoja(p) : p.status === "buscando" ? "Entrega disponível" : ROTULO_STATUS[p.status]}
          </strong>
          <small>nº {p.numero}, {quando(p.criado_em)}</small>
        </div>
        <div className="taxa">
          <b>{reais(!entregador && cliente ? cliente.valor_centavos : p.taxa_centavos)}</b>
          <small>{entregador ? "você recebe" : `entregador ${reais(p.taxa_centavos)}`}</small>
        </div>
      </header>

      <ol className="trajeto">
        <li className={paradaLoja}>
          <Store aria-hidden />
          <div>
            <b>{p.loja_nome}</b>
            {entregador && <span>{p.loja_endereco}</span>}
            {p.pronto && p.status !== "coletado" && <em>Pedido pronto para coleta</em>}
          </div>
          {entregador && emRota && <Contato nome={p.loja_nome} telefone={p.loja_telefone} />}
        </li>
        <li className={paradaCliente}>
          <MapPin aria-hidden />
          <div>
            <b>{cliente?.nome ?? p.destino_bairro}</b>
            {cliente ? (
              <span>
                {cliente.endereco}
                {cliente.complemento && ` (${cliente.complemento})`}
              </span>
            ) : (
              <span>Endereço completo depois de aceitar</span>
            )}
          </div>
          {cliente && <Contato nome={cliente.nome} telefone={cliente.telefone} />}
        </li>
      </ol>

      {cliente && <p className="itens">{cliente.itens}</p>}
      {cliente?.observacao && <p className="observacao">{cliente.observacao}</p>}
      <p className={p.pagamento === "pago" ? "cobranca" : "cobranca cobrar"}>{cobranca(p)}</p>

      {!entregador && p.entregador_nome && (
        <div className="entregador">
          <div>
            <b>{p.entregador_nome}</b>
            <span>
              {[p.entregador_veiculo && ROTULO_VEICULO[p.entregador_veiculo], p.entregador_placa].filter(Boolean).join(", ")}
            </span>
          </div>
          <Contato nome={p.entregador_nome} telefone={p.entregador_telefone!} />
        </div>
      )}

      {entregador && emRota && (
        <a
          className="botao secundario"
          href={linkMapa(p.status === "coletado" ? cliente?.endereco ?? p.destino_bairro : p.loja_endereco)}
          target="_blank"
          rel="noreferrer"
        >
          <Navigation /> {p.status === "coletado" ? "Rota até o cliente" : "Rota até a loja"}
        </a>
      )}
      {props.children && <div className="acoes">{props.children}</div>}
    </article>
  );
}

export function LinhaHistorico({ pedido: p, papel }: { pedido: Pedido; papel: Perfil["tipo"] }) {
  return (
    <li className="linha">
      <div>
        <b>{papel === "empresa" ? (p.cliente?.nome ?? p.destino_bairro) : `${p.loja_nome} → ${p.destino_bairro}`}</b>
        <small>
          nº {p.numero}, {quando(p.atualizado_em)}
          {papel === "empresa" && p.entregador_nome && `, com ${p.entregador_nome}`}
        </small>
      </div>
      <div className="taxa">
        <strong className={`estado ${p.status}`}>{ROTULO_STATUS[p.status]}</strong>
        <small>{reais(p.taxa_centavos)}</small>
      </div>
    </li>
  );
}
