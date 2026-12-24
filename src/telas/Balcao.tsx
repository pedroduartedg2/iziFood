import { Check, Search, ShoppingBag } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { EntradaDinheiro, Escolha } from "../componentes/Campos";
import { EscolherProduto } from "../componentes/EscolherProduto";
import { ListaDeItens } from "../componentes/ListaDeItens";
import { gravarSacola, type ItemSacola, lerSacola } from "../lib/aparelho";
import { paraCentavos, reais } from "../lib/formato";
import { useCobranca } from "../lib/mercadoPago";
import { codigoPix } from "../lib/pix";
import { precoDoItem, somarItem } from "../lib/preco";
import { chamar } from "../lib/supabase";
import type { Loja, Pagamento, Pedido, Perfil, Produto } from "../lib/tipos";
import type { Catalogo } from "../lib/useCatalogo";
import { useLargo } from "../lib/useLargo";
import { QrCode } from "./cliente/PagarPix";

type Forma = Exclude<Pagamento, "pago" | "credito">;
type Recado = { titulo: string; corpo?: string };
// Sem pagamento marcado de saída: no fim do dia, o caixa depende desta escolha.
const EM_BRANCO = { nome: "", forma: "" as Forma | "depois" | "", recebido: "" };
const FORMAS = [["dinheiro", "Dinheiro"], ["cartao", "Cartão"], ["pix", "Pix"]] as const;
const TUDO = "Tudo";
const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Um Pix que está sendo pago no balcão. */
export interface Cobranca {
  id: string;
  numero: number;
  centavos: number;
  /** O pedido já foi, ou vai agora, para a mão da pessoa: ao cair o Pix, está entregue. */
  entregar: boolean;
}

interface Props {
  perfil: Perfil;
  loja: Loja;
  catalogo: Catalogo;
  mostrar: (r: Recado) => void;
  aoVender: () => Promise<void>;
  /** A loja ligou o Mercado Pago, e é ele quem confirma o Pix. */
  pixAutomatico: boolean;
  aoCobrar: (cobranca: Cobranca) => void;
}

/** Para quem atende na loja: toca nos produtos e o pedido vai direto para a cozinha. */
export function Balcao(props: Props) {
  const { catalogo, perfil } = props;
  const guardado = `balcao:${perfil.id}`;
  const [itens, setItens] = useState(() => lerSacola(guardado));
  const [escolhido, setEscolhido] = useState<Produto | null>(null);
  const [dados, setDados] = useState(EM_BRANCO);
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [secao, setSecao] = useState(TUDO);
  const largo = useLargo();

  // Outra pessoa pode ter mudado preço ou marcado produto em falta.
  const { recarregar } = catalogo;
  useEffect(() => void recarregar(), [recarregar]);

  const produtos = catalogo.produtos.filter((p) => p.disponivel);
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const validos = itens.filter((i) => precoDoItem(porId.get(i.produto_id), i) !== null);
  const total = validos.reduce((soma, i) => soma + precoDoItem(porId.get(i.produto_id), i)! * i.quantidade, 0);
  const quantidade = validos.reduce((soma, i) => soma + i.quantidade, 0);

  const mudar = (novos: ItemSacola[]) => {
    setItens(novos);
    gravarSacola(guardado, novos);
    if (novos.length) return;
    setAberto(false);
    setDados(EM_BRANCO);
  };

  function tocar(p: Produto) {
    if (p.tamanhos.length > 1 || p.adicionais.length) return setEscolhido(p);
    mudar(somarItem(validos, {
      produto_id: p.id, quantidade: 1, observacao: "", tamanho: p.tamanhos[0]?.nome ?? null, adicionais: [],
    }));
  }

  const secoes = [...new Set(produtos.map((p) => p.categoria))];
  const procurado = semAcento(busca.trim());
  const visiveis = produtos.filter((p) =>
    procurado ? semAcento(p.nome).includes(procurado) : secao === TUDO || !secoes.includes(secao) || p.categoria === secao);

  const fechar = (
    <Fechar {...props} itens={validos} total={total} produtos={produtos} mudarItens={mudar}
      dados={dados} mudarDados={(parte) => setDados((d) => ({ ...d, ...parte }))} />
  );

  return (
    <div className="cardapio balcao">
      <div className="grupo">
        <h1>Balcão</h1>
        {produtos.length > 12 && (
          <label className="procurar">
            <Search aria-hidden />
            <input type="search" aria-label="Procurar produto" placeholder="Procurar produto" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </label>
        )}
        {secoes.length > 1 && !procurado && (
          <div className="filtros" role="group" aria-label="Seções">
            {[TUDO, ...secoes].map((s) => (
              <button key={s} aria-pressed={s === secao || (s === TUDO && !secoes.includes(secao))} onClick={() => setSecao(s)}>{s}</button>
            ))}
          </div>
        )}
        <ul className="teclas">
          {visiveis.map((p) => {
            const n = validos.filter((i) => i.produto_id === p.id).reduce((soma, i) => soma + i.quantidade, 0);
            return (
              <li key={p.id}>
                <button onClick={() => tocar(p)} className={n ? "marcada" : ""}>
                  <b>{p.nome}</b>
                  <span>{p.tamanhos.length > 1 && <small>a partir de </small>}{reais(p.preco_centavos)}</span>
                  {n > 0 && <em>{n}<span className="so-leitor"> no pedido</span></em>}
                </button>
              </li>
            );
          })}
        </ul>
        {!visiveis.length && <p>{procurado ? "Nenhum produto com esse nome." : "Todos os produtos estão em falta."}</p>}
      </div>
      {largo ? (
        <aside className="cartao" aria-label="Pedido">
          <h2>Pedido</h2>
          {quantidade ? fechar : <div className="vazio"><ShoppingBag aria-hidden /><p>Toque nos produtos para começar.</p></div>}
        </aside>
      ) : quantidade > 0 && (
        <div className="barra-sacola">
          <button className="botao principal" onClick={() => setAberto(true)}>
            <ShoppingBag /> Fechar pedido ({quantidade}) <b>{reais(total)}</b>
          </button>
        </div>
      )}
      {aberto && !largo && <Janela titulo="Pedido" aoFechar={() => setAberto(false)}>{fechar}</Janela>}
      {escolhido && (
        <EscolherProduto produto={escolhido} aoFechar={() => setEscolhido(null)} aoAdicionar={(i) => {
          mudar(somarItem(validos, i));
          setEscolhido(null);
        }} />
      )}
    </div>
  );
}

