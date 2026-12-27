import { Bike, ChevronDown, Columns3, List, Route, Store } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { BotaoAcao, Janela } from "../componentes/Base";
import { Espera, trocoALevar } from "../componentes/CartaoPedido";
import { type Feito, Selo } from "../componentes/Movimento";
import type { Vista } from "../lib/aparelho";
import { duracao, minutosDesde, reais } from "../lib/formato";
import { simples } from "../lib/texto";
import { faltaPagar, paraDepois, type Pedido, rotuloParaLoja } from "../lib/tipos";
import { comoPagou, daParaBaixar, quantos, somar, valor } from "./BaixaEmVarios";

const VISTAS = [["quadro", "Quadro", Columns3], ["lista", "Lista", List], ["saidas", "Saídas", Route]] as const;

export const TrocarVista = ({ vista, mudar }: { vista: Vista; mudar: (vista: Vista) => void }) => (
  <div className="vistas" role="group" aria-label="Como ver os pedidos">
    {VISTAS.map(([qual, nome, Icone]) => (
      <button key={qual} aria-pressed={vista === qual} onClick={() => mudar(qual)}><Icone aria-hidden /> {nome}</button>
    ))}
  </div>
);

/** Fica sobre a barra de baixo enquanto houver pedido marcado. */
const Barra = ({ marcados, detalhe, limpar, children }: { marcados: Pedido[]; detalhe: string; limpar: () => void; children: ReactNode }) => (
  <div className="barra-sacola barra-varios barra-pedidos">
    <div>
      <span aria-live="polite"><b>{quantos(marcados.length)}</b><small>{detalhe}</small></span>
      <button className="botao texto" onClick={limpar}>Limpar</button>
      {children}
    </div>
  </div>
);

const onde = (p: Pedido) => (p.origem === "balcao" ? "balcão" : p.retirada ? "vai buscar" : p.destino_bairro);
/** Só a rua: o bairro já é o título, e a cidade não ajuda quem está saindo. */
const rua = (p: Pedido) => p.cliente?.endereco?.split(`, ${p.destino_bairro}`)[0];
const quemLeva = (p: Pedido) => p.entregador_nome ?? p.levado_por;

/** Um pedido por linha, na mesma ordem do quadro. Tocar na linha abre o cartão inteiro no lugar dela. */
export function Lista(props: {
  pedidos: Pedido[];
  feitos: Record<string, Feito>;
  acao: (p: Pedido) => ReactNode;
  cartao: (p: Pedido, fechar: () => void) => ReactNode;
  darBaixa: (ids: string[]) => void;
}) {
  const [marcados, setMarcados] = useState<string[]>([]);
  const [aberto, setAberto] = useState("");
  // Quem mudou em outro aparelho sai da conta sozinho.
  const escolhidos = props.pedidos.filter((p) => marcados.includes(p.id) && daParaBaixar(p));
  return (
    <div className={escolhidos.length ? "com-barra" : undefined}>
      <ul className="lista-pedidos">
        {props.pedidos.map((p) => (
          <li key={p.id}>
            {aberto === p.id ? props.cartao(p, () => setAberto("")) : (
              <article id={`pedido-${p.id}`} data-cartao={p.id} className={escolhidos.includes(p) ? "fila marcada" : p.confirmado_em ? "fila" : "fila nova"}>
                {daParaBaixar(p) ? (
                  <label className="marcar-fila">
                    <input type="checkbox" checked={marcados.includes(p.id)} aria-label={`Marcar o pedido nº ${p.numero}, de ${p.cliente?.nome}`}
                      onChange={(e) => setMarcados(e.target.checked ? [...marcados, p.id] : marcados.filter((id) => id !== p.id))} />
                  </label>
                ) : <span className="marcar-fila" />}
                <button className="ver-fila" aria-expanded={false} aria-label={`Ver o pedido nº ${p.numero}, de ${p.cliente?.nome}`} onClick={() => setAberto(p.id)}>
                  <span className="quem">
                    <span><b>{p.cliente?.nome}</b><small>nº {p.numero}, {onde(p)}</small></span>
                    <span className="quanto"><b>{reais(valor(p))}</b><small>{faltaPagar(p) && p.origem !== "balcao" ? "Falta pagar" : comoPagou(p)}</small></span>
                  </span>
                  <Espera pedido={p} />
                  <span className="o-que">
                    <span><strong className={`estado ${p.status}`}>{rotuloParaLoja(p)}</strong>{p.status !== "recebido" && quemLeva(p) && <small> com {quemLeva(p)}</small>}</span>
                    <span className="itens-fila">{p.cliente?.itens}</span>
                  </span>
                  <ChevronDown aria-hidden />
                </button>
                <div className="acoes">{props.acao(p)}</div>
                <Selo feito={props.feitos[p.id]} />
              </article>
            )}
          </li>
        ))}
      </ul>
      {escolhidos.length > 0 && (
        <Barra marcados={escolhidos} detalhe={reais(somar(escolhidos))} limpar={() => setMarcados([])}>
          <button className="botao principal" onClick={() => props.darBaixa(escolhidos.map((p) => p.id))}>Dar baixa</button>
        </Barra>
      )}
    </div>
  );
}

