import { Camera, ChevronRight, Flame, Images, ListChecks, Pencil, Pizza, Plus, Search, Share2, Trash2 } from "lucide-react";
import { useState } from "react";
import { BotaoAcao, Vazio } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { Formulario } from "../componentes/Formulario";
import { Foto } from "../componentes/Foto";
import { reais } from "../lib/formato";
import { daParaMontar } from "../lib/preco";
import { mensagemDeErro, supabase } from "../lib/supabase";
import { simples } from "../lib/texto";
import type { Acesso, Loja, Perfil, Produto } from "../lib/tipos";
import { criarLoja } from "../lib/unidades";
import { type Catalogo, linkDaLoja } from "../lib/useCatalogo";
import { CamposEntrega, CamposVenda, lojaDoCadastro } from "./FormPerfil";
import { FormProduto } from "./FormProduto";
import { LerCardapio, useLeitura } from "./LerCardapio";
import { JanelaDestaques, resumoDestaques } from "./Destaques";
import { JanelaMeio, vendePizza } from "./MeioAMeio";
import { SemFoto } from "./SemFoto";
import { JanelaEditarVarios, JanelaExcluirVarios, quantosItens } from "./VariosItens";

export type Mostrar = (r: { titulo: string; corpo?: string; erro?: boolean }) => void;

export function Compartilhar({ loja, nome, mostrar }: { loja: Loja; nome: string; mostrar: Mostrar }) {
  const link = linkDaLoja(loja);
  return (
    <BotaoAcao classe="secundario" acao={async () => {
      try {
        if (navigator.share) return await navigator.share({ title: nome, url: link });
        await navigator.clipboard.writeText(link);
        mostrar({ titulo: "Link copiado", corpo: "Cole no WhatsApp ou no Instagram da loja." });
      } catch (e) {
        // Fechar a janela de compartilhar também cai aqui, e não é erro.
        if ((e as Error).name !== "AbortError") mostrar({ titulo: "Copie o link da loja", corpo: link });
      }
    }}>
      <Share2 /> Divulgar meu link
    </BotaoAcao>
  );
}

