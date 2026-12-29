import { ArrowDown, ArrowUp, Bike, Check, ChevronDown, Columns3, List, MapPinned, MessageCircle, Route, Store } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { BotaoAcao, Janela } from "../componentes/Base";
import { Espera, esperaDesde, lugarDoCliente, trocoALevar } from "../componentes/CartaoPedido";
import { MapaDoPino } from "../componentes/MapaDoPino";
import { type Feito, Selo } from "../componentes/Movimento";
import type { Vista } from "../lib/aparelho";
import { enderecoDo, PAINEL_DEMO } from "../lib/apps";
import { separarEndereco } from "../lib/cep";
import { chaveCidade, type Ponto, posicaoDoAparelho } from "../lib/cidades";
import { duracao, linkParaMandar, minutosDesde, porVolta, quando, reais } from "../lib/formato";
import { temPrecisao } from "../lib/longe";
import { linksDaRota, ordenar, type Parada as Lugar, previsoes, sairAte, sugerir } from "../lib/rota";
import { chamar, supabase } from "../lib/supabase";
import { simples } from "../lib/texto";
import { faltaPagar, ondeCome, paraDepois, type Pedido, rotuloParaLoja } from "../lib/tipos";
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

const onde = (p: Pedido) => (p.origem === "balcao" ? "balcão" : p.no_local ? ondeCome(p).toLowerCase() : p.retirada ? "vai buscar" : p.destino_bairro);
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

/** Onde ficam a loja e cada entrega. certo: alguém já esteve lá. Os outros usam o meio do bairro. */
interface Pontos {
  loja: Ponto | null;
  paradas: Record<string, { ponto: Ponto; certo: boolean }>;
}

function usePontos(ids: string[]) {
  const [pontos, setPontos] = useState<Pontos | null>(null);
  const [vez, setVez] = useState(0);
  const chave = [...ids].sort().join();
  useEffect(() => {
    if (!chave) return;
    let vale = true;
    // Sem resposta, a saída continua funcionando como antes, por bairro.
    chamar<Pontos>("pontos_da_rota", { p_ids: chave.split(",") }).then((p) => vale && setPontos(p), () => {});
    return () => void (vale = false);
  }, [chave, vez]);
  return { pontos, reler: () => setVez((v) => v + 1) };
}

const lugarNaRota = (p: Pedido, pontos: Pontos | null): Lugar => ({
  id: p.id, bairro: p.destino_bairro, espera: minutosDesde(esperaDesde(p)), ponto: pontos?.paradas[p.id]?.ponto,
  prometido: p.previsto_para ? Date.parse(p.previsto_para) : undefined,
});
const naHora = (ms: number) => quando(new Date(ms).toISOString());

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
  /** A loja, para quem pode marcar onde ela fica. */
  empresa: string | null;
}) {
  const [marcados, setMarcados] = useState<string[]>([]);
  const [escolhendo, setEscolhendo] = useState(false);
  const { pedidos } = props;
  const sair = pedidos.filter(paraSair);
  const escolhidos = sair.filter((p) => marcados.includes(p.id));
  const bairros = agrupar(sair, (p) => simples(p.destino_bairro).trim()).sort((a, b) => b[1].length - a[1].length);
  const { pontos, reler } = usePontos(sair.map((p) => p.id));
  const lugar = (p: Pedido) => lugarNaRota(p, pontos);
  // O que acabou de ser aceito ainda está na cozinha.
  const juntos = escolhidos.length ? null : sugerir(pontos?.loja ?? null, sair.filter((p) => p.pronto || minutosDesde(esperaDesde(p)) > 9).map(lugar));
  const juntosAte = juntos && sairAte(pontos?.loja ?? null, juntos.ids.map((id) => lugar(sair.find((p) => p.id === id)!)));
  const saidas = agrupar(pedidos.filter(naRua), (p) => p.entregador_id ?? p.saida ?? `loja ${simples(p.levado_por ?? "")}`);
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
          {props.empresa && pontos && !pontos.loja && <MarcarLoja empresa={props.empresa} aoMarcar={reler} />}
          {juntos && (
            <div className="viagem sugestao">
              <div>
                <h3>Dá para levar {juntos.ids.length === 2 ? "estes dois" : `estes ${juntos.ids.length}`} juntos</h3>
                <small>Ficam no mesmo caminho. Uns {juntos.minutos} minutos, contando a volta.</small>
                {juntosAte && <small className={juntosAte < Date.now() ? "sair passou" : "sair"}>
                  {juntosAte < Date.now() ? "Já passou da hora de sair" : `Saindo até ${naHora(juntosAte)}, todos recebem na hora`}
                </small>}
              </div>
              <p>{juntos.ids.map((id) => sair.find((p) => p.id === id)!).map((p) => `${p.cliente?.nome}, ${p.destino_bairro}`).join(" · ")}</p>
              <button className="botao secundario" onClick={() => marcar(juntos.ids, true)}><Route aria-hidden /> Marcar {juntos.ids.length === 2 ? "os dois" : `os ${juntos.ids.length}`}</button>
            </div>
          )}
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
                  {lista.map((p) => {
                    const ate = sairAte(pontos?.loja ?? null, [lugar(p)]);
                    return (
                    <li key={p.id} id={`pedido-${p.id}`} data-cartao={p.id}>
                      <label>
                        <Parada pedido={p}>
                          <input type="checkbox" checked={marcados.includes(p.id)} onChange={(e) => marcar([p.id], e.target.checked)} />
                        </Parada>
                      </label>
                      {p.status === "buscando" && <small className="chamando">Chamando entregador{p.so_fixos ? " da loja" : ""}</small>}
                      {ate && <small className={ate < Date.now() ? "sair passou" : "sair"}>{ate < Date.now() ? "Já passou da hora de sair" : `Sair até ${naHora(ate)}`}</small>}
                    </li>
                    );
                  })}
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
        <QuemLeva {...props} escolhidos={escolhidos} sugerida={ordenar(pontos?.loja ?? null, escolhidos.map(lugar))} loja={pontos?.loja ?? null} aoFechar={() => setEscolhendo(false)} aoChamar={() => setMarcados([])} />
      )}
    </div>
  );
}

