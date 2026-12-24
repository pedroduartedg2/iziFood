import { useState } from "react";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { CampoDinheiro, EditorOpcoes, Escolha, lerLinhas, novaLinha } from "../componentes/Campos";
import { Formulario } from "../componentes/Formulario";
import { EscolherFoto } from "../componentes/Foto";
import { paraCentavos } from "../lib/formato";
import { apagarFoto, enviarFoto } from "../lib/foto";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Produto } from "../lib/tipos";
import { useLargo } from "../lib/useLargo";

const SECOES = ["Lanches", "Pizzas", "Pratos", "Porções", "Doces", "Bebidas"];

export function FormProduto(props: {
  loja: string;
  produto: Produto | null;
  secoes: string[];
  aoFechar: () => void;
  /** outro: a pessoa quer cadastrar mais um em seguida. */
  aoSalvar: (recado: string, outro?: boolean) => void;
}) {
  const { produto } = props;
  const [secao, setSecao] = useState(produto?.categoria ?? props.secoes.at(-1) ?? "");
  const [preco, setPreco] = useState<"um" | "tamanho">(produto?.tamanhos.length ? "tamanho" : "um");
  const [tamanhos, setTamanhos] = useState(() => (produto?.tamanhos ?? []).map(novaLinha));
  const [adicionais, setAdicionais] = useState(() => (produto?.adicionais ?? []).map(novaLinha));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const largo = useLargo();
  const sugestoes = [...new Set([...props.secoes, ...SECOES])].slice(0, 8);

  async function salvar(dados: FormData, botao: string) {
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    setErro("");
    let enviada: string | null = null;
    try {
      const listaTamanhos = preco === "tamanho" ? lerLinhas(tamanhos) : [];
      const listaAdicionais = lerLinhas(adicionais);
      if (preco === "tamanho" && !listaTamanhos.length) throw new Error("Coloque pelo menos um tamanho, com o preço dele.");
      const valor = listaTamanhos.length ? Math.min(...listaTamanhos.map((t) => t.preco_centavos)) : paraCentavos(texto("preco"));
      if (!valor) throw new Error("O preço precisa ser maior que zero.");
      setOcupado(true);
      if (arquivo) enviada = await enviarFoto(props.loja, arquivo);
      const linha = {
        nome: texto("nome"),
        descricao: texto("descricao") || null,
        categoria: secao.trim(),
        preco_centavos: valor,
        foto: enviada ?? produto?.foto ?? null,
        tamanhos: listaTamanhos,
        adicionais: listaAdicionais,
      };
      const tabela = supabase.from("produtos");
      const { error } = await (produto
        ? tabela.update(linha).eq("id", produto.id)
        : tabela.insert({ ...linha, loja_id: props.loja }));
      if (error) throw new Error(mensagemDeErro(error));
      if (enviada && produto?.foto) void apagarFoto(produto.foto);
      props.aoSalvar(produto ? "Produto atualizado" : "Produto adicionado", botao === "outro");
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

  const oQueE = (
    <>
      <EscolherFoto atual={produto?.foto ?? null} arquivo={arquivo} aoEscolher={setArquivo} nome="foto" />
      <Campo rotulo="Nome">
        {(id) => <input id={id} name="nome" defaultValue={produto?.nome} minLength={2} maxLength={80} autoComplete="off" placeholder="Ex.: X-Burger" required />}
      </Campo>
      <Campo rotulo="Descrição (opcional)">
        {(id) => <textarea id={id} name="descricao" rows={2} defaultValue={produto?.descricao ?? ""} maxLength={300} placeholder="Ex.: pão, carne, queijo e salada" />}
      </Campo>
      <Campo rotulo="Seção do cardápio">
        {(id) => (
          <>
            <div className="pilulas">
              {sugestoes.map((s) => (
                <button key={s} type="button" aria-pressed={secao === s} onClick={() => setSecao(s)}>{s}</button>
              ))}
            </div>
            <input id={id} value={secao} onChange={(e) => setSecao(e.target.value)} minLength={2} maxLength={40} required
              placeholder="Toque numa opção ou escreva" />
          </>
        )}
      </Campo>
    </>
  );
  const quantoCusta = (
    <>
      <Escolha rotulo="Preço" valor={preco} opcoes={[["um", "Um preço só"], ["tamanho", "Muda com o tamanho"]]}
        aoMudar={(novo) => {
          setPreco(novo);
          if (novo === "tamanho" && !tamanhos.length) setTamanhos([novaLinha(), novaLinha()]);
        }} />
      {preco === "um" ? <CampoDinheiro rotulo="Valor" nome="preco" inicial={produto?.preco_centavos} /> : (
        <div className="campo">
          <span>Tamanhos</span>
          <EditorOpcoes linhas={tamanhos} aoMudar={setTamanhos} exemplo="Ex.: Grande" botao="Tamanho" />
          <small>O cliente escolhe um. É o preço final de cada tamanho.</small>
        </div>
      )}
      <details open={adicionais.length > 0 || undefined}>
        <summary>Adicionais (opcional)</summary>
        <p>O cliente pode somar quantos quiser.</p>
        <EditorOpcoes linhas={adicionais} aoMudar={setAdicionais} exemplo="Ex.: Bacon" botao="Adicional" />
      </details>
    </>
  );
  const final = (
    <>
      <button className="botao principal" disabled={ocupado}>{ocupado ? "Salvando..." : "Salvar produto"}</button>
      {!produto && <button className="botao secundario" value="outro" disabled={ocupado}>Salvar e adicionar outro</button>}
      {produto && !excluindo && (
        <button type="button" className="botao texto" onClick={() => setExcluindo(true)}>Excluir produto</button>
      )}
      {excluindo && <BotaoAcao classe="perigo" acao={excluir}>Excluir de vez</BotaoAcao>}
    </>
  );

  return (
    <Janela titulo={produto ? "Editar produto" : "Novo produto"} aoFechar={props.aoFechar}>
      {produto ? (
        <Formulario fixo erro={erro} ocupado={ocupado} final={final} aoEnviar={salvar}>{oQueE}{quantoCusta}</Formulario>
      ) : (
        <Formulario fixo erro={erro} ocupado={ocupado} final={final} aoEnviar={salvar} juntas={largo}
          etapas={[
            { chave: "que", titulo: "O que é?", conteudo: oQueE },
            { chave: "preco", titulo: "Quanto custa?", conteudo: quantoCusta },
          ]} />
      )}
    </Janela>
  );
}
