import { ChevronDown, ChevronRight, Clock, MapPin, MessageCircle, Navigation, Phone, Printer, Route, Star, Store } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { duracao, formatarTelefone, linkWaze, linkWhatsApp, marcado, minutosDesde, quando, reais } from "../lib/formato";
import type { Ponto } from "../lib/cidades";
import { linkMapa, noMapa } from "../lib/rota";
import { Avatar } from "./Avatar";
import { Media } from "./Estrelas";
import { type Feito, Selo } from "./Movimento";
import { MOTIVOS, ondeCome, type Pedido, type Perfil, ROTULO_STATUS, ROTULO_VEICULO, rotuloParaLoja } from "../lib/tipos";

export function Contato({ nome, telefone }: { nome: string; telefone: string }) {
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

/** O ponto exato, quando a loja já sabe. O texto é a segunda opção: o mapa às vezes acha outro lugar com nome parecido. */
export const lugarDoCliente = (p: Pedido) => p.cliente?.ponto ?? p.cliente?.endereco ?? p.destino_bairro;

/** O próximo passo de quem está saindo. Depois de abrir a rota, quem ganha destaque é o botão de quem chegou. */
export function Rota({ endereco, principal, aoAbrir }: { endereco: string | Ponto; principal: boolean; aoAbrir: () => void }) {
  const falta = typeof endereco === "string" && noMapa(endereco).falta;
  return (
    <div className="rota">
      <a className={`botao ${principal ? "principal" : "secundario"}`} target="_blank" rel="noreferrer" href={linkMapa(endereco)} onClick={aoAbrir}>
        <Navigation aria-hidden /> Ver rota no Maps
      </a>
      <a className="botao secundario" target="_blank" rel="noreferrer" href={linkWaze(String(endereco))} onClick={aoAbrir} aria-label="Ver rota no Waze">Waze</a>
      {falta && <small>O Maps vai até a rua. Lá, procure o número {falta}.</small>}
    </div>
  );
}

export const trocoALevar = ({ pagamento, cliente }: Pedido) =>
  pagamento === "dinheiro" && cliente?.troco_centavos ? Math.max(cliente.troco_centavos - cliente.valor_centavos, 0) : 0;

export function cobranca(p: Pedido): { texto: string; cobrar: boolean } {
  const total = p.cliente?.valor_centavos ?? p.total_centavos;
  const valor = total ? ` ${reais(total)}` : "";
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

export const Cobranca = ({ pedido }: { pedido: Pedido }) => {
  const { texto, cobrar } = cobranca(pedido);
  return <p className={cobrar ? "cobranca cobrar" : "cobranca"}>{texto}</p>;
};

function situacaoNoApp(p: Pedido, automatico: boolean) {
  if (p.pagamento === "credito") {
    if (p.reservado) return p.status === "cancelado" ? "Cartão no app, não cobrado" : p.confirmado_em ? "Cartão aprovado, cobrando agora" : "Cartão aprovado. A cobrança sai quando você aceitar";
    if (p.pix_confirmado_em) return "Pago com cartão no app";
    return p.confirmado_em ? "Esperando a pessoa pagar com cartão no app" : "Vai pagar com cartão no app quando você aceitar";
  }
  if (p.pix_confirmado_em) return p.confirmado_em ? "Pix recebido" : "Já pagou com Pix";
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

/** Desde quando a pessoa espera. Pedido marcado começa a contar quando chega a hora de preparar. */
export const esperaDesde = (p: Pedido) => (p.agendado_para && p.lembrado_em) || p.criado_em;

/** Quanto a pessoa já esperou, em cores: a loja acha o atrasado sem ler. */
export function Espera({ pedido: p }: { pedido: Pedido }) {
  const minutos = minutosDesde(esperaDesde(p));
  // Um pedido novo tem 15 minutos para ser respondido. Depois vale a hora prometida ou, sem ela, o tempo comum de uma entrega.
  const prometido = p.previsto_para && !(p.retirada && p.pronto) ? minutos + Math.ceil((Date.parse(p.previsto_para) - Date.now()) / 60_000) : null;
  const [atencao, atrasado] = !p.confirmado_em ? [4, 9] : prometido !== null ? [prometido - 10, prometido] : [25, 45];
  return (
    <b className={`espera${minutos >= atrasado ? " atrasado" : minutos >= atencao ? " atencao" : ""}`}>
      <span className="so-leitor">Esperando há </span>{minutos ? duracao(minutos) : "agora"}
    </b>
  );
}

/** O que a loja precisa saber: há quanto tempo, o que preparar e o próximo passo. O resto abre no toque. */
export function CartaoLoja(props: {
  pedido: Pedido; online: Online | null; semApp: boolean; foto?: string; feito?: Feito; pixAutomatico: boolean; aoImprimir: () => void;
  /** Os botões que só fazem falta de vez em quando. */
  mais: ReactNode;
  /** O botão que encerra a entrega só ganha destaque depois que a pessoa abriu a rota. */
  children: (naRua: boolean) => ReactNode;
  /** Na lista: o cartão já vem com tudo à vista, e fechar volta para a linha. */
  aoRecolher?: () => void;
}) {
  const { pedido: p, online, children, aoRecolher } = props;
  const { cliente } = p;
  const novo = !p.confirmado_em;
  // Na hora de levar, a pessoa precisa ver tudo.
  const inteiro = p.status === "coletado" && p.entrega_propria;
  const [naRua, setNaRua] = useState(false);
  const [tocou, setTocou] = useState<boolean>();
  const id = useId();
  if (!cliente) return null;
  const aberto = inteiro || Boolean(aoRecolher ?? tocou);
  const noApp = (p.pagamento === "pix" || p.pagamento === "credito") && p.origem !== "balcao";
  const { texto, cobrar } = noApp
    ? { texto: situacaoNoApp(p, props.pixAutomatico), cobrar: Boolean(p.pix_informado_em && !p.pix_confirmado_em) }
    : cobranca(p);
  const onde = p.origem === "balcao" ? "Balcão" : p.no_local ? ondeCome(p) : p.retirada ? "Vai buscar" : p.destino_bairro;
  return (
    <article id={`pedido-${p.id}`} data-cartao={p.id} className={novo ? "cartao compacto novo" : "cartao compacto"}>
      <header>
        <Espera pedido={p} />
        <div>
          <strong className={`estado ${p.status}`}>{rotuloParaLoja(p)}</strong>
          <small>nº {p.numero}, <b>{reais(cliente.valor_centavos)}</b>{p.previsto_para && <>, até <b>{quando(p.previsto_para)}</b></>}</small>
        </div>
        <button className="icone" aria-label={`Imprimir pedido nº ${p.numero}`} onClick={props.aoImprimir}><Printer /></button>
      </header>
      {p.agendado_para && <p className="marcado"><Clock aria-hidden /> Para {marcado(p.agendado_para)}</p>}
      <p className="itens">{cliente.itens}</p>
      {cliente.observacao && <p className="observacao copiavel">{cliente.observacao}</p>}
      {p.tirados && p.status === "recebido" && (
        <p className="observacao">Faltou {p.tirados}. {p.mudanca_aceita ? "A pessoa aceitou ficar sem." : "A pessoa ainda não respondeu, e pode cancelar."}</p>
      )}
      {p.devolucao_centavos && p.devolucao_pela_loja && <p className="cobranca cobrar">Devolva {reais(p.devolucao_centavos)} para {cliente.nome}</p>}
      {inteiro ? (
        <p className={cobrar ? "cobranca cobrar" : "cobranca"}>{texto}</p>
      ) : (
        <button className="abrir" aria-expanded={aberto} aria-controls={id} onClick={aoRecolher ?? (() => setTocou(!aberto))}>
          <span>
            <b>{cliente.nome}</b>{p.origem !== "balcao" && `, ${onde}`}
            <small className={cobrar ? "cobranca cobrar" : "cobranca"}>{texto}</small>
          </span>
          {novo && <em>{aberto ? "Fechar" : "Ver ou recusar"}</em>}
          <ChevronDown aria-label={novo ? undefined : aberto ? "Fechar detalhes" : "Ver detalhes"} aria-hidden={novo || undefined} />
        </button>
      )}
      {aberto && (
        <div id={id} className="detalhes">
          {!p.retirada && <p className="cobranca">Entrega {p.taxa_centavos ? reais(p.taxa_centavos) : "grátis"}, já no total</p>}
          {cliente.desconto_centavos > 0 && (
            <p className="cobranca">Cupom {cliente.cupom}, {reais(cliente.desconto_centavos)} de desconto já no total</p>
          )}
          <div className="pessoa">
            {p.origem !== "balcao" && <Avatar medio nome={cliente.nome} foto={props.foto} />}
            <div>
              {inteiro && <b>{cliente.nome}</b>}
              <span className="copiavel">{p.origem === "balcao" ? "Pediu no balcão" : p.no_local ? (p.mesa ? `Está na mesa ${p.mesa}` : "Está na loja, chame pelo nome") : p.retirada ? "Vai buscar no balcão" : cliente.endereco}{cliente.complemento && ` (${cliente.complemento})`}</span>
            </div>
            {cliente.telefone && <Contato nome={cliente.nome} telefone={cliente.telefone} />}
          </div>
        </div>
      )}
      {p.entrega_propria && p.status !== "coletado" && <p className="observacao">Entrega feita pela loja.</p>}
      {p.levado_por && p.status === "coletado" && <p className="observacao">Com {p.levado_por}.</p>}
      {p.entregador_nome && (
        <div className="pessoa entregador">
          <div>
            <b>{p.entregador_nome}</b>
            <span>
              {p.status === "aceito" ? "Aceitou" : p.status === "na_loja" ? "Chegou" : "Saiu"} {minutosDesde(p.atualizado_em) ? `há ${duracao(minutosDesde(p.atualizado_em))}` : "agora"}
              {aberto && [p.entregador_veiculo && ROTULO_VEICULO[p.entregador_veiculo], p.entregador_placa].filter(Boolean).map((x) => `, ${x}`)}
              {aberto && p.entregador_nota && <> <Media nota={p.entregador_nota} /></>}
            </span>
          </div>
          {p.entregador_telefone && <Contato nome={p.entregador_nome} telefone={p.entregador_telefone} />}
        </div>
      )}
      {p.status === "buscando" && online !== null && (
        <p className="observacao">{quemFoiChamado(p, online, props.semApp)}</p>
      )}
      <div className="acoes">
        {inteiro && <Rota endereco={lugarDoCliente(p)} principal={!naRua} aoAbrir={() => setNaRua(true)} />}
        {children(naRua)}
        {aberto && props.mais}
        {inteiro && aoRecolher && <button className="botao texto" onClick={aoRecolher}>Fechar</button>}
      </div>
      <Selo feito={props.feito} />
    </article>
  );
}

/** O entregador vê o trajeto, mas só os contatos e detalhes da parada em que está. */
/** combina: a entrega que a pessoa já aceitou nesta loja, no mesmo caminho desta. */
export function CartaoEntregador({ pedido: p, feito, combina, children }: { pedido: Pedido; feito?: Feito; combina?: Pedido; children: (naRua: boolean) => ReactNode }) {
  const { cliente } = p;
  /** O trecho em que a pessoa já abriu a rota: até a loja ou até o cliente. */
  const [abriu, setAbriu] = useState("");
  const naRua = abriu === p.status;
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
      {p.status === "buscando" && minutosDesde(p.atualizado_em) > 0 && (
        <p className="marcado"><Clock aria-hidden /> Pronto há {duracao(minutosDesde(p.atualizado_em))}, esperando alguém levar</p>
      )}
      {combina && <p className="marcado"><Route aria-hidden /> No mesmo caminho da sua entrega para {combina.destino_bairro}</p>}
      {p.previsto_para && p.status !== "buscando" && <p className="marcado"><Clock aria-hidden /> A loja prometeu para {quando(p.previsto_para)}</p>}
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
          <Rota endereco={indoAoCliente ? lugarDoCliente(p) : p.loja_endereco} principal={!naRua} aoAbrir={() => setAbriu(p.status)} />
        )}
        {children(naRua)}
      </div>
      <Selo feito={feito} />
    </article>
  );
}