/** Uma vez só, com alguém dentro da loja. */
function MarcarLoja({ empresa, aoMarcar }: { empresa: string; aoMarcar: () => void }) {
  const [erro, setErro] = useState("");
  const [loja, setLoja] = useState<{ endereco: string | null; cidade: string; uf: string } | null>(null);
  const { rua, numero, resto } = separarEndereco(loja?.endereco ?? "");
  return (
    <div className="viagem sugestao">
      <div>
        <h3>Onde fica a loja?</h3>
        <small>Com isso o app sugere a ordem das entregas e quais levar juntas. É só uma vez.</small>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <BotaoAcao classe="secundario" acao={async () => {
        setErro("");
        const { data } = await supabase.from("perfis").select("endereco, cidade, uf").eq("id", empresa).single();
        if (data) setLoja(data);
        else setErro("Sem internet para abrir o mapa. Tente de novo.");
      }}><MapPinned aria-hidden /> Marcar no mapa</BotaoAcao>
      <BotaoAcao classe="texto" acao={async () => {
        setErro("");
        try {
          const aqui = await posicaoDoAparelho(true);
          if (!temPrecisao(aqui)) return setErro("Este aparelho só deu um local aproximado. Tente pelo celular, com a localização precisa ligada.");
          await chamar("marcar_loja", { p_empresa_id: empresa, p_ponto: aqui.ponto });
          aoMarcar();
        } catch (e) {
          setErro(e instanceof Error ? e.message : "Não conseguimos achar sua localização. Confira se ela está liberada para este site.");
        }
      }}>Estou na loja agora</BotaoAcao>
      {loja && (
        <MapaDoPino titulo="Onde fica a loja?" explica="Serve para sugerir a ordem das entregas." confirmar="Confirmar local da loja"
          lugar={{ rua, numero, bairro: resto, cidade: chaveCidade(loja.cidade, loja.uf) }} aoFechar={() => setLoja(null)}
          aoMarcar={async (p_ponto) => {
            setLoja(null);
            try {
              await chamar("marcar_loja", { p_empresa_id: empresa, p_ponto });
              aoMarcar();
            } catch (e) {
              setErro((e as Error).message);
            }
          }} />
      )}
    </div>
  );
}

