import { type FormEvent, useEffect, useState } from "react";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { EditorOpcoes, EntradaDinheiro, lerLinhas, novaLinha } from "../componentes/Campos";
import { Foto } from "../componentes/Foto";
import { editavel, paraCentavos } from "../lib/formato";
import { apagarFoto, enviarFoto } from "../lib/foto";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Produto } from "../lib/tipos";

const SECOES = ["Lanches", "Pizzas", "Pratos", "Porções", "Doces", "Bebidas"];

export function FormProduto(props: {
  loja: string;
  produto: Produto | null;
  secoes: string[];
  aoFechar: () => void;
  aoSalvar: (recado: string) => void;
}) {
  const { produto } = props;
  const [secao, setSecao] = useState(produto?.categoria ?? props.secoes.at(-1) ?? "");
  const [tamanhos, setTamanhos] = useState(() => (produto?.tamanhos ?? []).map(novaLinha));
  const [adicionais, setAdicionais] = useState(() => (produto?.adicionais ?? []).map(novaLinha));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const sugestoes = [...new Set([...props.secoes, ...SECOES])].slice(0, 8);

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
    setErro("");
    let enviada: string | null = null;
    try {
      const listaTamanhos = lerLinhas(tamanhos);
      const listaAdicionais = lerLinhas(adicionais);
      const preco = listaTamanhos.length
        ? Math.min(...listaTamanhos.map((t) => t.preco_centavos))
        : paraCentavos(texto("preco"));
      if (!preco) throw new Error("Digite o preço, por exemplo 24,90.");
      if (secao.trim().length < 2) throw new Error("Escolha em qual seção do cardápio ele fica.");
      setOcupado(true);
      if (arquivo) enviada = await enviarFoto(props.loja, arquivo);
      const linha = {
        nome: texto("nome"),
        descricao: texto("descricao") || null,
        categoria: secao.trim(),
        preco_centavos: preco,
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
        {!tamanhos.length && (
          <Campo rotulo="Preço">
            {(id) => (
              <EntradaDinheiro id={id} name="preco" required
                defaultValue={produto ? editavel(produto.preco_centavos) : ""} />
            )}
          </Campo>
        )}
        <Campo rotulo="Seção do cardápio">
          {(id) => (
            <>
              <input id={id} value={secao} onChange={(e) => setSecao(e.target.value)} maxLength={40} required
                placeholder="Toque numa opção ou escreva" />
              <div className="pilulas">
                {sugestoes.map((s) => (
                  <button key={s} type="button" aria-pressed={secao === s} onClick={() => setSecao(s)}>{s}</button>
                ))}
              </div>
            </>
          )}
        </Campo>
        <Campo rotulo="Descrição (opcional)">
          {(id) => <textarea id={id} name="descricao" rows={2} defaultValue={produto?.descricao ?? ""} maxLength={300} />}
        </Campo>
        <details open={tamanhos.length > 0 || undefined}>
          <summary>Tamanhos</summary>
          <p>O cliente escolhe um. O preço de cada tamanho é o preço final.</p>
          <EditorOpcoes linhas={tamanhos} aoMudar={setTamanhos} exemplo="Ex.: Grande" botao="Tamanho" />
        </details>
        <details open={adicionais.length > 0 || undefined}>
          <summary>Adicionais</summary>
          <p>O cliente pode somar quantos quiser.</p>
          <EditorOpcoes linhas={adicionais} aoMudar={setAdicionais} exemplo="Ex.: Bacon" botao="Adicional" />
        </details>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button className="botao principal" disabled={ocupado}>{ocupado ? "Salvando..." : "Salvar produto"}</button>
          {produto && !excluindo && (
            <button type="button" className="botao texto" onClick={() => setExcluindo(true)}>Excluir produto</button>
          )}
          {excluindo && <BotaoAcao classe="perigo" acao={excluir}>Excluir de vez</BotaoAcao>}
        </div>
      </form>
    </Janela>
  );
}
