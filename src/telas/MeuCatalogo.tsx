import { ExternalLink, Plus, Share2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { BotaoAcao, Campo, Carregando, Janela, Vazio } from "../componentes/Base";
import { Foto } from "../componentes/Foto";
import { paraCentavos, reais } from "../lib/formato";
import { apagarFoto, enviarFoto } from "../lib/foto";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Loja, Perfil, Produto } from "../lib/tipos";

type Mostrar = (r: { titulo: string; corpo?: string; erro?: boolean }) => void;

const CATEGORIAS = [
  "Lanches", "Pizza", "Brasileira", "Japonesa", "Açaí", "Doces e bolos", "Padaria", "Saudável", "Bebidas", "Mercado",
];

const paraSlug = (nome: string) =>
  nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)
    .replace(/-$/, "");

const editavel = (centavos: number) => (centavos / 100).toFixed(2).replace(".", ",");

export function MeuCatalogo({ perfil, mostrar }: { perfil: Perfil; mostrar: Mostrar }) {
  const [loja, setLoja] = useState<Loja | null | undefined>();
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [falhou, setFalhou] = useState(false);
  const [editando, setEditando] = useState<Produto | "novo" | null>(null);
  const [configurando, setConfigurando] = useState(false);

  const carregar = useCallback(async () => {
    const [l, p] = await Promise.all([
      supabase.from("lojas").select("*").eq("id", perfil.id).maybeSingle(),
      supabase.from("produtos").select("*").order("criado_em"),
    ]);
    setFalhou(Boolean(l.error || p.error));
    if (l.error || p.error) return;
    setLoja(l.data as Loja | null);
    setProdutos(p.data as Produto[]);
  }, [perfil.id]);
  useEffect(() => void carregar(), [carregar]);

  if (falhou && loja === undefined) {
    return (
      <Vazio titulo="Não deu para abrir o catálogo">
        <button className="botao secundario" onClick={carregar}>Tentar de novo</button>
      </Vazio>
    );
  }
  if (loja === undefined) return <Carregando />;
  if (loja === null) {
    return (
      <section className="cartao">
        <h1>Monte seu catálogo</h1>
        <p>Você ganha um link para divulgar, e os pedidos dos clientes caem direto aqui.</p>
        <FormLoja perfil={perfil} loja={null} aoSalvar={setLoja} />
      </section>
    );
  }

  const link = `${window.location.origin}/loja/${loja.slug}`;
  const categorias = [...new Set(produtos.map((p) => p.categoria))];

  async function alternarAberta() {
    const { error } = await supabase.from("lojas").update({ aberta: !loja!.aberta }).eq("id", perfil.id);
    if (error) return mostrar({ titulo: mensagemDeErro(error), erro: true });
    setLoja({ ...loja!, aberta: !loja!.aberta });
  }

  async function compartilhar() {
    try {
      if (navigator.share) await navigator.share({ title: perfil.nome, url: link });
      else {
        await navigator.clipboard.writeText(link);
        mostrar({ titulo: "Link copiado" });
      }
    } catch (e) {
      // Fechar a janela de compartilhar também cai aqui, e não é erro.
      if ((e as Error).name !== "AbortError") mostrar({ titulo: "Não deu para copiar", corpo: link, erro: true });
    }
  }

  async function alternarProduto(p: Produto) {
    const { error } = await supabase.from("produtos").update({ disponivel: !p.disponivel }).eq("id", p.id);
    if (error) return mostrar({ titulo: mensagemDeErro(error), erro: true });
    setProdutos((lista) => lista.map((x) => (x.id === p.id ? { ...x, disponivel: !p.disponivel } : x)));
  }

  return (
    <>
      <button className="chave" role="switch" aria-checked={loja.aberta} onClick={alternarAberta}>
        <span>
          <b>{loja.aberta ? "Loja aberta" : "Loja fechada"}</b>
          <small>{loja.aberta ? "Recebendo pedidos pelo catálogo" : "Toque para receber pedidos"}</small>
        </span>
        <i />
      </button>

      <section className="cartao largo">
        <div className="link-loja">
          <a href={link} target="_blank" rel="noreferrer">{link.replace(/^https?:\/\//, "")} <ExternalLink /></a>
          <BotaoAcao classe="secundario pequeno" acao={compartilhar}><Share2 /> Compartilhar</BotaoAcao>
        </div>
        <p>
          Entrega {reais(loja.taxa_centavos)}
          {loja.minimo_centavos > 0 && `, pedido mínimo ${reais(loja.minimo_centavos)}`}.{" "}
          <button className="ligacao" onClick={() => setConfigurando(true)}>Alterar</button>
        </p>
      </section>

      {!produtos.length && <Vazio titulo="Seu catálogo está vazio">Adicione o primeiro produto para a loja aparecer.</Vazio>}
      {categorias.map((categoria) => (
        <section key={categoria} className="grupo">
          <h2>{categoria}</h2>
          <ul className="linhas">
            {produtos.filter((p) => p.categoria === categoria).map((p) => (
              <li key={p.id} className="linha produto-gestao">
                <button onClick={() => setEditando(p)} aria-label={`Editar ${p.nome}`}>
                  <Foto caminho={p.foto} />
                  <span><b>{p.nome}</b><small>{reais(p.preco_centavos)}</small></span>
                </button>
                <button
                  className="chave mini"
                  role="switch"
                  aria-checked={p.disponivel}
                  aria-label={`${p.nome} disponível`}
                  onClick={() => alternarProduto(p)}
                >
                  <small>{p.disponivel ? "Disponível" : "Em falta"}</small>
                  <i />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <button className="botao principal flutuante" onClick={() => setEditando("novo")}><Plus /> Novo produto</button>

      {editando && (
        <FormProduto
          loja={perfil.id}
          produto={editando === "novo" ? null : editando}
          categorias={categorias}
          aoFechar={() => setEditando(null)}
          aoSalvar={(recado) => {
            setEditando(null);
            mostrar({ titulo: recado });
            void carregar();
          }}
        />
      )}
      {configurando && (
        <Janela titulo="Dados do catálogo" aoFechar={() => setConfigurando(false)}>
          <FormLoja
            perfil={perfil}
            loja={loja}
            aoSalvar={(nova) => {
              setLoja(nova);
              setConfigurando(false);
              mostrar({ titulo: "Catálogo atualizado" });
            }}
          />
        </Janela>
      )}
    </>
  );
}

function FormLoja(props: { perfil: Perfil; loja: Loja | null; aoSalvar: (l: Loja) => void }) {
  const { loja, perfil } = props;
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const slug = paraSlug(texto("slug"));
    const taxa = paraCentavos(texto("taxa"));
    const minimo = texto("minimo") ? paraCentavos(texto("minimo")) : 0;
    if (slug.length < 3) return setErro("O endereço do link precisa de pelo menos 3 letras ou números.");
    if (taxa === null) return setErro("Digite a taxa de entrega, por exemplo 8,00. Se for grátis, use 0.");
    if (minimo === null) return setErro("Digite o pedido mínimo, por exemplo 20,00.");
    const linha = {
      slug,
      categoria: texto("categoria"),
      descricao: texto("descricao") || null,
      taxa_centavos: taxa,
      minimo_centavos: minimo,
    };
    setErro("");
    setOcupado(true);
    const tabela = supabase.from("lojas");
    const { data, error } = await (loja
      ? tabela.update(linha).eq("id", perfil.id)
      : tabela.insert({ ...linha, id: perfil.id })
    )
      .select()
      .single();
    setOcupado(false);
    if (error) setErro(mensagemDeErro(error));
    else props.aoSalvar(data as Loja);
  }

  return (
    <form onSubmit={salvar}>
      <Campo rotulo="Endereço do link" dica={`${window.location.host}/loja/seu-nome. ${loja ? "Se mudar, o link antigo para de funcionar." : ""}`}>
        {(id) => <input id={id} name="slug" defaultValue={loja?.slug ?? paraSlug(perfil.nome)} maxLength={40} required />}
      </Campo>
      <Campo rotulo="Tipo de loja">
        {(id) => (
          <select id={id} name="categoria" defaultValue={loja?.categoria ?? CATEGORIAS[0]}>
            {CATEGORIAS.map((c) => <option key={c}>{c}</option>)}
          </select>
        )}
      </Campo>
      <Campo rotulo="Descrição curta">
        {(id) => <input id={id} name="descricao" defaultValue={loja?.descricao ?? ""} maxLength={160} />}
      </Campo>
      <div className="lado-a-lado">
        <Campo rotulo="Taxa de entrega" dica="Vai inteira para o entregador.">
          {(id) => (
            <input id={id} name="taxa" inputMode="decimal" placeholder="0,00" required
              defaultValue={loja ? editavel(loja.taxa_centavos) : ""} />
          )}
        </Campo>
        <Campo rotulo="Pedido mínimo">
          {(id) => (
            <input id={id} name="minimo" inputMode="decimal" placeholder="Sem mínimo"
              defaultValue={loja?.minimo_centavos ? editavel(loja.minimo_centavos) : ""} />
          )}
        </Campo>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao principal" disabled={ocupado}>{loja ? "Salvar alterações" : "Criar catálogo"}</button>
    </form>
  );
}

function FormProduto(props: {
  loja: string;
  produto: Produto | null;
  categorias: string[];
  aoFechar: () => void;
  aoSalvar: (recado: string) => void;
}) {
  const { produto } = props;
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [excluindo, setExcluindo] = useState(false);

  useEffect(() => {
    if (!arquivo) return;
    const url = URL.createObjectURL(arquivo);
    setPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [arquivo]);

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const preco = paraCentavos(texto("preco"));
    if (!preco) return setErro("Digite o preço, por exemplo 24,90.");
    setErro("");
    setOcupado(true);
    let enviada: string | null = null;
    try {
      if (arquivo) enviada = await enviarFoto(props.loja, arquivo);
      const linha = {
        nome: texto("nome"),
        descricao: texto("descricao") || null,
        categoria: texto("categoria"),
        preco_centavos: preco,
        foto: enviada ?? produto?.foto ?? null,
      };
      const tabela = supabase.from("produtos");
      const { error } = await (produto
        ? tabela.update(linha).eq("id", produto.id)
        : tabela.insert({ ...linha, loja_id: props.loja }));
      if (error) throw new Error(mensagemDeErro(error));
      if (enviada && produto?.foto) void apagarFoto(produto.foto);
      props.aoSalvar(produto ? "Produto atualizado" : "Produto adicionado");
    } catch (falha) {
      if (enviada) void apagarFoto(enviada);
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  async function excluir() {
    const { error } = await supabase.from("produtos").delete().eq("id", produto!.id);
    if (error) return setErro(mensagemDeErro(error));
    if (produto!.foto) void apagarFoto(produto!.foto);
    props.aoSalvar("Produto excluído");
  }

  return (
    <Janela titulo={produto ? "Editar produto" : "Novo produto"} aoFechar={props.aoFechar}>
      <form onSubmit={salvar}>
        <label className="escolher-foto">
          {previa ? <span className="foto"><img src={previa} alt="" /></span> : <Foto caminho={produto?.foto ?? null} />}
          <span>{previa || produto?.foto ? "Trocar foto" : "Adicionar foto"}</span>
          <input type="file" accept="image/*" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
        </label>
        <Campo rotulo="Nome">
          {(id) => <input id={id} name="nome" defaultValue={produto?.nome} minLength={2} maxLength={80} required />}
        </Campo>
        <Campo rotulo="Descrição">
          {(id) => <textarea id={id} name="descricao" rows={2} defaultValue={produto?.descricao ?? ""} maxLength={300} />}
        </Campo>
        <div className="lado-a-lado">
          <Campo rotulo="Preço">
            {(id) => (
              <input id={id} name="preco" inputMode="decimal" placeholder="0,00" required
                defaultValue={produto ? editavel(produto.preco_centavos) : ""} />
            )}
          </Campo>
          <Campo rotulo="Seção do cardápio">
            {(id) => (
              <>
                <input id={id} name="categoria" list="secoes" placeholder="Ex.: Bebidas" minLength={2} maxLength={40} required
                  defaultValue={produto?.categoria ?? props.categorias.at(-1)} />
                <datalist id="secoes">{props.categorias.map((c) => <option key={c} value={c} />)}</datalist>
              </>
            )}
          </Campo>
        </div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button className="botao principal" disabled={ocupado}>{ocupado ? "Salvando..." : "Salvar produto"}</button>
          {produto && !excluindo && (
            <button type="button" className="botao texto" onClick={() => setExcluindo(true)}>Excluir produto</button>
          )}
          {excluindo && <BotaoAcao classe="perigo" acao={excluir}>Confirmar exclusão</BotaoAcao>}
        </div>
      </form>
    </Janela>
  );
}
