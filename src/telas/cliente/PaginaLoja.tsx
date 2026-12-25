import { ArrowLeft, Gift, ShoppingBag } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Carregando, Rodape, TelaMarca, Vazio } from "../../componentes/Base";
import { EscolherProduto } from "../../componentes/EscolherProduto";
import { Media } from "../../componentes/Estrelas";
import { Foto } from "../../componentes/Foto";
import { ConviteInstalar } from "../../componentes/Instalar";
import { gravarPremio, gravarSacola, type ItemSacola, lembrarSacola, lerSacola } from "../../lib/aparelho";
import { useSessao } from "../../lib/conta";
import { useTema } from "../../lib/cores";
import { reais } from "../../lib/formato";
import { comPartes, daParaMontar, ondeEntrega, precoDoItem, somarItem, taxasDe } from "../../lib/preco";
import { chamar } from "../../lib/supabase";
import { type Acompanhamento, type Cardapio, finalizado, type MeuPedido } from "../../lib/tipos";
import { useLargo } from "../../lib/useLargo";
import { usePedidos } from "../../lib/usePedidos";
import { BarraSacola } from "./BarraSacola";
import { CartaoFeito, EmAndamento, paraRepetir } from "./PedidosFeitos";
import { ItensDaSacola, Sacola } from "./Sacola";
import { idDaSecao, Secoes } from "./Secoes";

type ProdutoDaLoja = Cardapio["produtos"][number];

/** Fechada, mas com hora marcada, ainda dá para pedir. */
export const podePedir = (loja: Cardapio) => loja.aberta || loja.agenda;

export const textoFechada = (loja: Cardapio) =>
  `${loja.abre ? `Fechada agora. Abre ${loja.abre}.` : "A loja está fechada agora."}${loja.agenda ? " Você já pode pedir com hora marcada." : ""}`;

function textoCartao({ selo, pedidos, porcento, premio }: NonNullable<Acompanhamento["fidelidade"]>) {
  if (premio) return `Você ganhou ${premio.porcento}% de desconto. Ele entra sozinho na sacola.`;
  if (!pedidos || selo >= pedidos) return "";
  const falta = pedidos - selo;
  return `Cartão fidelidade: ${selo} de ${pedidos}. ${falta === 1 ? "Falta 1 pedido" : `Faltam ${falta} pedidos`} para ganhar ${porcento}% de desconto.`;
}

function textoEntrega(loja: Cardapio) {
  const taxas = ondeEntrega(loja).flatMap(taxasDe);
  const menor = Math.min(...taxas);
  if (menor !== Math.max(...taxas)) return menor ? `Entrega a partir de ${reais(menor)}` : "Entrega grátis em alguns lugares";
  return menor ? `Entrega ${reais(menor)}` : "Entrega grátis";
}

/** "Entrega em Tombos, Carangola e Faria Lemos". Com muitas, só diz quantas. */
function textoCidades(loja: Cardapio) {
  const nomes = ondeEntrega(loja).map((c) => c.cidade);
  return nomes.length > 4
    ? `Entrega em ${nomes[0]} e mais ${nomes.length - 1} cidades`
    : `Entrega em ${new Intl.ListFormat("pt-BR").format(nomes)}`;
}

const SAIU = "Alguns itens saíram do cardápio ou mudaram. Confira sua sacola.";
const aindaTem = (loja: Cardapio, itens: ItemSacola[]) => {
  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  return itens.filter((i) => precoDoItem(produtos.get(i.produto_id), i) !== null);
};

export function PaginaLoja() {
  const { slug = "" } = useParams();
  return <Conteudo key={slug} slug={slug} />;
}

