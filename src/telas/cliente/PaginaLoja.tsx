import { Gift, Pizza, Search, ShoppingBag, Utensils, X } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Rodape, TelaMarca, Vazio } from "../../componentes/Base";
import { Esqueleto } from "../../componentes/Esqueleto";
import { EscolherProduto } from "../../componentes/EscolherProduto";
import { Foto } from "../../componentes/Foto";
import { ConviteInstalar } from "../../componentes/Instalar";
import {
  esvaziarOutras, gravarNoLocal, gravarPremio, gravarSacola, type ItemSacola, lembrarSacola, lerSacola, ouvirSacola, outraSacola, type SacolaAberta,
} from "../../lib/aparelho";
import { useSessao } from "../../lib/conta";
import { useTema } from "../../lib/cores";
import { cardapioAtual, daDemonstracao, mandarPedido } from "../../lib/estadoDemo";
import { reais } from "../../lib/formato";
import { visitou } from "../../lib/origem";
import { comPartes, daParaMontar, precoDoItem, somarItem } from "../../lib/preco";
import { chamar } from "../../lib/supabase";
import { acha } from "../../lib/texto";
import { type Acompanhamento, type Cardapio, finalizado } from "../../lib/tipos";
import { useLargo } from "../../lib/useLargo";
import { usePedidos } from "../../lib/usePedidos";
import { BarraSacola } from "./BarraSacola";
import { TrocarSacola } from "./TrocarSacola";
import { CartaoFeito, EmAndamento, paraRepetir } from "./PedidosFeitos";
import { PedidoDeDemonstracao } from "./PedidoDeDemonstracao";
import { estaNaLoja, ItensDaSacola, Sacola } from "./Sacola";
import { idDaSecao, Secoes } from "./Secoes";
import { TopoLoja } from "./TopoLoja";

type ProdutoDaLoja = Cardapio["produtos"][number];

/** Fechada, mas com hora marcada, ainda dá para pedir. */
export const podePedir = (loja: Cardapio) => loja.aberta || loja.agenda;

export const textoFechada = (loja: Cardapio) =>
  `${loja.pausada ? `A loja pausou os pedidos por alguns minutos.${loja.abre ? ` Volta ${loja.abre}.` : ""}` : loja.abre ? `Fechada agora. Abre ${loja.abre}.` : "A loja está fechada agora."}${loja.agenda ? " Você já pode pedir com hora marcada." : ""}`;