const agrupar = (pedidos: Pedido[], por: (p: Pedido) => string) => [...pedidos.reduce(
  (grupos, p) => grupos.set(por(p), [...(grupos.get(por(p)) ?? []), p]), new Map<string, Pedido[]>()).entries()];

/** Cada um escreve de um jeito: vale a grafia mais comum entre os pedidos. */
const nomeDoBairro = (lista: Pedido[]) => agrupar(lista, (p) => p.destino_bairro.trim()).sort((a, b) => b[1].length - a[1].length)[0]![0];

/** Pedido para levar: aceito, pago e sem ninguém a caminho. */
const paraSair = (p: Pedido) => Boolean(p.confirmado_em) && !p.retirada && !faltaPagar(p) && !paraDepois(p) && (p.status === "recebido" || p.status === "buscando");
const naRua = (p: Pedido) => ["aceito", "na_loja", "coletado"].includes(p.status);

const Parada = ({ pedido: p, children }: { pedido: Pedido; children?: ReactNode }) => (
  <>
    {children}
    <Espera pedido={p} />
    <span><b>{p.cliente?.nome}</b><small>nº {p.numero}, {rua(p)}</small></span>
    <span className="quanto">{comoPagou(p) === "Já pago" ? <small>Já pago</small> : <><b>{reais(valor(p))}</b><small>{comoPagou(p)}</small></>}</span>
  </>
);

