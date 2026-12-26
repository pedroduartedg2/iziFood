import { useState } from "react";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { CampoDinheiro, EditorOpcoes, Escolha, lerLinhas, novaLinha } from "../componentes/Campos";
import { abrirPartes, EditorCombo, lerPartes, somaSeparada } from "../componentes/EditorCombo";
import { Formulario } from "../componentes/Formulario";
import { EscolherFoto } from "../componentes/Foto";
import { FotosQueCombinam, Galeria } from "../componentes/Galeria";
import { BotaoMelhorar } from "../componentes/MelhorarFoto";
import { paraCentavos, reais } from "../lib/formato";
import { apagarFoto, enviarFoto } from "../lib/foto";
import { ehPronta } from "../lib/galeria";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Produto } from "../lib/tipos";
import { useLargo } from "../lib/useLargo";

const SECOES = ["Lanches", "Pizzas", "Pratos", "Porções", "Doces", "Bebidas"];

export function FormProduto(props: {
  loja: string;
  produto: Produto | null;
  secoes: string[];
  /** Do catálogo, para montar o combo. */
  produtos: Produto[];
  /** Novo combo. Na edição, quem diz é o próprio produto. */
  combo?: boolean;
  aoFechar: () => void;
  /** outro: a pessoa quer cadastrar mais um em seguida. */
  aoSalvar: (recado: string, outro?: boolean) => void;
}) {
  const { produto } = props;
  const combo = props.combo || Boolean(produto?.combo.length);
  const [partes, setPartes] = useState(() => abrirPartes(produto?.combo ?? []));
  const [valorCombo, setValorCombo] = useState(produto?.preco_centavos ?? 0);
  const [secao, setSecao] = useState(produto?.categoria ?? (combo ? "Combos" : props.secoes.at(-1) ?? ""));
  const [preco, setPreco] = useState<"um" | "tamanho">(produto?.tamanhos.length ? "tamanho" : "um");
  const [tamanhos, setTamanhos] = useState(() => (produto?.tamanhos ?? []).map(novaLinha));
  const [adicionais, setAdicionais] = useState(() => (produto?.adicionais ?? []).map(novaLinha));
  const [nome, setNome] = useState(produto?.nome ?? "");
  const [arquivo, setArquivo] = useState<File | null>(null);
  /** A que está salva ou uma da galeria. Quem envia um arquivo troca por ele. */
  const [foto, setFoto] = useState(produto?.foto ?? null);
  const [galeria, setGaleria] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const largo = useLargo();
  const sugestoes = [...new Set([...(combo ? ["Combos"] : []), ...props.secoes, ...SECOES])].slice(0, 8);

  function conferirPartes() {
    try {
      lerPartes(partes, props.produtos);
    } catch (falha) {
      return (falha as Error).message;
    }
  }

  async function salvar(dados: FormData, botao: string) {
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    setErro("");
    let enviada: string | null = null;
    try {
      const listaTamanhos = preco === "tamanho" ? lerLinhas(tamanhos) : [];
      const listaAdicionais = lerLinhas(adicionais);
      const listaPartes = combo ? lerPartes(partes, props.produtos) : [];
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
        foto: enviada ?? foto,
        tamanhos: listaTamanhos,
        adicionais: listaAdicionais,
        combo: listaPartes,
      };
      const tabela = supabase.from("produtos");
      const { error } = await (produto
        ? tabela.update(linha).eq("id", produto.id)
        : tabela.insert({ ...linha, loja_id: props.loja }));
      if (error) throw new Error(mensagemDeErro(error));
      if (produto?.foto && produto.foto !== linha.foto) void apagarFoto(produto.foto);
      props.aoSalvar(`${combo ? "Combo" : "Produto"} ${produto ? "atualizado" : "adicionado"}`, botao === "outro");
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
    props.aoSalvar(combo ? "Combo excluído" : "Produto excluído");
  }

  /** Desmarcar a da galeria volta para a que o item já tinha. */
  function usarPronta(caminho: string | null) {
    setArquivo(null);
    setFoto(caminho ?? (ehPronta(produto?.foto) ? null : produto?.foto ?? null));
  }

  const oQueE = (
    <>
      <Campo rotulo="Nome">
        {(id) => <input id={id} name="nome" value={nome} onChange={(e) => setNome(e.target.value)} minLength={2} maxLength={80} autoComplete="off" placeholder={combo ? "Ex.: Combo X-Salada" : "Ex.: X-Burger"} required />}
      </Campo>
      <div className="campo">
        <EscolherFoto atual={foto} arquivo={arquivo} aoEscolher={setArquivo} nome="foto" />
        <BotaoMelhorar loja={props.loja} arquivo={arquivo} salva={foto} aoTrocar={setArquivo} />
        <FotosQueCombinam nome={nome} secao={secao} atual={arquivo ? null : foto} aoEscolher={usarPronta} aoAbrir={() => setGaleria(true)} />
      </div>
      <Campo rotulo="Descrição (opcional)">
        {(id) => <textarea id={id} name="descricao" rows={2} defaultValue={produto?.descricao ?? ""} maxLength={300} placeholder={combo ? "Ex.: lanche, batata e bebida" : "Ex.: pão, carne, queijo e salada"} />}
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
  const separado = somaSeparada(partes, props.produtos);
  const quantoCusta = (
    <>
      {combo ? (
        <CampoDinheiro rotulo="Valor do combo" nome="preco" inicial={produto?.preco_centavos} aoMudar={(v) => setValorCombo(paraCentavos(v) ?? 0)}
          dica={!separado ? undefined : `Separado sai ${reais(separado)}.${valorCombo > 0 && valorCombo < separado ? ` O cliente economiza ${reais(separado - valorCombo)}.` : ""}`} />
      ) : <Escolha rotulo="Preço" valor={preco} opcoes={[["um", "Um preço só"], ["tamanho", "Muda com o tamanho"]]}
        aoMudar={(novo) => {
          setPreco(novo);
          if (novo === "tamanho" && !tamanhos.length) setTamanhos([novaLinha(), novaLinha()]);
        }} />}
      {combo ? null : preco === "um" ? <CampoDinheiro rotulo="Valor" nome="preco" inicial={produto?.preco_centavos} /> : (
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
  const oQueVem = combo && <EditorCombo produtos={props.produtos} partes={partes} aoMudar={setPartes} />;
  const final = (
    <>
      <button className="botao principal" disabled={ocupado}>{ocupado ? "Salvando..." : combo ? "Salvar combo" : "Salvar produto"}</button>
      {!produto && <button className="botao secundario" value="outro" disabled={ocupado}>Salvar e adicionar outro</button>}
      {produto && !excluindo && (
        <button type="button" className="botao texto" onClick={() => setExcluindo(true)}>Excluir {combo ? "combo" : "produto"}</button>
      )}
      {excluindo && <BotaoAcao classe="perigo" acao={excluir}>Excluir de vez</BotaoAcao>}
    </>
  );

  return (
    <Janela titulo={`${produto ? "Editar" : "Novo"} ${combo ? "combo" : "produto"}`} aoFechar={props.aoFechar}>
      {produto ? (
        <Formulario fixo erro={erro} ocupado={ocupado} final={final} aoEnviar={salvar}>{oQueE}{oQueVem}{quantoCusta}</Formulario>
      ) : (
        <Formulario fixo erro={erro} ocupado={ocupado} final={final} aoEnviar={salvar} juntas={largo}
          etapas={[
            { chave: "que", titulo: "O que é?", conteudo: oQueE },
            ...(combo ? [{ chave: "itens", titulo: "O que vem no combo?", conteudo: oQueVem, conferir: conferirPartes }] : []),
            { chave: "preco", titulo: "Quanto custa?", conteudo: quantoCusta },
          ]} />
      )}
      {galeria && (
        <Galeria nome={nome} secao={secao} atual={arquivo ? null : foto} aoFechar={() => setGaleria(false)} aoEscolher={(caminho) => {
          usarPronta(caminho);
          setGaleria(false);
        }} />
      )}
    </Janela>
  );
}
