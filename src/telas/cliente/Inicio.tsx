import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Campo, Carregando, LinksLegais, Marca, Vazio } from "../../componentes/Base";
import { BotaoLocalizacao } from "../../componentes/BotaoLocalizacao";
import { Media } from "../../componentes/Estrelas";
import { Foto } from "../../componentes/Foto";
import { Pesquisavel } from "../../componentes/Pesquisavel";
import { mensagem } from "../../lib/acompanhamento";
import { gravarCidade, jaPediuLocal, lembrarQuePediu, lerCidade, lerPedidos } from "../../lib/aparelho";
import { chaveCidade, cidadePeloAparelho, ondeEstou, permissaoDeLocalizacao } from "../../lib/cidades";
import { quando, reais } from "../../lib/formato";
import { chamar } from "../../lib/supabase";
import { simples } from "../../lib/texto";
import { type Acompanhamento, finalizado, type LojaResumo } from "../../lib/tipos";

/** A taxa da cidade escolhida, quando a loja é de outra e entrega nela. */
const vizinha = (l: LojaResumo, chave: string) =>
  l.cidade_chave === chave ? undefined : l.cidades.find((c) => chaveCidade(c.cidade, c.uf) === chave);

function entrega(l: LojaResumo, cidade: string) {
  if (!l.aberta) return l.abre ? `Abre ${l.abre}` : "Fechada agora";
  const outra = vizinha(l, cidade);
  const taxa = outra?.preco_centavos ?? l.taxa_centavos;
  const varia = outra ? new Set(outra.bairros?.map((b) => b.preco_centavos)).size > 1 : l.taxa_varia;
  if (varia) return taxa ? `Entrega a partir de ${reais(taxa)}` : "Entrega grátis em alguns lugares";
  return taxa ? `Entrega ${reais(taxa)}` : "Entrega grátis";
}

