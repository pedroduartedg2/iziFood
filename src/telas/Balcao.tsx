import { Search, ShoppingBag } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { EntradaDinheiro, Escolha } from "../componentes/Campos";
import { EscolherProduto } from "../componentes/EscolherProduto";
import { ListaDeItens } from "../componentes/ListaDeItens";
import { gravarSacola, type ItemSacola, lerSacola } from "../lib/aparelho";
import { paraCentavos, reais } from "../lib/formato";
import { codigoPix } from "../lib/pix";
import { precoDoItem, somarItem } from "../lib/preco";
import { chamar } from "../lib/supabase";
import type { Loja, Pagamento, Pedido, Perfil, Produto } from "../lib/tipos";
import type { Catalogo } from "../lib/useCatalogo";
import { useLargo } from "../lib/useLargo";
import { QrCode } from "./cliente/PagarPix";

type Forma = Exclude<Pagamento, "pago">;
type Recado = { titulo: string; corpo?: string };
// Sem pagamento marcado de saída: no fim do dia, o caixa depende desta escolha.
const EM_BRANCO = { nome: "", forma: "" as Forma | "depois" | "", recebido: "" };
const FORMAS = [["dinheiro", "Dinheiro"], ["cartao", "Cartão"], ["pix", "Pix"]] as const;
const TUDO = "Tudo";
const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

interface Props {
  perfil: Perfil;
  loja: Loja;
  catalogo: Catalogo;
  mostrar: (r: Recado) => void;
  aoVender: () => Promise<void>;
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
    const pedido = {
      p_empresa_id: perfil.id, p_itens: itens, p_total_centavos: total,
      p_pagamento: forma === "depois" ? null : forma, p_nome: nome.trim() || null, p_entregue: entregue,
    };
    // O mesmo pedido leva sempre o mesmo código: reenviar depois de uma queda de internet não cria outro.
    const conteudo = JSON.stringify(pedido);
    if (envio.current.pedido !== conteudo) envio.current = { pedido: conteudo, id: crypto.randomUUID() };
    setErro("");
    setOcupado(true);
    try {
      const numero = await chamar<number>("vender_no_balcao", { p_id: envio.current.id, ...pedido });
      props.mostrar({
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
      {forma === "pix" && (loja.chave_pix ? (
        <Revelar>
          <QrCode texto={codigoPix({ chave: loja.chave_pix, nome: perfil.nome, cidade: perfil.cidade, centavos: total, referencia: "BALCAO" })} />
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
