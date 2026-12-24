import { ChevronRight, Search, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { Carregando, LinksLegais, Vazio } from "../../componentes/Base";
import { Media } from "../../componentes/Estrelas";
import { Foto } from "../../componentes/Foto";
import { chaveCidade } from "../../lib/cidades";
import { reais } from "../../lib/formato";
import { chamar } from "../../lib/supabase";
import { acha } from "../../lib/texto";
import { finalizado, type ItemAchado, type LojaResumo } from "../../lib/tipos";
import { useArea } from "./AreaDoCliente";
import { ID_BUSCA } from "./NavCliente";
import { CartaoFeito, EmAndamento, paraRepetir, useRepetir } from "./PedidosFeitos";

/** A taxa da cidade escolhida, quando a loja é de outra e entrega nela. */
const vizinha = (l: LojaResumo, chave: string) =>
  l.cidade_chave === chave ? undefined : l.cidades.find((c) => chaveCidade(c.cidade, c.uf) === chave);

const fechada = (l: { abre: string | null }) => (l.abre ? `Abre ${l.abre}` : "Fechada agora");

function entrega(l: LojaResumo, cidade: string) {
  if (!l.aberta) return fechada(l);
  const outra = vizinha(l, cidade);
  const taxa = outra?.preco_centavos ?? l.taxa_centavos;
  const varia = outra ? new Set(outra.bairros?.map((b) => b.preco_centavos)).size > 1 : l.taxa_varia;
  if (varia) return taxa ? `Entrega a partir de ${reais(taxa)}` : "Entrega grátis em alguns lugares";
  return taxa ? `Entrega ${reais(taxa)}` : "Entrega grátis";
}

/** Início e Buscar são a mesma tela: o campo é um só, e o teclado não fecha ao passar de uma para a outra. */
export function Inicio() {
  const area = useArea();
  const { conta, lojas, erroLojas, carregarLojas, cidade, cidades, nomeCidade } = area;
  const buscando = useLocation().pathname === "/buscar";
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const [busca, setBusca] = useState(params.get("q") ?? "");
  const campo = useRef<HTMLInputElement>(null);

  // Chegou pela barra de navegação, sem nada escrito ainda.
  const [vazia] = useState(buscando && !busca);
  useEffect(() => {
    if (vazia) campo.current?.focus({ preventScroll: true });
  }, [vazia]);
  useEffect(() => {
    if (buscando) return;
    setBusca("");
    campo.current?.blur();
  }, [buscando]);
  // Fica no endereço, para a busca continuar lá quando a pessoa volta de uma loja.
  const texto = busca.trim();
  useEffect(() => {
    if (!buscando) return;
    const espera = setTimeout(() => setParams(texto ? { q: texto } : {}, { replace: true }), 300);
    return () => clearTimeout(espera);
    // setParams muda a cada endereço, e isso não é motivo para gravar de novo
  }, [texto, buscando]);

  const daCidade = (lojas ?? []).filter((l) => !cidade || l.cidade_chave === cidade || vizinha(l, cidade));
  const lista = (algumas: LojaResumo[]) => (
    <ul className="linhas grade">
      {algumas.map((l) => (
        <li key={l.slug}>
          <Link className={l.aberta ? "linha loja" : "linha loja fechada"} to={`/${l.slug}`}>
            <Foto caminho={l.foto} />
            <div>
              <b>{l.nome}</b>
              <span>{l.categoria}{cidades.length > 1 && l.cidade_chave !== cidade && `, ${l.cidade}`}{l.avaliacao && <> <Media nota={l.avaliacao.media} total={l.avaliacao.total} /></>}</span>
              <small>{entrega(l, cidade)}</small>
            </div>
            <ChevronRight />
          </Link>
        </li>
      ))}
    </ul>
  );
  const falha = erroLojas && !lojas && (
    <Vazio titulo={erroLojas}><button className="botao secundario" onClick={carregarLojas}>Tentar de novo</button></Vazio>
  );
  const primeiroNome = conta?.nome?.split(" ")[0];

  return (
    <main className="inicio">
      <h1 className={buscando ? "so-leitor" : undefined}>{buscando ? "Buscar" : `${primeiroNome ? `Oi, ${primeiroNome}! ` : ""}O que vamos pedir hoje?`}</h1>
      <div className="procurar" role="search">
        <Search aria-hidden />
        <input ref={campo} id={ID_BUSCA} type="search" enterKeyHint="search" autoComplete="off" aria-label="Buscar loja ou comida"
          placeholder="Buscar loja ou comida" value={busca}
          onFocus={() => { if (!buscando) void navegar("/buscar"); }}
          onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        {busca && <button className="icone" aria-label="Limpar" onClick={() => { setBusca(""); campo.current?.focus(); }}><X /></button>}
      </div>

      {!buscando ? (
        <>
          <SeusPedidos />
          <section className="grupo">
            <h2>{cidade ? `Lojas em ${nomeCidade}` : "Lojas"}</h2>
            {falha || (!lojas ? <Carregando /> : daCidade.length ? lista(daCidade) : (
              <Vazio titulo="Nenhuma loja aqui ainda">As primeiras aparecem em breve.</Vazio>
            ))}
          </section>
        </>
      ) : falha || (texto.length < 2 ? (
        <>
          <Categorias lojas={daCidade} aoEscolher={setBusca} />
          {daCidade.length > 0 && <section className="grupo"><h2>Lojas</h2>{lista(daCidade)}</section>}
        </>
      ) : (
        <Achados texto={texto} cidade={cidade}
          lojas={daCidade.filter((l) => acha(texto, `${l.nome} ${l.categoria} ${l.descricao ?? ""}`))} lista={lista} />
      ))}
      <LinksLegais />
    </main>
  );
}

function SeusPedidos() {
  const { pedidos } = useArea();
  const repetir = useRepetir();
  if (!pedidos) return <div className="vazio-pulsa" role="status"><span className="so-leitor">Carregando seus pedidos</span></div>;
  const andando = pedidos.filter((p) => !finalizado(p.status));
  const feitos = paraRepetir(pedidos);
  // Vêm do mais novo para o mais antigo: vale a primeira vez que cada loja aparece.
  const lojas = pedidos.filter((p, i) => p.loja_slug && pedidos.findIndex((o) => o.loja_slug === p.loja_slug) === i).slice(0, 10);
  return (
    <>
      {andando.length > 0 && <section className="grupo"><h2 className="so-leitor">Em andamento</h2><EmAndamento pedidos={andando} /></section>}
      {feitos.length > 0 && (
        <section className="grupo">
          <div className="titulo-acao"><h2>Peça de novo</h2><Link className="botao texto" to="/pedidos">Ver todos</Link></div>
          <div className="faixa-rola">{feitos.map((p) => <CartaoFeito key={p.token} pedido={p} aoRepetir={repetir} />)}</div>
        </section>
      )}
      {lojas.length > 0 && (
        <section className="grupo">
          <h2>Suas últimas lojas</h2>
          <div className="faixa-rola lojinhas">
            {lojas.map((p) => <Link key={p.loja_slug} to={`/${p.loja_slug}`}><Foto caminho={p.loja_foto} /><span>{p.loja_nome}</span></Link>)}
          </div>
        </section>
      )}
    </>
  );
}

function Categorias({ lojas, aoEscolher }: { lojas: LojaResumo[]; aoEscolher: (texto: string) => void }) {
  const categorias = [...new Map(lojas.map((l) => [l.categoria.trim().toLowerCase(), l.categoria.trim()])).values()].slice(0, 12);
  if (!categorias.length) return null;
  return (
    <section className="grupo">
      <h2>O que você quer comer?</h2>
      <div className="pilulas">{categorias.map((c) => <button key={c} onClick={() => aoEscolher(c)}>{c}</button>)}</div>
    </section>
  );
}

function Achados({ texto, cidade, lojas, lista }: { texto: string; cidade: string; lojas: LojaResumo[]; lista: (l: LojaResumo[]) => ReactNode }) {
  const { escolherCidade, nomeCidade, cidades } = useArea();
  const [itens, setItens] = useState<ItemAchado[] | null>(null);
  const [erro, setErro] = useState("");
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let vale = true;
    const espera = setTimeout(() => {
      chamar<ItemAchado[]>("buscar_produtos", { p_busca: texto, p_cidade: cidade || null }).then((achados) => {
        if (!vale) return;
        setItens(achados);
        setErro("");
      }, (e: Error) => vale && setErro(e.message));
    }, 250);
    return () => {
      vale = false;
      clearTimeout(espera);
    };
  }, [texto, cidade, vez]);

  if (erro) return <Vazio titulo={erro}><button className="botao secundario" onClick={() => setVez(vez + 1)}>Tentar de novo</button></Vazio>;
  if (!itens) return <Carregando />;
  if (!itens.length && !lojas.length) {
    return (
      <Vazio titulo={`Nada encontrado para "${texto}"`}>
        {cidade && cidades.length > 1
          ? <button className="botao secundario" onClick={() => escolherCidade("")}>Procurar fora de {nomeCidade}</button>
          : "Tente outra palavra, como pizza ou lanche."}
      </Vazio>
    );
  }
  return (
    <>
      {lojas.length > 0 && <section className="grupo"><h2>Lojas</h2>{lista(lojas)}</section>}
      {itens.length > 0 && (
        <section className="grupo">
          <h2>Itens</h2>
          <ul className="linhas grade">
            {itens.map((i) => (
              <li key={i.id}>
                <Link className={i.aberta ? "linha produto loja" : "linha produto loja fechada"} to={`/${i.loja_slug}?produto=${i.id}`}>
                  <div>
                    <b>{i.nome}</b>
                    <span>{i.loja}{cidades.length > 1 && !cidade && `, ${i.loja_cidade}`}</span>
                    <strong>{i.varia && <small>a partir de </small>}{reais(i.preco_centavos)}</strong>
                    {!i.aberta && <small>{fechada(i)}</small>}
                  </div>
                  {i.foto && <Foto caminho={i.foto} />}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