export function Inicio() {
  const [lojas, setLojas] = useState<LojaResumo[] | null>(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [cidade, setCidade] = useState(lerCidade);
  /** De onde veio a cidade, quando não foi a pessoa que escolheu. */
  const [origem, setOrigem] = useState<"acesso" | "aparelho" | null>(null);
  const escolheu = useRef(false);
  const [pedidos] = useState(() => lerPedidos().slice(0, 3));
  const [situacoes, setSituacoes] = useState<Record<string, Acompanhamento | null>>({});

  const carregar = useCallback(() => {
    setErro("");
    chamar<LojaResumo[]>("listar_lojas").then(setLojas, (e: Error) => setErro(e.message));
  }, []);
  useEffect(carregar, [carregar]);
  useEffect(() => {
    for (const { token } of pedidos) {
      chamar<Acompanhamento | null>("acompanhar", { p_token: token })
        .then((p) => setSituacoes((s) => ({ ...s, [token]: p })), () => {});
    }
  }, [pedidos]);

  // Só entram as cidades que já têm loja ou onde alguma loja entrega.
  const cidades = [...new Map((lojas ?? []).flatMap((l) => [
    [l.cidade_chave, `${l.cidade} - ${l.uf}`] as const,
    ...l.cidades.map((c) => [chaveCidade(c.cidade, c.uf), `${c.cidade} - ${c.uf}`] as const),
  ]))]
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const escolhida = cidades.some(([chave]) => chave === cidade) ? cidade! : "";

  // Enquanto a pessoa não escolhe, a cidade vem do local do acesso, que é aproximado, e depois da
  // localização do aparelho, se ela permitir. Com uma cidade só, não vale a pena perguntar.
  const comLoja = cidades.map(([chave]) => chave).join(",");
  useEffect(() => {
    const chaves = comLoja.split(",");
    const salva = lerCidade();
    if (!comLoja || salva === "" || (salva && chaves.includes(salva))) return;
    let vale = true;
    let precisa = false;
    void ondeEstou(chaves).then((local) => {
      if (!vale || precisa || escolheu.current || !local?.perto) return;
      setCidade(local.perto);
      setOrigem("acesso");
    });
    void permissaoDeLocalizacao().then(async (permissao) => {
      if (!vale || chaves.length < 2 || permissao === "denied" || (permissao === "prompt" && jaPediuLocal())) return;
      lembrarQuePediu();
      const chave = await cidadePeloAparelho(chaves);
      precisa = true;
      if (!vale || escolheu.current) return;
      setCidade(chave);
      setOrigem("aparelho");
    }).catch(() => {}); // não permitiu: fica a aproximada
    return () => { vale = false; };
  }, [comLoja]);

  const visiveis = (lojas ?? []).filter(
    (l) =>
      (!escolhida || l.cidade_chave === escolhida || vizinha(l, escolhida)) &&
      simples(`${l.nome} ${l.categoria} ${l.descricao ?? ""}`).includes(simples(busca.trim())),
  );

  return (
    <div className="painel">
      <header className="topo">
        <Marca />
        <Link className="botao texto" to="/painel">Loja ou entregador</Link>
      </header>
      <main className="inicio">
        {pedidos.length > 0 && !busca && (
          <section className="grupo">
            <h2>Seus pedidos</h2>
            <ul className="linhas grade">
              {pedidos.map((p) => {
                const atual = situacoes[p.token];
                return (
                  <li key={p.token} className={atual && !finalizado(atual.status) ? "nova" : ""}>
                    <Link className="linha" to={`/pedido/${p.token}`}>
                      <div><b>{atual ? mensagem(atual).titulo : p.loja}</b><small>{atual && `${p.loja}, `}{quando(p.quando)}</small></div>
                      <ChevronRight />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <h1>O que vamos pedir hoje?</h1>
        <div className="busca">
          {cidades.length > 0 && (
            <Campo rotulo="Sua cidade" dica={origem && escolhida ? "Escolhemos pela sua localização. Se não for a sua, troque aqui." : undefined}>
              {(id) => (
                <Pesquisavel id={id} valor={escolhida} vazio="Digite para achar"
                  opcoes={[{ valor: "", nome: "Todas as cidades" }, ...cidades.map(([valor, nome]) => ({ valor, nome }))]}
                  aoEscolher={(nova) => {
                    setCidade(nova);
                    gravarCidade(nova);
                    setOrigem(null);
                    escolheu.current = true;
                  }} />
              )}
            </Campo>
          )}
          {cidades.length > 1 && (origem === "acesso" || !escolhida) && (
            <BotaoLocalizacao cidades={cidades.map(([chave]) => chave)} semNada="Ainda não temos lojas perto de você."
              aoAchar={(chave) => {
                escolheu.current = true;
                setCidade(chave);
                gravarCidade(chave);
                setOrigem("aparelho");
              }} />
          )}
          <Campo rotulo="Buscar loja">
            {(id) => (
              <input id={id} type="search" placeholder="Nome da loja ou tipo de comida" value={busca}
                onChange={(e) => setBusca(e.target.value)} />
            )}
          </Campo>
        </div>

        {erro ? (
          <Vazio titulo={erro}><button className="botao secundario" onClick={carregar}>Tentar de novo</button></Vazio>
        ) : !lojas ? <Carregando /> : !visiveis.length ? (
          <Vazio titulo="Nenhuma loja encontrada">
            {lojas.length ? "Tente outro nome ou outra cidade." : "As primeiras lojas aparecem aqui em breve."}
          </Vazio>
        ) : (
          <ul className="linhas grade">
            {visiveis.map((l) => (
              <li key={l.slug}>
                <Link className={l.aberta ? "linha loja" : "linha loja fechada"} to={`/${l.slug}`}>
                  <Foto caminho={l.foto} />
                  <div>
                    <b>{l.nome}</b>
                    <span>{l.categoria}{cidades.length > 1 && l.cidade_chave !== escolhida && `, ${l.cidade}`}{l.avaliacao && <> <Media nota={l.avaliacao.media} total={l.avaliacao.total} /></>}</span>
                    <small>{entrega(l, escolhida)}</small>
                  </div>
                  <ChevronRight />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <LinksLegais />
      </main>
    </div>
  );
}