function Fechar(props: Props & {
  itens: ItemSacola[];
  produtos: Produto[];
  total: number;
  mudarItens: (itens: ItemSacola[]) => void;
  dados: typeof EM_BRANCO;
  mudarDados: (parte: Partial<typeof EM_BRANCO>) => void;
}) {
  const { perfil, loja, itens, total, mudarDados } = props;
  const { nome, forma, recebido } = props.dados;
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const envio = useRef({ pedido: "", id: "" });
  const troco = forma === "dinheiro" ? (paraCentavos(recebido) ?? 0) - total : 0;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const botao = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const entregue = botao?.value === "entregue";
    if (!forma) return setErro("Escolha como a pessoa vai pagar.");
    if (forma === "dinheiro" && recebido.trim() && troco < 0) return setErro(`O valor recebido é menor que ${reais(total)}.`);
    // Com o Mercado Pago, o pedido já segue para a cozinha, e o pagamento entra quando o Pix cair.
    const cobrar = forma === "pix" && props.pixAutomatico && total > 0;
    const pedido = {
      p_empresa_id: perfil.id, p_itens: itens, p_total_centavos: total,
      p_pagamento: forma === "depois" || cobrar ? null : forma, p_nome: nome.trim() || null, p_entregue: entregue && !cobrar,
    };
    // O mesmo pedido leva sempre o mesmo código: reenviar depois de uma queda de internet não cria outro.
    const conteudo = JSON.stringify(pedido);
    if (envio.current.pedido !== conteudo) envio.current = { pedido: conteudo, id: crypto.randomUUID() };
    setErro("");
    setOcupado(true);
    try {
      const numero = await chamar<number>("vender_no_balcao", { p_id: envio.current.id, ...pedido });
      if (cobrar) props.aoCobrar({ id: envio.current.id, numero, centavos: total, entregar: entregue });
      else props.mostrar({
        titulo: `Pedido nº ${numero} ${entregue ? "entregue" : "enviado para a cozinha"}`,
        corpo: troco > 0 ? `Troco: ${reais(troco)}` : forma === "depois" ? `Falta receber ${reais(total)}` : undefined,
      });
      props.mudarItens([]);
      void props.aoVender();
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
      void props.catalogo.recarregar();
    }
  }

  return (
    <form onSubmit={enviar}>
      <ListaDeItens produtos={props.produtos} itens={itens} mudarItens={props.mudarItens} extra={(item, produto, mudar) => (
        <input className="obs" aria-label={`Observação de ${produto}`} placeholder="Observação" maxLength={140} value={item.observacao}
          onChange={(e) => mudar({ observacao: e.target.value })} />
      )} />
      <dl className="contas"><div><dt>Total</dt><dd>{reais(total)}</dd></div></dl>
      <Campo rotulo="Nome ou mesa (opcional)">
        {(id) => <input id={id} value={nome} maxLength={60} autoComplete="off" placeholder="Ex.: 5 ou Maria" onChange={(e) => mudarDados({ nome: e.target.value })} />}
      </Campo>
      <Escolha rotulo="Pagamento" valor={forma} aoMudar={(f) => { mudarDados({ forma: f }); setErro(""); }}
        opcoes={[...FORMAS, ["depois", "Paga depois"]]} />
      {forma === "dinheiro" && (
        <Revelar>
          <Campo rotulo="Quanto a pessoa deu? (opcional)">
            {(id) => <EntradaDinheiro id={id} defaultValue={recebido} aoMudar={(texto) => { mudarDados({ recebido: texto }); setErro(""); }} />}
          </Campo>
        </Revelar>
      )}
      {troco > 0 && <p className="cobranca cobrar" role="status">Troco: {reais(troco)}</p>}
      {forma === "pix" && (props.pixAutomatico ? <small>O QR Code aparece depois de enviar.</small> : loja.chave_pix ? (
        <Revelar>
          <QrDaChave perfil={perfil} chave={loja.chave_pix} centavos={total} />
          <small>A pessoa aponta o celular para pagar {reais(total)}. Confira no app do banco antes de enviar.</small>
        </Revelar>
      ) : <small>Confira no app do banco antes de enviar.</small>)}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="acoes">
        <button className="botao principal" disabled={ocupado}>{ocupado ? "Enviando..." : "Enviar para a cozinha"}</button>
        {forma !== "depois" && <button className="botao secundario" value="entregue" disabled={ocupado}>Já entreguei</button>}
      </div>
    </form>
  );
}