function Conteudo({ slug }: { slug: string }) {
  // Quem chega pelo link da loja vê só a loja. O caminho para as outras é de quem veio da lista.
  const lugar = useLocation();
  const navegar = useNavigate();
  const [veioDaLista] = useState(lugar.key !== "default");
  /** Veio da busca de um item, ou de "Pedir de novo". */
  const [chegada] = useState({
    produto: new URLSearchParams(lugar.search).get("produto"),
    sacola: Boolean((lugar.state as { sacola?: boolean } | null)?.sacola),
  });
  const [aviso, setAviso] = useState("");
  const [loja, setLoja] = useState<Cardapio | null | undefined>();
  const [erro, setErro] = useState("");
  const [itens, setItens] = useState<ItemSacola[]>(() => lerSacola(slug));
  const [escolhido, setEscolhido] = useState<ProdutoDaLoja | null>(null);
  const [sacolaAberta, setSacolaAberta] = useState(false);
  const largo = useLargo();

  const mudarItens = useCallback((novos: ItemSacola[]) => {
    setItens(novos);
    gravarSacola(slug, novos);
  }, [slug]);

  const carregar = useCallback(async () => {
    setErro("");
    try {
      const nova = await chamar<Cardapio | null>("ver_loja", { p_slug: slug });
      if (nova) nova.produtos = comPartes(nova.produtos).filter(daParaMontar);
      setLoja(nova);
      if (nova) {
        // Tira da sacola o que saiu do cardápio desde a última visita.
        const antes = lerSacola(slug);
        const agora = aindaTem(nova, antes);
        mudarItens(agora);
        if (agora.length < antes.length) setAviso(SAIU);
      }
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [slug, mudarItens]);
  useEffect(() => void carregar(), [carregar]);

  // Abre direto no item achado ou na sacola refeita, só na chegada.
  const abriu = useRef(false);
  useEffect(() => {
    if (!loja || abriu.current) return;
    abriu.current = true;
    if (!chegada.produto && !chegada.sacola) return;
    setEscolhido(loja.produtos.find((p) => p.id === chegada.produto) ?? null);
    if (chegada.sacola && !largo && lerSacola(slug).length) setSacolaAberta(true);
    void navegar(lugar.pathname, { replace: true });
  }, [loja, chegada, largo, slug, navegar, lugar.pathname]);

  const { usuario } = useSessao();
  const { pedidos } = usePedidos(usuario);
  const daqui = pedidos?.filter((p) => p.loja_slug === slug) ?? [];
  const andando = daqui.filter((p) => !finalizado(p.status));
  const feitos = paraRepetir(daqui);
  // O cartão fidelidade vem do pedido mais recente que já contou.
  const cartao = daqui.find((p) => p.fidelidade)?.fidelidade ?? null;
  const premio = cartao?.premio?.codigo;
  useEffect(() => {
    if (premio) gravarPremio(slug, premio);
  }, [slug, premio]);
  useEffect(() => {
    if (!loja) return;
    document.title = `${loja.nome} | iziFood`;
    return () => void (document.title = "iziFood");
  }, [loja]);

  useTema(loja?.cor);

  const produtos = new Map(loja?.produtos.map((p) => [p.id, p]));
  const subtotal = itens.reduce((soma, i) => soma + (precoDoItem(produtos.get(i.produto_id), i) ?? 0) * i.quantidade, 0);
  const quantidade = itens.reduce((soma, i) => soma + i.quantidade, 0);
  // Para a sacola continuar à vista nas outras telas.
  const { nome, logo = null } = loja ?? {};
  useEffect(() => {
    if (nome) lembrarSacola({ slug, nome, logo, quantidade, subtotal });
  }, [slug, nome, logo, quantidade, subtotal]);

  if (loja === undefined) {
    return erro
      ? <TelaMarca><Vazio titulo={erro}><button className="botao secundario" onClick={carregar}>Tentar de novo</button></Vazio></TelaMarca>
      : <Carregando />;
  }
  if (loja === null) {
    return (
      <TelaMarca>
        <h1>Loja não encontrada</h1>
        <p>O link pode ter mudado. Confira com a loja ou procure por ela na lista.</p>
        <Link className="botao principal" to="/">Ver todas as lojas</Link>
      </TelaMarca>
    );
  }

  const doCartao = cartao ? textoCartao(cartao) : "";
  const secoes = [...new Set(loja.produtos.map((p) => p.categoria))];

  function adicionar(novo: ItemSacola) {
    mudarItens(somarItem(itens, novo));
    setEscolhido(null);
  }

  function repetir({ sacola }: MeuPedido) {
    const ainda = aindaTem(loja!, sacola ?? []);
    setAviso(ainda.length < (sacola?.length ?? 0) || !sacola ? SAIU : "");
    if (!ainda.length) return;
    mudarItens(ainda.reduce(somarItem, itens));
    if (!largo) setSacolaAberta(true);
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
          {loja.avaliacao && <p><Media nota={loja.avaliacao.media} total={loja.avaliacao.total} /></p>}
          <p>{textoEntrega(loja)}{loja.retirada && " ou retirada na loja"}{loja.minimo_centavos > 0 && `, pedido mínimo ${reais(loja.minimo_centavos)}`}</p>
          {loja.cidades.length > 0 && <p>{textoCidades(loja)}</p>}
        </div>
      </header>
      {secoes.length > 1 && <Secoes nomes={secoes} />}
      <main className="cardapio">
        <div className="grupo">
          {!loja.aberta && <p className="faixa">{textoFechada(loja)}</p>}
          {aviso && <p className="faixa" role="status">{aviso}</p>}
          {andando.length > 0 && <EmAndamento pedidos={andando} />}
          {feitos.length > 0 && (
            <section className="grupo">
              <h2>Seus últimos pedidos aqui</h2>
              <div className="faixa-rola">{feitos.map((p) => <CartaoFeito key={p.token} semLoja pedido={p} aoRepetir={repetir} />)}</div>
            </section>
          )}
          {doCartao ? <p className="faixa"><Gift aria-hidden /> <span>{doCartao}</span></p> : loja.fidelidade && (
            <p className="faixa"><Gift aria-hidden /> <span>A cada {loja.fidelidade.pedidos} pedidos, você ganha {loja.fidelidade.porcento}% de desconto no próximo.</span></p>
          )}
          {!loja.produtos.length && <Vazio titulo="Cardápio em preparo">Volte daqui a pouco.</Vazio>}
          {secoes.map((c, i) => (
            <section key={c} id={idDaSecao(i)} className="grupo" tabIndex={-1}>
              <h2>{c}</h2>
              <ul className="linhas grade">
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
        </div>
        {largo && (
          <aside className="cartao" aria-label="Sua sacola">
            <h2>Sua sacola</h2>
            {quantidade > 0
              ? <ItensDaSacola loja={loja} itens={itens} mudarItens={mudarItens} aoContinuar={() => setSacolaAberta(true)} />
              : <div className="vazio"><ShoppingBag aria-hidden /><p>Escolha um produto para começar.</p></div>}
          </aside>
        )}
      </main>
      <Rodape assinado />

      {!largo && quantidade > 0 && (
        <div className="barra-sacola">
          <button className="botao principal" onClick={() => setSacolaAberta(true)}>
            <ShoppingBag /> Ver sacola ({quantidade}) <b>{reais(subtotal)}</b>
          </button>
        </div>
      )}
      {veioDaLista && !quantidade && <BarraSacola menos={slug} />}
      {veioDaLista && !quantidade && <ConviteInstalar para="cliente" />}
      {escolhido && (
        <EscolherProduto produto={escolhido} aviso={loja.aberta ? undefined : textoFechada(loja)} bloqueado={!podePedir(loja)}
          aoFechar={() => setEscolhido(null)} aoAdicionar={adicionar} />
      )}
      {sacolaAberta && (
        <Sacola loja={loja} itens={itens} mudarItens={mudarItens} recarregar={carregar} direto={largo} aoFechar={() => setSacolaAberta(false)} />
      )}
    </div>
  );
}
