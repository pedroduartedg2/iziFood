import { ArrowLeft, ShoppingBag } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { Carregando, Janela, Vazio } from "../../componentes/Base";
import { Foto } from "../../componentes/Foto";
import { Quantidade } from "../../componentes/Quantidade";
import { gravarSacola, type ItemSacola, lerSacola } from "../../lib/aparelho";
import { reais } from "../../lib/formato";
import { chamar } from "../../lib/supabase";
import type { Cardapio } from "../../lib/tipos";
import { Sacola } from "./Sacola";

type ProdutoDaLoja = Cardapio["produtos"][number];

export function PaginaLoja() {
  const { slug = "" } = useParams();
  return <Conteudo key={slug} slug={slug} />;
}

function Conteudo({ slug }: { slug: string }) {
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
        const existentes = new Set(nova.produtos.map((p) => p.id));
        mudarItens(lerSacola(slug).filter((i) => existentes.has(i.produto_id)));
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

  const precos = new Map(loja.produtos.map((p) => [p.id, p.preco_centavos]));
  const subtotal = itens.reduce((soma, i) => soma + (precos.get(i.produto_id) ?? 0) * i.quantidade, 0);
  const quantidade = itens.reduce((soma, i) => soma + i.quantidade, 0);
  const categorias = [...new Set(loja.produtos.map((p) => p.categoria))];

  function adicionar(novo: ItemSacola) {
    const igual = itens.find((i) => i.produto_id === novo.produto_id && i.observacao === novo.observacao);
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
          <Link to="/" className="icone" aria-label="Todas as lojas"><ArrowLeft /></Link>
          <h1>{loja.nome}</h1>
          <p>{loja.descricao ?? loja.categoria}</p>
          <p>
            {loja.cidade} - {loja.uf}. {loja.taxa_centavos ? `Entrega ${reais(loja.taxa_centavos)}` : "Entrega grátis"}
            {loja.minimo_centavos > 0 && `, mínimo ${reais(loja.minimo_centavos)}`}
          </p>
        </div>
      </header>
      {categorias.length > 1 && (
        <nav className="secoes" aria-label="Seções do cardápio">
          {categorias.map((c, i) => <a key={c} href={`#secao-${i}`}>{c}</a>)}
        </nav>
      )}
      <main className="estreito">
        {!loja.aberta && <p className="faixa">A loja está fechada agora. Você pode ver o cardápio e pedir quando ela abrir.</p>}
        {!loja.produtos.length && <Vazio titulo="Cardápio em preparo">Volte daqui a pouco.</Vazio>}
        {categorias.map((c, i) => (
          <section key={c} id={`secao-${i}`} className="grupo">
            <h2>{c}</h2>
            <ul className="linhas">
              {loja.produtos.filter((p) => p.categoria === c).map((p) => (
                <li key={p.id}>
                  <button className="linha produto" onClick={() => setEscolhido(p)}>
                    <div>
                      <b>{p.nome}</b>
                      {p.descricao && <span>{p.descricao}</span>}
                      <strong>{reais(p.preco_centavos)}</strong>
                    </div>
                    {p.foto && <Foto caminho={p.foto} />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>

      {quantidade > 0 && (
        <div className="barra-sacola">
          <button className="botao principal" onClick={() => setSacolaAberta(true)}>
            <ShoppingBag /> Ver sacola ({quantidade}) <b>{reais(subtotal)}</b>
          </button>
        </div>
      )}
      {escolhido && (
        <EscolherProduto produto={escolhido} aberta={loja.aberta} aoFechar={() => setEscolhido(null)} aoAdicionar={adicionar} />
      )}
      {sacolaAberta && (
        <Sacola loja={loja} itens={itens} mudarItens={mudarItens} recarregar={carregar} aoFechar={() => setSacolaAberta(false)} />
      )}
    </div>
  );
}

function EscolherProduto(props: {
  produto: ProdutoDaLoja;
  aberta: boolean;
  aoFechar: () => void;
  aoAdicionar: (i: ItemSacola) => void;
}) {
  const { produto } = props;
  const [quantidade, setQuantidade] = useState(1);
  const [observacao, setObservacao] = useState("");
  return (
    <Janela titulo={produto.nome} aoFechar={props.aoFechar}>
      <div className="escolher">
        {produto.foto && <Foto caminho={produto.foto} />}
        {produto.descricao && <p>{produto.descricao}</p>}
        <label className="campo">
          <span>Alguma observação?</span>
          <input value={observacao} maxLength={140} placeholder="Ex.: sem cebola" onChange={(e) => setObservacao(e.target.value)} />
        </label>
        <div className="adicionar">
          <Quantidade valor={quantidade} minimo={1} nome={produto.nome} aoMudar={setQuantidade} />
          <button className="botao principal" disabled={!props.aberta}
            onClick={() => props.aoAdicionar({ produto_id: produto.id, quantidade, observacao: observacao.trim() })}>
            {props.aberta ? <>Adicionar <b>{reais(produto.preco_centavos * quantidade)}</b></> : "Loja fechada"}
          </button>
        </div>
      </div>
    </Janela>
  );
}
