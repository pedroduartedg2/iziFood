import { ArrowLeft, ShoppingBag } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { Carregando, Janela, LinksLegais, Marca, Vazio } from "../../componentes/Base";
import { Foto } from "../../componentes/Foto";
import { Quantidade } from "../../componentes/Quantidade";
import { gravarSacola, type ItemSacola, lerSacola } from "../../lib/aparelho";
import { reais } from "../../lib/formato";
import { precoDoItem } from "../../lib/preco";
import { chamar } from "../../lib/supabase";
import type { Cardapio } from "../../lib/tipos";
import { Sacola } from "./Sacola";

type ProdutoDaLoja = Cardapio["produtos"][number];

export const mesmoItem = (a: ItemSacola, b: ItemSacola) =>
  a.produto_id === b.produto_id && a.observacao === b.observacao && a.tamanho === b.tamanho &&
  a.adicionais.join() === b.adicionais.join();

const textoFechada = (loja: Cardapio) => (loja.abre ? `Fechada agora. Abre ${loja.abre}.` : "A loja está fechada agora.");

function textoEntrega(loja: Cardapio) {
  const taxas = loja.bairros.length ? loja.bairros.map((b) => b.preco_centavos) : [loja.taxa_centavos];
  const menor = Math.min(...taxas);
  if (menor !== Math.max(...taxas)) return `Entrega a partir de ${reais(menor)}`;
  return menor ? `Entrega ${reais(menor)}` : "Entrega grátis";
}

export function PaginaLoja() {
  const { slug = "" } = useParams();
  return <Conteudo key={slug} slug={slug} />;
}