/** Por que o pedido acabou assim, quando não foi do jeito comum. */
export const comoAcabou = (p: Pedido) =>
  p.fim_automatico === "sem_resposta" ? "Cancelado sozinho: ninguém respondeu a tempo"
    : p.fim_automatico === "sem_pagamento" ? "Cancelado sozinho: a pessoa não pagou a tempo"
    : p.motivo ? `Motivo: ${MOTIVOS[p.motivo].loja.toLowerCase()}`
    : p.sem_codigo ? "Entregue sem o código do cliente" : "";

/** aoAbrir: só na loja, para rever o pedido inteiro. */
export function LinhaHistorico({ pedido: p, papel, aoAbrir }: { pedido: Pedido; papel: Perfil["tipo"]; aoAbrir?: () => void }) {
  const empresa = papel === "empresa";
  const conteudo = (
    <>
      <div>
        <b>{empresa ? (p.cliente?.nome ?? p.destino_bairro) : `${p.loja_nome} → ${p.destino_bairro}`}</b>
        <small>
          nº {p.numero}, {quando(p.atualizado_em)}
          {empresa && (p.origem === "balcao" ? ", balcão" : p.no_local ? `, ${ondeCome(p).toLowerCase()}` : p.retirada ? ", retirada" : p.entrega_propria ? (p.levado_por ? `, com ${p.levado_por}` : ", entrega da loja") : p.entregador_nome && `, com ${p.entregador_nome}`)}
          {p.devolver_centavos && !p.acertado_em && ", falta acertar o dinheiro"}
          {empresa && p.cliente?.nota && <>. Nota <span className="nota"><Star aria-hidden /> {p.cliente.nota}<span className="so-leitor"> de 5</span></span></>}
        </small>
        {empresa && comoAcabou(p) && <small>{comoAcabou(p)}</small>}
      </div>
      <div className="taxa">
        <strong className={`estado ${p.status}`}>{ROTULO_STATUS[p.status]}</strong>
        <small>{reais(empresa && p.cliente ? p.cliente.valor_centavos : p.taxa_centavos)}</small>
      </div>
      {aoAbrir && <ChevronRight aria-hidden />}
    </>
  );
  return (
    <li id={`pedido-${p.id}`} className={aoAbrir ? undefined : "linha"}>
      {aoAbrir ? <button className="linha" onClick={aoAbrir}>{conteudo}</button> : conteudo}
    </li>
  );
}
