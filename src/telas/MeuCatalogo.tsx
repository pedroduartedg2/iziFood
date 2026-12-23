import { Plus, Share2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { BotaoAcao, Campo, Carregando, Vazio } from "../componentes/Base";
import { CampoDinheiro } from "../componentes/Campos";
import { Foto } from "../componentes/Foto";
import { paraCentavos, reais } from "../lib/formato";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Acesso, Loja, Perfil, Produto } from "../lib/tipos";
import { criarLoja } from "../lib/unidades";
import { type Catalogo, linkDaLoja } from "../lib/useCatalogo";
import { CATEGORIAS } from "./Ajustes";
import { FormProduto } from "./FormProduto";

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
  const [editando, setEditando] = useState<Produto | "novo" | null>(null);

  if (loja === undefined) {
    return falhou ? (
      <Vazio titulo="Não deu para abrir o catálogo">
        <button className="botao secundario" onClick={recarregar}>Tentar de novo</button>
      </Vazio>
    ) : <Carregando />;
  }
  if (loja === null && papel !== "dono") return <Vazio titulo="Catálogo em preparo">O dono da loja ainda vai criar.</Vazio>;
  if (loja === null) return <CriarCatalogo perfil={perfil} aoCriar={setLoja} />;

  const secoes = [...new Set(produtos.map((p) => p.categoria))];

  async function alternarProduto(p: Produto) {
    const { error } = await supabase.from("produtos").update({ disponivel: !p.disponivel }).eq("id", p.id);
    if (error) return mostrar({ titulo: mensagemDeErro(error), erro: true });
    setProdutos((lista) => lista.map((x) => (x.id === p.id ? { ...x, disponivel: !p.disponivel } : x)));
  }

  return (
    <>
      <section className="grupo">
        <div className="titulo-acao">
          <h2>Produtos</h2>
          {podeEditar && (
            <button className="botao principal pequeno" onClick={() => setEditando("novo")}><Plus /> Novo produto</button>
          )}
        </div>
        {!produtos.length && <Vazio titulo="Nenhum produto ainda">Comece pelo que você mais vende.</Vazio>}
        {secoes.map((secao) => (
          <div key={secao} className="grupo">
            {secoes.length > 1 && <h3>{secao}</h3>}
            <ul className="linhas grade">
              {produtos.filter((p) => p.categoria === secao).map((p) => (
                <li key={p.id} className="linha produto-gestao">
                  <button disabled={!podeEditar} onClick={() => setEditando(p)} aria-label={`Editar ${p.nome}`}>
                    <Foto caminho={p.foto} />
                    <span>
                      <b>{p.nome}</b>
                      <small>{p.tamanhos.length > 1 && "a partir de "}{reais(p.preco_centavos)}</small>
                    </span>
                  </button>
                  <button className="chave mini" role="switch" aria-checked={p.disponivel}
                    aria-label={`${p.nome} disponível`} onClick={() => alternarProduto(p)}>
                    <small>{p.disponivel ? "À venda" : "Em falta"}</small>
                    <i />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      {editando && (
        <FormProduto
          loja={perfil.id}
          produto={editando === "novo" ? null : editando}
          secoes={secoes}
          aoFechar={() => setEditando(null)}
          aoSalvar={(recado) => {
            setEditando(null);
            mostrar({ titulo: recado });
            void recarregar();
          }}
        />
      )}
    </>
  );
}

/** Só o indispensável. Link, Pix, horário e bairros já vêm com um padrão e ficam nos ajustes. */
function CriarCatalogo({ perfil, aoCriar }: { perfil: Perfil; aoCriar: (l: Loja) => void }) {
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function criar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const taxa = paraCentavos(String(dados.get("taxa")));
    if (taxa === null) return setErro("Digite a taxa, por exemplo 8,00. Se for grátis, use 0.");
    setErro("");
    setOcupado(true);
    try {
      aoCriar(await criarLoja(perfil, { categoria: String(dados.get("categoria")), taxa_centavos: taxa }));
      return;
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  return (
    <section className="cartao">
      <h1>Crie seu catálogo</h1>
      <p>Você ganha um link para divulgar, e os pedidos caem direto aqui.</p>
      <form onSubmit={criar}>
        <Campo rotulo="Tipo de loja">
          {(id) => <select id={id} name="categoria">{CATEGORIAS.map((c) => <option key={c}>{c}</option>)}</select>}
        </Campo>
        <CampoDinheiro rotulo="Taxa de entrega" nome="taxa" dica="Vai inteira para o entregador. Dá para mudar por bairro depois." />
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="botao principal" disabled={ocupado}>Criar catálogo</button>
      </form>
    </section>
  );
}