function Conteudo({ slug }: { slug: string }) {
  // Quem chega pelo link da loja vê só a loja. O caminho para as outras é de quem veio da lista.
  const [veioDaLista] = useState(useLocation().key !== "default");
  const [loja, setLoja] = useState<Cardapio | null | undefined>();
  const [erro, setErro] = useState("");
  const [itens, setItens] = useState<ItemSacola[]>(() => lerSacola(slug));
  const [escolhido, setEscolhido] = useState<ProdutoDaLoja | null>(null);
  const [sacolaAberta, setSacolaAberta] = useState(false);

  const mudarItens = useCallback((novos: ItemSacola[]) => {
    setItens(novos);
    gravarSacola(slug, novos);
  }, [slug]);

  const carregar = useCallback(async () => {
    setErro("");
    try {
      const nova = await chamar<Cardapio | null>("ver_loja", { p_slug: slug });
      setLoja(nova);
      if (nova) {
        // Tira da sacola o que saiu do cardápio desde a última visita.
        const produtos = new Map(nova.produtos.map((p) => [p.id, p]));
        mudarItens(lerSacola(slug).filter((i) => precoDoItem(produtos.get(i.produto_id), i) !== null));
      }
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [slug, mudarItens]);
  useEffect(() => void carregar(), [carregar]);
  useEffect(() => {
    if (!loja) return;
    document.title = `${loja.nome} | iziFood`;
    return () => void (document.title = "iziFood");
  }, [loja]);

  if (loja === undefined) {
    return erro
      ? <Vazio titulo={erro}><button className="botao secundario" onClick={carregar}>Tentar de novo</button></Vazio>
      : <Carregando />;
  }
  if (loja === null) {
    return <Vazio titulo="Loja não encontrada"><Link className="botao secundario" to="/">Ver todas as lojas</Link></Vazio>;
  }

  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  const subtotal = itens.reduce((soma, i) => soma + (precoDoItem(produtos.get(i.produto_id), i) ?? 0) * i.quantidade, 0);
  const quantidade = itens.reduce((soma, i) => soma + i.quantidade, 0);
  const secoes = [...new Set(loja.produtos.map((p) => p.categoria))];

  function adicionar(novo: ItemSacola) {
    const igual = itens.find((i) => mesmoItem(i, novo));
    mudarItens(
      igual
        ? itens.map((i) => (i === igual ? { ...i, quantidade: Math.min(50, i.quantidade + novo.quantidade) } : i))
        : [...itens, novo],
    );
    setEscolhido(null);
  }

  return (
    <div className="painel">
      <header className="capa">
        <div>
          {veioDaLista && <Link to="/" className="icone" aria-label="Todas as lojas"><ArrowLeft /></Link>}
          <div className="nome-loja">
            {loja.logo && <Foto caminho={loja.logo} />}
            <h1>{loja.nome}</h1>
          </div>
          {loja.descricao && <p>{loja.descricao}</p>}
          <p>{textoEntrega(loja)}{loja.retirada && " ou retirada na loja"}{loja.minimo_centavos > 0 && `, pedido mínimo ${reais(loja.minimo_centavos)}`}</p>
        </div>
      </header>
      {secoes.length > 1 && (
        <nav className="secoes" aria-label="Seções do cardápio">
          {secoes.map((c, i) => <a key={c} href={`#secao-${i}`}>{c}</a>)}
        </nav>
      )}
      <main className="estreito">
        {!loja.aberta && <p className="faixa">{textoFechada(loja)}</p>}
        {!loja.produtos.length && <Vazio titulo="Cardápio em preparo">Volte daqui a pouco.</Vazio>}
        {secoes.map((c, i) => (
          <section key={c} id={`secao-${i}`} className="grupo">
            <h2>{c}</h2>
            <ul className="linhas">
              {loja.produtos.filter((p) => p.categoria === c).map((p) => {
                const naSacola = itens.filter((x) => x.produto_id === p.id).reduce((n, x) => n + x.quantidade, 0);
                return (
                  <li key={p.id}>
                    <button className="linha produto" onClick={() => setEscolhido(p)}>
                      <div>
                        <b>{p.nome}</b>
                        {p.descricao && <span>{p.descricao}</span>}
                        <strong>
                          {p.tamanhos.length > 1 && <small>a partir de </small>}{reais(p.preco_centavos)}
                          {naSacola > 0 && <em>{naSacola} na sacola</em>}
                        </strong>
                      </div>
                      {p.foto && <Foto caminho={p.foto} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <p className="assinatura">Pedidos pelo <Marca tamanho="mini" /></p>
        <LinksLegais />
      </main>

      {quantidade > 0 && (
        <div className="barra-sacola">
          <button className="botao principal" onClick={() => setSacolaAberta(true)}>
            <ShoppingBag /> Ver sacola ({quantidade}) <b>{reais(subtotal)}</b>
          </button>
        </div>
      )}
      {escolhido && (
        <EscolherProduto produto={escolhido} loja={loja} aoFechar={() => setEscolhido(null)} aoAdicionar={adicionar} />
      )}
      {sacolaAberta && (
        <Sacola loja={loja} itens={itens} mudarItens={mudarItens} recarregar={carregar} aoFechar={() => setSacolaAberta(false)} />
      )}
    </div>
  );
}

function EscolherProduto(props: {
  produto: ProdutoDaLoja;
  loja: Cardapio;
  aoFechar: () => void;
  aoAdicionar: (i: ItemSacola) => void;
}) {
  const { produto, loja } = props;
  const [quantidade, setQuantidade] = useState(1);
  const [observacao, setObservacao] = useState("");
  // Com um tamanho só não há o que escolher.
  const [tamanho, setTamanho] = useState(produto.tamanhos.length === 1 ? produto.tamanhos[0]!.nome : null);
  const [marcados, setMarcados] = useState<string[]>([]);
  // Na ordem do cardápio, para "Bacon, Borda" e "Borda, Bacon" serem o mesmo item.
  const adicionais = produto.adicionais.map((a) => a.nome).filter((n) => marcados.includes(n));
  const preco = precoDoItem(produto, { tamanho, adicionais });

  return (
    <Janela titulo={produto.nome} aoFechar={props.aoFechar}>
      <div className="escolher">
        {produto.foto && <Foto caminho={produto.foto} />}
        {produto.descricao && <p>{produto.descricao}</p>}
        {produto.tamanhos.length > 1 && (
          <fieldset className="opcoes">
            <legend>Escolha o tamanho</legend>
            {produto.tamanhos.map((t) => (
              <label key={t.nome}>
                <input type="radio" name="tamanho" checked={tamanho === t.nome} onChange={() => setTamanho(t.nome)} />
                <span>{t.nome}</span><b>{reais(t.preco_centavos)}</b>
              </label>
            ))}
          </fieldset>
        )}
        {produto.adicionais.length > 0 && (
          <fieldset className="opcoes">
            <legend>Quer adicionar algo?</legend>
            {produto.adicionais.map((a) => (
              <label key={a.nome}>
                <input type="checkbox" checked={marcados.includes(a.nome)}
                  onChange={(e) => setMarcados(e.target.checked ? [...marcados, a.nome] : marcados.filter((n) => n !== a.nome))} />
                <span>{a.nome}</span><b>{a.preco_centavos ? `+ ${reais(a.preco_centavos)}` : "Grátis"}</b>
              </label>
            ))}
          </fieldset>
        )}
        <label className="campo">
          <span>Alguma observação?</span>
          <input value={observacao} maxLength={140} placeholder="Ex.: sem cebola" onChange={(e) => setObservacao(e.target.value)} />
        </label>
        {!loja.aberta && <p className="faixa">{textoFechada(loja)}</p>}
      </div>
      <div className="adicionar">
        <Quantidade valor={quantidade} minimo={1} nome={produto.nome} aoMudar={setQuantidade} />
        <button className="botao principal" disabled={!loja.aberta || preco === null}
          onClick={() => props.aoAdicionar({ produto_id: produto.id, quantidade, observacao: observacao.trim(), tamanho, adicionais })}>
          {!loja.aberta ? "Loja fechada" : preco === null ? "Escolha o tamanho" : <>Adicionar <b>{reais(preco * quantidade)}</b></>}
        </button>
      </div>
    </Janela>
  );
}