/** De um lado, o que falta sair, junto por bairro. Do outro, quem está na rua e o que tem de trazer. */
export function Saidas(props: {
  pedidos: Pedido[];
  /** Quem já levou nos últimos pedidos, para não digitar de novo. */
  nomes: string[];
  temFixos: boolean;
  /** A loja escolheu não usar os entregadores do iziFood. */
  semApp: boolean;
  aoVerQuadro: () => void;
  sair: (ids: string[], quem: string) => Promise<unknown>;
  chamar: (ids: string[], soFixos: boolean) => Promise<unknown>;
  darBaixa: (ids: string[]) => void;
}) {
  const [marcados, setMarcados] = useState<string[]>([]);
  const [escolhendo, setEscolhendo] = useState(false);
  const { pedidos } = props;
  const sair = pedidos.filter(paraSair);
  const escolhidos = sair.filter((p) => marcados.includes(p.id));
  const bairros = agrupar(sair, (p) => simples(p.destino_bairro).trim()).sort((a, b) => b[1].length - a[1].length);
  const saidas = agrupar(pedidos.filter(naRua), (p) => p.entregador_id ?? `loja ${simples(p.levado_por ?? "")}`);
  const novos = pedidos.filter((p) => !p.confirmado_em).length;
  const outros = pedidos.length - novos - sair.length - pedidos.filter(naRua).length;
  const marcar = (ids: string[], sim: boolean) => setMarcados([...marcados.filter((id) => !ids.includes(id)), ...(sim ? ids : [])]);

  return (
    <div className={escolhidos.length ? "com-barra" : undefined}>
      {novos > 0 && (
        <button className="esperando-resposta" onClick={props.aoVerQuadro}>
          <b>{novos === 1 ? "1 pedido novo" : `${novos} pedidos novos`}</b><span>Esperando a sua resposta</span><em>Ver</em>
        </button>
      )}
      <div className="saidas">
        <section aria-label="Para sair">
          <h2>Para sair <span>{sair.length}</span></h2>
          {!sair.length && <p className="nada">Nenhuma entrega esperando.</p>}
          {bairros.map(([chave, lista]) => {
            const ids = lista.map((p) => p.id);
            const todos = ids.every((id) => marcados.includes(id));
            return (
              <div key={chave} className="viagem">
                <div className="titulo-acao">
                  <h3>{nomeDoBairro(lista)}</h3>
                  {lista.length > 1 && <button className="botao texto" onClick={() => marcar(ids, !todos)}>{todos ? "Desmarcar" : `Marcar os ${lista.length}`}</button>}
                </div>
                <ul>
                  {lista.map((p) => (
                    <li key={p.id} id={`pedido-${p.id}`} data-cartao={p.id}>
                      <label>
                        <Parada pedido={p}>
                          <input type="checkbox" checked={marcados.includes(p.id)} onChange={(e) => marcar([p.id], e.target.checked)} />
                        </Parada>
                      </label>
                      {p.status === "buscando" && <small className="chamando">Chamando entregador{p.so_fixos ? " da loja" : ""}</small>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {outros > 0 && <small>{outros === 1 ? "1 pedido não aparece" : `${outros} pedidos não aparecem`} aqui: para retirar ou esperando o pagamento. Veja no quadro ou na lista.</small>}
        </section>
        <section aria-label="Na rua">
          <h2>Na rua <span>{saidas.length}</span></h2>
          {!saidas.length && <p className="nada">Quem sair aparece aqui, com o que tem de trazer.</p>}
          {saidas.map(([chave, lista]) => <NaRua key={chave} lista={lista} darBaixa={props.darBaixa} />)}
        </section>
      </div>
      {escolhidos.length > 0 && (
        <Barra marcados={escolhidos} detalhe={agrupar(escolhidos, (p) => simples(p.destino_bairro).trim()).map(([, lista]) => nomeDoBairro(lista)).join(", ")} limpar={() => setMarcados([])}>
          <button className="botao principal" onClick={() => setEscolhendo(true)}><Bike aria-hidden /> Quem leva?</button>
        </Barra>
      )}
      {escolhendo && escolhidos.length > 0 && (
        <QuemLeva {...props} escolhidos={escolhidos} aoFechar={() => setEscolhendo(false)} aoChamar={() => setMarcados([])} />
      )}
    </div>
  );
}

function NaRua({ lista, darBaixa }: { lista: Pedido[]; darBaixa: (ids: string[]) => void }) {
  const [primeiro] = lista as [Pedido];
  const doApp = Boolean(primeiro.entregador_id);
  const saiu = lista.filter((p) => p.status === "coletado");
  const com = (forma: string) => lista.filter((p) => comoPagou(p) === forma);
  const [dinheiro, cartao] = [com("Dinheiro"), com("Cartão")];
  const troco = dinheiro.reduce((soma, p) => soma + trocoALevar(p), 0);
  const desde = Math.max(...lista.map((p) => minutosDesde(p.atualizado_em)));
  return (
    <div className="viagem">
      <div>
        <h3>{primeiro.entregador_nome ?? primeiro.levado_por ?? "Entrega da loja"}</h3>
        <small>{quantos(lista.length)}, {!saiu.length ? "vindo buscar" : desde ? `saiu há ${duracao(desde)}` : "saiu agora"}</small>
      </div>
      <ul>{lista.map((p) => <li key={p.id} id={`pedido-${p.id}`} data-cartao={p.id}><div><Parada pedido={p} /></div></li>)}</ul>
      {doApp ? (dinheiro.length > 0 && <small>O acerto do dinheiro aparece quando a entrega terminar.</small>) : (
        <>
          {(dinheiro.length > 0 || cartao.length > 0) && (
            <dl className="trazer">
              {dinheiro.length > 0 && <div><dt>Dinheiro para trazer{troco > 0 && <small>já com {reais(troco)} do troco que levou</small>}</dt><dd>{reais(somar(dinheiro) + troco)}</dd></div>}
              {cartao.length > 0 && <div><dt>Na maquininha</dt><dd>{reais(somar(cartao))}</dd></div>}
            </dl>
          )}
          <button className="botao principal" onClick={() => darBaixa(saiu.map((p) => p.id))}>{lista.length === 1 ? "Voltou, dar baixa" : `Voltou, dar baixa nos ${lista.length}`}</button>
        </>
      )}
    </div>
  );
}

function QuemLeva(props: Parameters<typeof Saidas>[0] & { escolhidos: Pedido[]; aoFechar: () => void; aoChamar: () => void }) {
  const { escolhidos, nomes } = props;
  const ids = escolhidos.map((p) => p.id);
  const [quem, setQuem] = useState(nomes[0] ?? "");
  // Quem já está sendo chamado não é chamado de novo.
  const paraChamar = escolhidos.filter((p) => p.status === "recebido").map((p) => p.id);
  const [enviando, setEnviando] = useState(false);
  const chamar = (soFixos: boolean) => async () => {
    await props.chamar(paraChamar, soFixos);
    props.aoChamar();
    props.aoFechar();
  };
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    await props.sair(ids, quem);
    props.aoFechar();
  };
  const troco = escolhidos.reduce((soma, p) => soma + trocoALevar(p), 0);
  return (
    <Janela titulo={`Quem leva ${escolhidos.length === 1 ? "o pedido" : `os ${escolhidos.length}`}?`} aoFechar={props.aoFechar}>
      <form className="varios" onSubmit={enviar}>
        <ul className="nomes">{escolhidos.map((p) => <li key={p.id}>nº {p.numero}, {p.cliente?.nome}, {p.destino_bairro}</li>)}</ul>
        {nomes.length > 0 && (
          <div className="pilulas" role="group" aria-label="Quem já levou">
            {nomes.map((nome) => <button key={nome} type="button" className="pilula" aria-pressed={quem === nome} onClick={() => setQuem(nome)}>{nome}</button>)}
          </div>
        )}
        <label className="campo">
          {nomes.length ? "Ou escreva o nome" : "Nome de quem leva"}
          <input value={quem} maxLength={40} autoComplete="off" autoCapitalize="words" onChange={(e) => setQuem(e.target.value)} />
        </label>
        {troco > 0 && <p className="trazer"><span>Troco para levar</span><b>{reais(troco)}</b></p>}
        <p>Quem pediu pelo app recebe um aviso de que está a caminho.</p>
        <div className="acoes">
          <button className="botao principal" disabled={enviando}><Store aria-hidden /> {quem.trim() ? `Saiu com ${quem.trim()}` : "Saiu para entrega"}</button>
          {paraChamar.length > 0 && props.temFixos && <BotaoAcao classe="secundario" acao={chamar(true)}>Chamar meus entregadores no app</BotaoAcao>}
          {paraChamar.length > 0 && !props.semApp && <BotaoAcao classe={props.temFixos ? "texto" : "secundario"} acao={chamar(false)}>Chamar todos da cidade</BotaoAcao>}
        </div>
      </form>
    </Janela>
  );
}