function textoCartao({ selo, pedidos, porcento, premio }: NonNullable<Acompanhamento["fidelidade"]>) {
  if (premio) return `Você ganhou ${premio.porcento}% de desconto. Ele entra sozinho na sacola.`;
  if (!pedidos || selo >= pedidos) return "";
  const falta = pedidos - selo;
  return `Cartão fidelidade: ${selo} de ${pedidos}. ${falta === 1 ? "Falta 1 pedido" : `Faltam ${falta} pedidos`} para ganhar ${porcento}% de desconto.`;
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

/** Uma loja de exemplo, para mostrar a quem ainda não tem a sua. */
export function PaginaDemo() {
  const { tipo = "" } = useParams();
  return <Conteudo key={tipo} slug={`demo/${tipo}`} demo={tipo} />;
}

function Conteudo({ slug, demo }: { slug: string; demo?: string }) {
  // Quem chega pelo link da loja vê só a loja. O caminho para as outras é de quem veio da lista.
  const lugar = useLocation();
  const navegar = useNavigate();
  const [veioDaLista] = useState(lugar.key !== "default");
  /** Veio da busca de um item, ou de "Pedir de novo". */
  const [chegada] = useState(() => {
    const q = new URLSearchParams(lugar.search);
    // O QR Code da mesa: ?local=5, ou só ?local.
    const local = q.get("local");
    if (local !== null) gravarNoLocal(slug, /^[1-9]\d{0,2}$/.test(local) ? Number(local) : null);
    return {
      produto: q.get("produto"),
      local: local !== null,
      ...(lugar.state as { sacola?: boolean; repetir?: ItemSacola[]; lista?: boolean } | null),
    };
  });
  const [aviso, setAviso] = useState("");
  const [loja, setLoja] = useState<Cardapio | null | undefined>();
  const [erro, setErro] = useState("");
  const [itens, setItens] = useState<ItemSacola[]>(() => lerSacola(slug));
  const [escolhido, setEscolhido] = useState<ProdutoDaLoja | null>(null);
  const [sacolaAberta, setSacolaAberta] = useState(false);
  /** Quer pôr algo daqui, mas a sacola é de outra loja. */
  const [trocando, setTrocando] = useState<{ outra: SacolaAberta; novos: ItemSacola[]; abrir: boolean } | null>(null);
  const [demonstrado, setDemonstrado] = useState<"local" | "entrega" | null>(null);
  const [busca, setBusca] = useState("");
  const fixo = useRef<HTMLDivElement>(null);
  const largo = useLargo();

  const mudarItens = useCallback((novos: ItemSacola[]) => {
    setItens(novos);
    gravarSacola(slug, novos);
  }, [slug]);
  useEffect(() => ouvirSacola(slug, () => setItens(lerSacola(slug))), [slug]);

  function colocar(novos: ItemSacola[], abrir: boolean) {
    esvaziarOutras(slug);
    mudarItens(novos.reduce(somarItem, itens));
    setTrocando(null);
    setEscolhido(null);
    if (abrir && !largo) setSacolaAberta(true);
  }
  /** Tudo que entra na sacola passa por aqui. abrir: já mostra a sacola. */
  function por(novos: ItemSacola[], abrir: boolean) {
    const outra = outraSacola(slug);
    if (outra) setTrocando({ outra, novos, abrir });
    else colocar(novos, abrir);
  }
  function refazer(aLoja: Cardapio, sacola: ItemSacola[]) {
    const ainda = aindaTem(aLoja, sacola);
    setAviso(ainda.length < sacola.length || !sacola.length ? SAIU : "");
    if (ainda.length) por(ainda, true);
  }
  const refazerNaChegada = useEffectEvent(refazer);

  const carregar = useCallback(async () => {
    setErro("");
    try {
      const nova = demo === undefined ? await chamar<Cardapio | null>("ver_loja", { p_slug: slug }) : cardapioAtual(demo);
      if (nova) nova.produtos = comPartes(nova.produtos, nova).filter(daParaMontar);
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
  }, [slug, demo, mudarItens]);
  useEffect(() => void carregar(), [carregar]);
  // O que mudam no painel de demonstração, em outra janela, aparece aqui na hora.
  useEffect(() => {
    if (demo === undefined) return;
    const ouvir = (e: StorageEvent) => daDemonstracao(e.key, demo) && void carregar();
    window.addEventListener("storage", ouvir);
    return () => window.removeEventListener("storage", ouvir);
  }, [demo, carregar]);

  // Abre direto no item achado ou na sacola refeita, só na chegada.
  const abriu = useRef(false);
  useEffect(() => {
    if (!loja || abriu.current) return;
    abriu.current = true;
    if (!chegada.produto && !chegada.sacola && !chegada.repetir && !chegada.local) return;
    setEscolhido(loja.produtos.find((p) => p.id === chegada.produto) ?? null);
    if (chegada.sacola && !largo && lerSacola(slug).length) setSacolaAberta(true);
    if (chegada.repetir?.length) refazerNaChegada(loja, chegada.repetir);
    void navegar(lugar.pathname, { replace: true, state: chegada.lista ? { lista: true } : null });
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

  const existe = Boolean(loja) && demo === undefined && !loja?.demonstracao;
  useEffect(() => {
    if (existe) visitou(slug, Boolean(chegada.lista));
  }, [existe, slug, chegada]);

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
      : <Esqueleto como="loja" />;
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

  const presente = estaNaLoja(loja);
  const doCartao = cartao ? textoCartao(cartao) : "";
  const secoes = [...new Set(loja.produtos.map((p) => p.categoria))];
  // Fica de fora o que saiu do cardápio. Se a loja já tem uma seção com este nome, vale a dela.
  const topo = loja.destaques && !secoes.includes(loja.destaques.nome)
    ? { nome: loja.destaques.nome, itens: loja.destaques.produtos.flatMap((id) => produtos.get(id) ?? []) } : null;
  const blocos = [...(topo?.itens.length ? [topo] : []), ...secoes.map((nome) => ({ nome, itens: loja.produtos.filter((p) => p.categoria === nome) }))];
  const buscando = busca.trim() !== "";
  const achados = buscando ? loja.produtos.filter((p) => acha(busca, `${p.nome} ${p.descricao ?? ""} ${p.categoria}`)) : [];

  function buscar(texto: string) {
    setBusca(texto);
    // A lista muda de tamanho: os resultados começam logo abaixo da barra, e não no meio da rolagem.
    const barra = fixo.current!;
    const inicio = (barra.nextElementSibling as HTMLElement).offsetTop - barra.offsetHeight;
    if (window.scrollY > inicio) window.scrollTo({ top: inicio, behavior: "instant" });
  }

  const quantos = (p: ProdutoDaLoja) => itens.filter((x) => x.produto_id === p.id).reduce((n, x) => n + x.quantidade, 0);
  const cartoes = (produtos: ProdutoDaLoja[]) => (
    <ul className="faixa-rola destaques">
      {produtos.map((p) => (
        <li key={p.id}>
          <button className="destaque" onClick={() => setEscolhido(p)}>
            {produtos.some((x) => x.foto) && <Foto caminho={p.foto} />}
            <b>{p.nome}</b>
            <strong>{p.tamanhos.length > 1 && <small>a partir de </small>}{reais(p.preco_centavos)}</strong>
            {quantos(p) > 0 && <em>{quantos(p)} na sacola</em>}
          </button>
        </li>
      ))}
    </ul>
  );
  const lista = (produtos: ProdutoDaLoja[]) => (
    <ul className="linhas grade">
      {produtos.map((p) => {
        const naSacola = quantos(p);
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
  );

  return (
    <div className="painel">
      <TopoLoja loja={loja} voltar={!veioDaLista ? null : demo === undefined ? "/" : "/demo"} />
      <div ref={fixo} className="fixo">
        <div className="procurar" role="search">
          <Search aria-hidden />
          <input type="search" enterKeyHint="search" autoComplete="off" aria-label={`Buscar em ${loja.nome}`} placeholder={`Buscar em ${loja.nome}`}
            value={busca} onChange={(e) => buscar(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          {busca && <button className="icone" aria-label="Limpar" onClick={() => buscar("")}><X /></button>}
        </div>
        {blocos.length > 1 && !buscando && <Secoes secoes={blocos.map((b) => ({ nome: b.nome, itens: b.itens.length }))} />}
      </div>
      <main className={`cardapio ${buscando ? "buscando" : ""}`}>
        <div className="grupo">
          {demo !== undefined && !buscando && <p className="faixa">Loja de demonstração. Os preços, as notas e os tempos são de exemplo. Peça à vontade: nada é enviado.</p>}
          {presente && !buscando && (
            <p className="faixa"><Utensils aria-hidden /> <span>{presente.mesa && presente.mesa <= (loja.mesas ?? 0)
              ? <><b>Você está na mesa {presente.mesa}.</b> Peça por aqui, e a loja leva até você.</>
              : <><b>Vai comer aqui?</b> Peça pelo celular, sem fila.</>}</span></p>
          )}
          {!loja.aberta && <p className="faixa">{textoFechada(loja)}</p>}
          {aviso && <p className="faixa" role="status">{aviso}</p>}
          {!buscando && andando.length > 0 && <EmAndamento pedidos={andando} />}
          {!buscando && feitos.length > 0 && (
            <section className="grupo">
              <h2>Seus últimos pedidos aqui</h2>
              <div className="faixa-rola">{feitos.map((p) => <CartaoFeito key={p.token} semLoja pedido={p} aoRepetir={(feito) => refazer(loja, feito.sacola ?? [])} />)}</div>
            </section>
          )}
          {!buscando && doCartao && <p className="faixa"><Gift aria-hidden /> <span>{doCartao}</span></p>}
          {!loja.produtos.length && <Vazio titulo="Cardápio em preparo">Volte daqui a pouco.</Vazio>}
          {buscando && (
            <section className="grupo" aria-live="polite">
              {achados.length
                ? <><h2>{achados.length === 1 ? "1 item" : `${achados.length} itens`} para "{busca.trim()}"</h2>{lista(achados)}</>
                : <Vazio titulo={`Nada com "${busca.trim()}"`}>Tente outra palavra ou veja o cardápio todo.
                  <button className="botao secundario" onClick={() => buscar("")}>Ver tudo</button></Vazio>}
            </section>
          )}
          {!buscando && blocos.map((b, i) => (
            <section key={b.nome} id={idDaSecao(i)} className="grupo" tabIndex={-1}>
              <h2>{b.nome}</h2>
              {b !== topo && b.itens.some((p) => p.metades?.sabores.length) &&
                <p className="dica-meio"><Pizza aria-hidden /> Toque em um sabor para pedir meio a meio</p>}
              {b === topo ? cartoes(b.itens) : lista(b.itens)}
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
      {veioDaLista && !quantidade && <BarraSacola menos={slug} demo={demo !== undefined} />}
      {veioDaLista && demo === undefined && !quantidade && <ConviteInstalar para="cliente" />}
      {escolhido && (
        <EscolherProduto produto={escolhido} aviso={loja.aberta ? undefined : textoFechada(loja)} bloqueado={!podePedir(loja)}
          aoFechar={() => setEscolhido(null)} aoAdicionar={(novo) => por([novo], false)} />
      )}
      {trocando && (
        <TrocarSacola outra={trocando.outra} aoTrocar={() => colocar(trocando.novos, trocando.abrir)} aoFechar={() => setTrocando(null)} />
      )}
      {sacolaAberta && (
        <Sacola loja={loja} itens={itens} mudarItens={mudarItens} recarregar={carregar} direto={largo} aoFechar={() => setSacolaAberta(false)}
          aoDemonstrar={(pedido) => { mandarPedido(demo!, pedido); mudarItens([]); setSacolaAberta(false); setDemonstrado(pedido.no_local ? "local" : "entrega"); }} />
      )}
      {demonstrado && <PedidoDeDemonstracao tipo={demo!} local={demonstrado === "local"} aoFechar={() => setDemonstrado(null)} />}
    </div>
  );
}