export function MeuCatalogo(props: { acesso: Acesso; catalogo: Catalogo; mostrar: Mostrar }) {
  const { mostrar, acesso: { perfil, papel } } = props;
  const podeEditar = papel !== "atendente";
  const { loja, setLoja, produtos, setProdutos, falhou, recarregar } = props.catalogo;
  const [editando, setEditando] = useState<Produto | "novo" | "combo" | null>(null);
  const [meio, setMeio] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [topo, setTopo] = useState(false);
  const [prontas, setProntas] = useState(false);
  const [busca, setBusca] = useState("");
  /** null: a lista normal, em que o toque abre o item. */
  const [marcados, setMarcados] = useState<string[] | null>(null);
  const [emVarios, setEmVarios] = useState<"editar" | "excluir" | null>(null);
  const leFoto = useLeitura(podeEditar && Boolean(loja));
  /** Muda a cada produto novo, para o formulário recomeçar limpo. */
  const [vez, setVez] = useState(0);

  if (loja === undefined) {
    return falhou ? (
      <Vazio titulo="Não deu para abrir o catálogo">
        <button className="botao secundario" onClick={recarregar}>Tentar de novo</button>
      </Vazio>
    ) : <Esqueleto como="produtos" />;
  }
  if (loja === null && papel !== "dono") return <Vazio titulo="Catálogo em preparo">O dono da loja ainda vai criar.</Vazio>;
  if (loja === null) return <CriarCatalogo perfil={perfil} aoCriar={setLoja} />;

  const secoes = [...new Set(produtos.map((p) => p.categoria))];
  const procurado = simples(busca.trim());
  const visiveis = procurado ? produtos.filter((p) => simples(`${p.nome} ${p.categoria}`).includes(procurado)) : produtos;
  const semFoto = produtos.filter((p) => !p.foto).length;

  const selecionando = marcados !== null;
  const escolhidos = marcados ? produtos.filter((p) => marcados.includes(p.id)) : [];
  const alternar = (p: Produto) => setMarcados((m) => (m!.includes(p.id) ? m!.filter((id) => id !== p.id) : [...m!, p.id]));
  /** Marca os que faltam. Se já estão todos marcados, desmarca. */
  const alternarTodos = (lista: Produto[]) => {
    const ids = lista.map((p) => p.id);
    setMarcados((m) => (ids.every((id) => m!.includes(id)) ? m!.filter((id) => !ids.includes(id)) : [...new Set([...m!, ...ids])]));
  };
  const botaoTodos = (lista: Produto[], onde: string) => {
    const tem = lista.every((p) => marcados!.includes(p.id));
    return <button className="botao texto pequeno" aria-label={`${tem ? "Desmarcar" : "Marcar"} todos ${onde}`} onClick={() => alternarTodos(lista)}>{tem ? "Desmarcar todos" : "Marcar todos"}</button>;
  };
  const terminar = (recado: string) => {
    setEmVarios(null);
    setMarcados(null);
    mostrar({ titulo: recado });
    void recarregar();
  };

  async function alternarProduto(p: Produto) {
    const { error } = await supabase.from("produtos").update({ disponivel: !p.disponivel }).eq("id", p.id);
    if (error) return mostrar({ titulo: mensagemDeErro(error), erro: true });
    setProdutos((lista) => lista.map((x) => (x.id === p.id ? { ...x, disponivel: !p.disponivel } : x)));
  }

  return (
    <>
      <section className={selecionando ? "grupo selecionando" : "grupo"}>
        <div className="titulo-acao">
          <h2 aria-live="polite">{!selecionando ? "Produtos" : !escolhidos.length ? "Toque nos itens" : escolhidos.length === 1 ? "1 selecionado" : `${escolhidos.length} selecionados`}</h2>
          {selecionando && <button className="botao secundario pequeno" onClick={() => setMarcados(null)}>Cancelar</button>}
          {podeEditar && !selecionando && (
            <div className="lado-a-lado-justo">
              {produtos.filter((p) => !p.combo.length).length > 1 && (
                <button className="botao secundario pequeno" onClick={() => setEditando("combo")}><Plus /> Combo</button>
              )}
              <button className="botao principal pequeno" onClick={() => setEditando("novo")}><Plus /> Produto</button>
            </div>
          )}
        </div>
        {produtos.length > 8 && (
          <label className="procurar">
            <Search aria-hidden />
            <input type="search" enterKeyHint="search" autoComplete="off" aria-label="Buscar no catálogo" placeholder="Buscar no catálogo" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </label>
        )}
        {!procurado && !selecionando && (
          <>
            {podeEditar && !loja.meio_secoes.length && vendePizza(loja, produtos) && (
              <button className="linha meio-convite" onClick={() => setMeio(true)}>
                <Pizza aria-hidden />
                <div><b>Vende pizza meio a meio?</b><span>Deixe o cliente juntar dois sabores no pedido</span></div>
                <ChevronRight aria-hidden />
              </button>
            )}
            {leFoto && (
              <button className="linha meio-convite" onClick={() => setLendo(true)}>
                <Camera aria-hidden />
                <div><b>{produtos.length < 5 ? "Já tem um cardápio pronto?" : "Adicionar pela foto do cardápio"}</b><span>Mande a foto e o app monta os itens</span></div>
                <ChevronRight aria-hidden />
              </button>
            )}
            {podeEditar && semFoto > 0 && (
              <button className="linha meio-convite" onClick={() => setProntas(true)}>
                <Images aria-hidden />
                <div><b>{semFoto === 1 ? "1 item sem foto" : `${semFoto} itens sem foto`}</b><span>Use fotos prontas da galeria</span></div>
                <ChevronRight aria-hidden />
              </button>
            )}
            {podeEditar && produtos.length > 2 && (
              <button className="linha meio-convite" onClick={() => setTopo(true)}>
                <Flame aria-hidden />
                <div><b>Topo do cardápio</b><span>{resumoDestaques(loja)}</span></div>
                <ChevronRight aria-hidden />
              </button>
            )}
          </>
        )}
        {podeEditar && produtos.length > 1 && visiveis.length > 0 && (selecionando ? secoes.length > 1 : !procurado) && (
          <div className="titulo-acao escolher-varios">
            <small>{quantosItens(visiveis.length)}</small>
            {selecionando
              ? botaoTodos(visiveis, procurado ? "que apareceram na busca" : "do cardápio")
              : <button className="botao texto pequeno" onClick={() => setMarcados([])}><ListChecks aria-hidden /> Selecionar vários</button>}
          </div>
        )}
        {procurado && !visiveis.length && <p role="status">Nenhum item com esse nome.</p>}
        {!produtos.length && <Vazio titulo="Nenhum produto ainda">Comece pelo que você mais vende.</Vazio>}
        {secoes.filter((secao) => visiveis.some((p) => p.categoria === secao)).map((secao) => (
          <div key={secao} className="grupo">
            {selecionando ? (
              <div className="titulo-acao">
                <h3>{secao}</h3>
                {botaoTodos(visiveis.filter((p) => p.categoria === secao), `de ${secao}`)}
              </div>
            ) : secoes.length > 1 && <h3>{secao}</h3>}
            <ul className="linhas grade">
              {visiveis.filter((p) => p.categoria === secao).map((p) => (selecionando ? (
                <li key={p.id} className={marcados.includes(p.id) ? "linha produto-gestao marcado" : "linha produto-gestao"}>
                  <label>
                    <input type="checkbox" checked={marcados.includes(p.id)} onChange={() => alternar(p)} />
                    <Foto caminho={p.foto} />
                    <span><b>{p.nome}</b><small>{p.tamanhos.length > 1 && "a partir de "}{reais(p.preco_centavos)}{!p.disponivel && ", em falta"}</small></span>
                  </label>
                </li>
              ) : (
                <li key={p.id} className="linha produto-gestao">
                  <button disabled={!podeEditar} onClick={() => setEditando(p)} aria-label={`Editar ${p.nome}`}>
                    <Foto caminho={p.foto} />
                    <span>
                      <b>{p.nome}</b>
                      <small>{p.tamanhos.length > 1 && "a partir de "}{reais(p.preco_centavos)}{!daParaMontar(p) && ", com item em falta"}</small>
                    </span>
                  </button>
                  <button className="chave mini" role="switch" aria-checked={p.disponivel}
                    aria-label={`${p.nome} disponível`} onClick={() => alternarProduto(p)}>
                    <small>{p.disponivel ? "À venda" : "Em falta"}</small>
                    <i />
                  </button>
                </li>
              )))}
            </ul>
          </div>
        ))}
        {selecionando && (
          <div className="barra-sacola barra-varios">
            <div>
              <button className="botao secundario" disabled={!escolhidos.length} onClick={() => setEmVarios("editar")}><Pencil aria-hidden /> Editar</button>
              <button className="botao perigo" disabled={!escolhidos.length} onClick={() => setEmVarios("excluir")}><Trash2 aria-hidden /> Excluir</button>
            </div>
          </div>
        )}
      </section>

      {emVarios === "excluir" && escolhidos.length > 0 && (
        <JanelaExcluirVarios itens={escolhidos} produtos={produtos} recarregar={recarregar} aoFechar={() => setEmVarios(null)} aoSalvar={terminar} />
      )}
      {emVarios === "editar" && (
        <JanelaEditarVarios itens={escolhidos} produtos={produtos} loja={loja} secoes={secoes} aoSalvar={terminar} aoFechar={() => {
          setEmVarios(null);
          void recarregar();
        }} />
      )}

      {lendo && (
        <LerCardapio loja={perfil.id} produtos={produtos} aoFechar={() => setLendo(false)} aoSalvar={(quantos, sem) => {
          setLendo(false);
          mostrar({
            titulo: quantos === 1 ? "1 item adicionado" : `${quantos} itens adicionados`,
            corpo: sem ? `${sem === 1 ? "1 ficou" : `${sem} ficaram`} sem foto. Item com foto vende mais.` : undefined,
          });
          void recarregar();
        }} />
      )}
      {prontas && semFoto > 0 && (
        <SemFoto produtos={produtos} aoFechar={() => setProntas(false)} aoSalvar={(quantas) => {
          setProntas(false);
          mostrar({ titulo: quantas === 1 ? "1 foto colocada" : `${quantas} fotos colocadas` });
          void recarregar();
        }} />
      )}
      {meio && (
        <JanelaMeio loja={loja} produtos={produtos} aoFechar={() => setMeio(false)} aoSalvar={(nova) => {
          setLoja(nova);
          setMeio(false);
          mostrar({ titulo: "Meio a meio ligado" });
        }} />
      )}
      {topo && (
        <JanelaDestaques loja={loja} produtos={produtos} aoFechar={() => setTopo(false)} aoSalvar={(nova) => {
          setLoja(nova);
          setTopo(false);
          mostrar({ titulo: "Salvo" });
        }} />
      )}
      {editando && (
        <FormProduto
          key={vez}
          loja={perfil.id}
          produto={typeof editando === "string" ? null : editando}
          combo={editando === "combo"}
          produtos={produtos}
          secoes={secoes}
          aoFechar={() => setEditando(null)}
          aoSalvar={(recado, outro) => {
            if (outro) setVez(vez + 1);
            else setEditando(null);
            mostrar({ titulo: recado });
            void recarregar();
          }}
        />
      )}
    </>
  );
}

function CriarCatalogo({ perfil, aoCriar }: { perfil: Perfil; aoCriar: (l: Loja) => void }) {
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function criar(dados: FormData) {
    setErro("");
    setOcupado(true);
    try {
      aoCriar(await criarLoja(perfil, lojaDoCadastro(dados)!));
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  return (
    <section className="cartao">
      <h1>Crie seu catálogo</h1>
      <p>Você ganha um link para divulgar, e os pedidos caem direto aqui.</p>
      <Formulario erro={erro} ocupado={ocupado} botao="Criar catálogo" aoEnviar={criar}><CamposVenda /><CamposEntrega /></Formulario>
    </section>
  );
}