/** O que aparece depois de uma escolha pode nascer fora da vista. */
function Revelar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Com chaves: no Chrome novo, scrollIntoView devolve uma promessa, e o React a trataria como limpeza.
  useEffect(() => {
    ref.current!.scrollIntoView({ block: "center" });
  }, []);
  return <div ref={ref} className="pix">{children}</div>;
}

function QrDaChave({ perfil, chave, centavos }: { perfil: Perfil; chave: string; centavos: number }) {
  return <QrCode texto={codigoPix({ chave, nome: perfil.nome, cidade: perfil.cidade, centavos, referencia: "BALCAO" })} />;
}

/** Mostra o QR Code e espera o Mercado Pago dizer que caiu. */
export function CobrarPix(props: Cobranca & {
  perfil: Perfil;
  loja: Loja | null;
  aoFechar: () => void;
  atualizar: () => Promise<void>;
  aoEntregar: (forma?: Forma) => Promise<unknown>;
}) {
  const { id, numero, centavos, entregar, perfil, loja, atualizar, aoEntregar, aoFechar } = props;
  const { situacao, codigo } = useCobranca({ pedido: id });
  const [erro, setErro] = useState("");
  const caiu = useRef(false);

  useEffect(() => {
    if (situacao !== "paga" || caiu.current) return;
    caiu.current = true;
    void (async () => {
      if (entregar) await aoEntregar().catch((e: Error) => setErro(`${e.message} Marque como entregue na lista de pedidos.`));
      await atualizar();
    })();
  }, [situacao, entregar, aoEntregar, atualizar]);

  if (situacao === "paga") {
    return (
      <Janela espacada titulo={`Pedido nº ${numero}`} aoFechar={aoFechar}>
        <div className="pix"><p className="recebido" role="status"><Check aria-hidden /> Pix recebido: {reais(centavos)}</p></div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes"><button className="botao principal" onClick={aoFechar}>Pronto</button></div>
      </Janela>
    );
  }
  return (
    <Janela espacada titulo={`Pix do pedido nº ${numero}`} aoFechar={aoFechar}>
      <div className="pix">
        <p className="valor">{reais(centavos)}</p>
        {situacao === "carregando" && <p className="esperando" role="status">Gerando o QR Code...</p>}
        {situacao === "fechada" && <p>Este pedido não está mais esperando pagamento.</p>}
        {situacao === "esperando" && codigo && (
          <>
            <QrCode texto={codigo} />
            <p className="esperando" role="status">Esperando o pagamento. A pessoa aponta o celular para pagar.</p>
            <small>Se fechar esta janela, o pedido continua na lista e o Pix ainda pode cair.</small>
          </>
        )}
        {situacao === "manual" && (
          <>
            {loja?.chave_pix && <QrDaChave perfil={perfil} chave={loja.chave_pix} centavos={centavos} />}
            <p>O Mercado Pago não respondeu. Este Pix cai na sua chave de sempre: confira no app do banco.</p>
            {!entregar && <small>O pedido já está na cozinha. Na hora de entregar, marque que recebeu.</small>}
          </>
        )}
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="acoes">
        {situacao === "manual" && entregar && (
          <BotaoAcao acao={async () => {
            try {
              await aoEntregar("pix");
              await atualizar();
              aoFechar();
            } catch (e) {
              setErro((e as Error).message);
            }
          }}>O Pix caiu, já entreguei</BotaoAcao>
        )}
        <button className="botao secundario" onClick={aoFechar}>Fechar</button>
      </div>
    </Janela>
  );
}

/** Quem deixou para pagar quando pegasse o pedido. */
export function Receber(props: { pedido: Pedido; aoFechar: () => void; aoReceber: (forma: Forma) => Promise<void> }) {
  const { pedido: p } = props;
  const [ocupado, setOcupado] = useState(false);
  return (
    <Janela espacada titulo={`Receber ${reais(p.cliente?.valor_centavos ?? 0)}`} aoFechar={props.aoFechar}>
      <p>Pedido nº {p.numero}, {p.cliente?.nome}. Como a pessoa pagou?</p>
      <div className="acoes">
        {FORMAS.map(([forma, nome]) => (
          <button key={forma} className="botao secundario" disabled={ocupado} onClick={() => {
            setOcupado(true);
            void props.aoReceber(forma);
          }}>{nome}</button>
        ))}
      </div>
    </Janela>
  );
}