function NaRua({ lista: soltos, darBaixa }: { lista: Pedido[]; darBaixa: (ids: string[]) => void }) {
  const lista = [...soltos].sort((a, b) => (a.parada ?? 0) - (b.parada ?? 0));
  const [primeiro] = lista as [Pedido];
  const faltam = lista.filter((p) => !p.chegou_em);
  const quem = primeiro.levado_por;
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
      <ul>
        {lista.map((p, i) => (
          <li key={p.id} id={`pedido-${p.id}`} data-cartao={p.id}>
            <div className={primeiro.saida ? "com-ordem" : undefined}>
              <Parada pedido={p}>{primeiro.saida && <i className={p.chegou_em ? "numero feito" : "numero"}>{p.chegou_em ? <Check aria-hidden /> : i + 1}</i>}</Parada>
            </div>
            {p.chegou_em && <small className="chamando">Entregue às {quando(p.chegou_em)}</small>}
            {!p.chegou_em && p.status === "coletado" && porVolta(p.chega_em) && <small className="sair">{porVolta(p.chega_em)}</small>}
          </li>
        ))}
      </ul>
      {primeiro.saida && !doApp && faltam.length > 0 && (
        <div className="acoes">
          {!PAINEL_DEMO && (
            <a className="botao secundario" target="_blank" rel="noreferrer" href={linkParaMandar(
              `${quem ? `${quem}, sua` : "Sua"} rota com ${lista.length === 1 ? "1 entrega" : `${lista.length} entregas`} de ${primeiro.loja_nome}. Abra, siga a ordem e marque cada entrega:\n${enderecoDo("entregador")}/rota/${primeiro.saida}`)}>
              <MessageCircle aria-hidden /> Mandar a rota {quem ? `para ${quem}` : "no WhatsApp"}
            </a>
          )}
          {linksDaRota(faltam.map(lugarDoCliente)).map((mapa, i, todos) => (
            <a key={mapa} className="botao texto" target="_blank" rel="noreferrer" href={mapa}><MapPinned aria-hidden /> Abrir no Maps{todos.length > 1 ? `, parte ${i + 1}` : ""}</a>
          ))}
        </div>
      )}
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

/** Se sair agora. Passou do combinado: a loja decide se muda a ordem ou se manda alguém separado. */
function Previsao({ chega, pedido: p }: { chega: number; pedido: Pedido }) {
  const tarde = p.previsto_para && Date.parse(p.previsto_para) < chega;
  return <small className={tarde ? "sair passou" : "sair"}>Chega por volta de {naHora(chega)}{tarde && `, combinado até ${quando(p.previsto_para!)}`}</small>;
}

function QuemLeva(props: Parameters<typeof Saidas>[0] & { escolhidos: Pedido[]; sugerida: ReturnType<typeof ordenar>; loja: Ponto | null; aoFechar: () => void; aoChamar: () => void }) {
  const { escolhidos, nomes, sugerida } = props;
  /** A ordem que a pessoa montou na mão. */
  const [minha, setMinha] = useState<string[]>();
  // Quem mudou em outro aparelho, com a janela aberta, sai da ordem.
  const ids = [...(minha ?? []), ...sugerida.ordem.map((p) => p.id)].filter((id, i, todos) => todos.indexOf(id) === i && escolhidos.some((p) => p.id === id));
  const paradas = ids.map((id) => escolhidos.find((p) => p.id === id)!);
  const chega = previsoes(props.loja, ids.map((id) => sugerida.ordem.find((p) => p.id === id)!)).map((minutos) => Math.ceil((Date.now() + minutos * 60_000) / 300_000) * 300_000);
  const semLocal = paradas.filter((p) => sugerida.semLocal.includes(p.id));
  const mover = (i: number, para: number) => setMinha(ids.toSpliced(i, 1).toSpliced(para, 0, ids[i]!));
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
        {paradas.length === 1 ? (
          <div>
            <p>nº {paradas[0]!.numero}, {paradas[0]!.cliente?.nome}, {paradas[0]!.destino_bairro}</p>
            {chega[0] && <Previsao chega={chega[0]} pedido={paradas[0]!} />}
          </div>
        ) : (
          <div className="ordem">
            <b>{minha ? "Sua ordem" : semLocal.length === paradas.length ? "Ordem das entregas" : "Ordem sugerida"}</b>
            <ol>
              {paradas.map((p, i) => (
                <li key={p.id}>
                  <i className="numero">{i + 1}</i>
                  <span><b>{p.cliente?.nome}</b><small>{rua(p) ? `${rua(p)}, ` : ""}{p.destino_bairro}</small>
                    {chega[i] && <Previsao chega={chega[i]} pedido={p} />}</span>
                  <button type="button" className="icone" disabled={!i} aria-label={`${p.cliente?.nome}: entregar antes`} onClick={() => mover(i, i - 1)}><ArrowUp /></button>
                  <button type="button" className="icone" disabled={i === paradas.length - 1} aria-label={`${p.cliente?.nome}: entregar depois`} onClick={() => mover(i, i + 1)}><ArrowDown /></button>
                </li>
              ))}
            </ol>
            <small>{semLocal.length === paradas.length ? "Ainda não sabemos onde ficam estes endereços. Confira a ordem."
              : semLocal.length ? `Ainda não sabemos onde fica ${semLocal.map((p) => p.cliente?.nome).join(", ")}. Confira a ordem.`
              : "Pela distância e por quem espera há mais tempo. Mude se souber um caminho melhor."}</small>
          </div>
        )}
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

/** Quem entrega pelo app e pegou mais de um pedido. */
export function MinhaRota({ pedidos, aoSeguir }: { pedidos: Pedido[]; aoSeguir: () => unknown }) {
  const { pontos } = usePontos(pedidos.map((p) => p.id));
  /** Depois de combinada, a ordem não muda no meio do caminho. Só quando entra outra entrega. */
  const combinada = pedidos.every((p) => p.parada);
  const paradas = combinada ? pedidos.toSorted((a, b) => a.parada! - b.parada!)
    : ordenar(pontos?.loja ?? null, pedidos.map((p) => lugarNaRota(p, pontos))).ordem.map(({ id }) => pedidos.find((p) => p.id === id)!);
  const ordem = !combinada && pontos ? paradas.map((p) => p.id).join() : "";
  useEffect(() => {
    // Quem está esperando vê a hora certa da parada dele. Sem internet, fica a hora que a loja prometeu.
    if (ordem) chamar("seguir_ordem", { p_ids: ordem.split(",") }).then(aoSeguir, () => {});
  }, [ordem]);
  return (
    <section className="cartao ordem">
      <b>Suas {pedidos.length} entregas, nesta ordem</b>
      <ol>{paradas.map((p, i) => <li key={p.id}><i className="numero">{i + 1}</i><span><b>{p.cliente?.nome ?? p.destino_bairro}</b><small>{p.cliente?.endereco ?? p.destino_bairro}</small>{porVolta(p.chega_em) && <small className="sair">{porVolta(p.chega_em)}</small>}</span></li>)}</ol>
      <div className="acoes">
        {linksDaRota(paradas.map(lugarDoCliente)).map((mapa, i, todos) => (
          <a key={mapa} className="botao secundario" target="_blank" rel="noreferrer" href={mapa}><MapPinned aria-hidden /> Abrir a rota no Maps{todos.length > 1 ? `, parte ${i + 1}` : ""}</a>
        ))}
      </div>
    </section>
  );
}

/** Entregas da mesma loja que ficam no mesmo caminho. com: uma que a pessoa já aceitou e ainda não pegou. */
export interface Juntas {
  ids: string[];
  com: string | null;
  minutos: number;
}

export function useJuntas(abertas: Pedido[], minhas: Pedido[]) {
  const [juntas, setJuntas] = useState<Juntas[]>([]);
  const aBuscar = minhas.filter((p) => p.status === "aceito" || p.status === "na_loja");
  const podem = abertas.some((p) => [...abertas, ...aBuscar].some((o) => o !== p && o.empresa_id === p.empresa_id));
  const chave = podem ? [...abertas, ...aBuscar].map((p) => p.id + p.status).sort().join() : "";
  useEffect(() => {
    let vale = true;
    // Sem resposta, as entregas continuam aparecendo uma por uma.
    if (chave) chamar<Juntas[]>("entregas_juntas", {}).then((j) => vale && setJuntas(j), () => {});
    return () => void (vale = false);
  }, [chave]);
  // Alguém pegou uma delas: o par deixa de valer na hora.
  return chave ? juntas.filter((j) => j.ids.every((id) => abertas.some((p) => p.id === id)) && (!j.com || aBuscar.some((p) => p.id === j.com))) : [];
}

/** Para quem entrega pelo app: as duas em uma viagem, com o valor das duas. */
export function LevarJuntas({ pedidos, minutos, children }: { pedidos: Pedido[]; minutos: number; children: ReactNode }) {
  return (
    <article className="cartao juntas">
      <header>
        <strong className="estado buscando">Duas no mesmo caminho</strong>
        <div className="taxa"><b>{reais(pedidos.reduce((soma, p) => soma + p.taxa_centavos, 0))}</b><small>pelas duas</small></div>
      </header>
      <div>
        <b>{pedidos[0]!.loja_nome}</b>
        <p>{pedidos.map((p) => p.destino_bairro).filter((b, i, todos) => todos.indexOf(b) === i).join(" e ")}. Uns {minutos} minutos, contando a volta até a loja.</p>
      </div>
      <div className="acoes">{children}</div>
    </article>
  );
}
