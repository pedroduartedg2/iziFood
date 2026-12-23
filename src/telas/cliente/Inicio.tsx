import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Campo, Carregando, LinksLegais, Marca, Vazio } from "../../componentes/Base";
import { Foto } from "../../componentes/Foto";
import { mensagem } from "../../lib/acompanhamento";
import { gravarCidade, lerCidade, lerPedidos } from "../../lib/aparelho";
import { ondeEstou } from "../../lib/cidades";
import { quando, reais } from "../../lib/formato";
import { chamar } from "../../lib/supabase";
import { type Acompanhamento, finalizado, type LojaResumo } from "../../lib/tipos";

const simples = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function entrega(l: LojaResumo) {
  if (!l.aberta) return l.abre ? `Abre ${l.abre}` : "Fechada agora";
  if (l.taxa_varia) return `Entrega a partir de ${reais(l.taxa_centavos)}`;
  return l.taxa_centavos ? `Entrega ${reais(l.taxa_centavos)}` : "Entrega grátis";
}

export function Inicio() {
  const [lojas, setLojas] = useState<LojaResumo[] | null>(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [cidade, setCidade] = useState(lerCidade);
  /** A cidade veio do local do acesso, e não de uma escolha. */
  const [achada, setAchada] = useState(false);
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

  // Só entram as cidades que já têm loja.
  const cidades = [...new Map((lojas ?? []).map((l) => [l.cidade_chave, `${l.cidade} - ${l.uf}`]))]
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const escolhida = cidades.some(([chave]) => chave === cidade) ? cidade! : "";

  // Enquanto a pessoa não escolhe, a cidade é a do local do acesso.
  const procurar = cidade === null || (cidade && !escolhida) ? cidades.map(([chave]) => chave).join(",") : "";
  useEffect(() => {
    if (!procurar) return;
    let vale = true;
    void ondeEstou(procurar.split(",")).then((local) => {
      if (!vale || !local?.perto) return;
      setCidade(local.perto);
      setAchada(true);
    });
    return () => { vale = false; };
  }, [procurar]);
  const visiveis = (lojas ?? []).filter(
    (l) =>
      (!escolhida || l.cidade_chave === escolhida) &&
      simples(`${l.nome} ${l.categoria} ${l.descricao ?? ""}`).includes(simples(busca.trim())),
  );

  return (
    <div className="painel">
      <header className="topo">
        <Marca />
        <Link className="botao texto" to="/painel">Loja ou entregador</Link>
      </header>
      <main className="estreito">
        {pedidos.length > 0 && !busca && (
          <section className="grupo">
            <h2>Seus pedidos</h2>
            <ul className="linhas">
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
            <Campo rotulo="Sua cidade" dica={achada && escolhida ? "Escolhemos pelo local do seu acesso. Se não for a sua, troque aqui." : undefined}>
              {(id) => (
                <select id={id} value={escolhida}
                  onChange={(e) => {
                    setCidade(e.target.value);
                    gravarCidade(e.target.value);
                    setAchada(false);
                  }}>
                  <option value="">Todas as cidades</option>
                  {cidades.map(([chave, nome]) => <option key={chave} value={chave}>{nome}</option>)}
                </select>
              )}
            </Campo>
          )}
          <input type="search" placeholder="Buscar loja ou tipo de comida" aria-label="Buscar loja" value={busca}
            onChange={(e) => setBusca(e.target.value)} />
        </div>

        {erro ? (
          <Vazio titulo={erro}><button className="botao secundario" onClick={carregar}>Tentar de novo</button></Vazio>
        ) : !lojas ? <Carregando /> : !visiveis.length ? (
          <Vazio titulo="Nenhuma loja encontrada">
            {lojas.length ? "Tente outro nome ou outra cidade." : "As primeiras lojas aparecem aqui em breve."}
          </Vazio>
        ) : (
          <ul className="linhas">
            {visiveis.map((l) => (
              <li key={l.slug}>
                <Link className={l.aberta ? "linha loja" : "linha loja fechada"} to={`/${l.slug}`}>
                  <Foto caminho={l.foto} />
                  <div>
                    <b>{l.nome}</b>
                    <span>{l.categoria}{cidades.length > 1 && !escolhida && `, ${l.cidade}`}</span>
                    <small>{entrega(l)}</small>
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
