import { Trash2 } from "lucide-react";
import { useState } from "react";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { EntradaDinheiro, Escolha } from "../componentes/Campos";
import { Formulario } from "../componentes/Formulario";
import { paraCentavos, reais } from "../lib/formato";
import { apagarFoto } from "../lib/foto";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Loja, Produto } from "../lib/tipos";

/** O endereço da chamada leva o código de cada item, e não cabem todos de uma vez. */
const POR_VEZ = 50;
const JUNTOS = 6;
const LIMITE = 1_000_000;

async function emPartes<T>(lista: T[], tamanho: number, fazer: (parte: T[]) => Promise<void>) {
  for (let i = 0; i < lista.length; i += tamanho) await fazer(lista.slice(i, i + tamanho));
}

export const quantosItens = (n: number) => (n === 1 ? "1 item" : `${n} itens`);
const lista = (nomes: string[]) => (nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0]);

/** Combos que ficam no cardápio, mas perdem todas as opções de alguma parte. */
const combosQueParam = (saem: Produto[], produtos: Produto[]) => {
  const fora = new Set(saem.map((p) => p.id));
  return produtos.filter((p) => !fora.has(p.id) && p.combo.some((parte) =>
    parte.opcoes.some((o) => fora.has(o.produto_id)) && parte.opcoes.every((o) => fora.has(o.produto_id) || !produtos.some((x) => x.id === o.produto_id))));
};

interface Props {
  itens: Produto[];
  produtos: Produto[];
  aoFechar: () => void;
  aoSalvar: (recado: string) => void;
}

export function JanelaExcluirVarios({ itens, produtos, aoFechar, aoSalvar, recarregar }: Props & { recarregar: () => Promise<void> }) {
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const combos = combosQueParam(itens, produtos);

  async function excluir() {
    setErro("");
    setOcupado(true);
    try {
      await emPartes(itens, POR_VEZ, async (parte) => {
        const { error } = await supabase.from("produtos").delete().in("id", parte.map((p) => p.id));
        if (error) throw new Error(mensagemDeErro(error));
        const usadas = new Set(produtos.filter((p) => !itens.includes(p)).map((p) => p.foto));
        for (const p of parte) if (p.foto && !usadas.has(p.foto)) void apagarFoto(p.foto);
      });
      aoSalvar(itens.length === 1 ? "1 item excluído" : `${itens.length} itens excluídos`);
    } catch (falha) {
      // Os que já saíram somem da lista, e o botão passa a contar só os que faltam.
      await recarregar();
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Janela titulo={`Excluir ${quantosItens(itens.length)}?`} aoFechar={aoFechar}>
      <div className="varios">
        <ul className="nomes">{itens.map((p) => <li key={p.id}>{p.nome}</li>)}</ul>
        <p>{itens.length === 1 ? "Ele sai" : "Eles saem"} do cardápio agora, e não dá para desfazer. Os pedidos já feitos não mudam.</p>
        {combos.length > 0 && (
          <p className="observacao">{lista(combos.map((c) => c.nome))} {combos.length === 1 ? "fica sem item e para" : "ficam sem item e param"} de vender.</p>
        )}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <BotaoAcao classe="perigo" acao={excluir}><Trash2 aria-hidden /> Excluir {quantosItens(itens.length)}</BotaoAcao>
          <button className="botao texto" disabled={ocupado} onClick={aoFechar}>Voltar</button>
        </div>
      </div>
    </Janela>
  );
}

type Mudanca = "secao" | "preco" | "venda";

export function JanelaEditarVarios({ itens: escolhidos, produtos, loja, secoes, aoFechar, aoSalvar }: Props & { loja: Loja; secoes: string[] }) {
  // Os de quando a janela abriu: se a internet cair no meio, tentar de novo não aumenta o preço duas vezes.
  const [itens] = useState(escolhidos);
  const [muda, setMuda] = useState<Mudanca>("secao");
  const [secao, setSecao] = useState("");
  const [sentido, setSentido] = useState<"mais" | "menos">("mais");
  const [medida, setMedida] = useState<"porcento" | "reais">("porcento");
  const [quanto, setQuanto] = useState("");
  const [venda, setVenda] = useState<"sim" | "nao">("nao");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const numero = medida === "porcento" ? Number(quanto.replace(",", ".")) : paraCentavos(quanto) ?? 0;
  const vale = Number.isFinite(numero) && numero > 0;
  /** Por cento arredonda de 10 em 10 centavos, para não sobrar preço quebrado. */
  const novo = (centavos: number) => {
    const sinal = sentido === "mais" ? 1 : -1;
    return medida === "porcento" ? Math.round((centavos * (100 + sinal * numero)) / 1000) * 10 : centavos + sinal * numero;
  };
  const comPreco = (p: Produto) => {
    const tamanhos = p.tamanhos.map((t) => ({ ...t, preco_centavos: novo(t.preco_centavos) }));
    return { tamanhos, preco_centavos: tamanhos.length ? Math.min(...tamanhos.map((t) => t.preco_centavos)) : novo(p.preco_centavos) };
  };
  const precos = (p: Produto) => (p.tamanhos.length ? p.tamanhos.map((t) => t.preco_centavos) : [p.preco_centavos]);
  const impossivel = vale && itens.find((p) => precos(p).some((c) => novo(c) < 1 || novo(c) > LIMITE));
  const perdeMeio = muda === "secao" && secao.trim() && !loja.meio_secoes.includes(secao.trim())
    && itens.some((p) => !p.combo.length && loja.meio_secoes.includes(p.categoria));
  const combos = muda === "venda" && venda === "nao" ? combosQueParam(itens, produtos).filter((c) => c.disponivel) : [];

  async function salvar() {
    setErro("");
    if (muda === "preco" && !vale) return setErro("Digite quanto o preço muda.");
    if (muda === "preco" && impossivel) {
      return setErro(sentido === "menos" ? `${impossivel.nome} ficaria sem preço. Use um valor menor.` : `${impossivel.nome} passaria de ${reais(LIMITE)}.`);
    }
    setOcupado(true);
    try {
      const tabela = () => supabase.from("produtos");
      if (muda === "preco") {
        await emPartes(itens, JUNTOS, async (parte) => {
          const respostas = await Promise.all(parte.map((p) => tabela().update(comPreco(p)).eq("id", p.id)));
          const falha = respostas.find((r) => r.error)?.error;
          if (falha) throw new Error(mensagemDeErro(falha));
        });
      } else {
        await emPartes(itens, POR_VEZ, async (parte) => {
          const { error } = await tabela().update(muda === "secao" ? { categoria: secao.trim() } : { disponivel: venda === "sim" }).in("id", parte.map((p) => p.id));
          if (error) throw new Error(mensagemDeErro(error));
        });
      }
      aoSalvar(itens.length === 1 ? "1 item atualizado" : `${itens.length} itens atualizados`);
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Janela titulo={`Editar ${quantosItens(itens.length)}`} aoFechar={aoFechar}>
      <Formulario fixo erro={erro} ocupado={ocupado} botao={`Salvar em ${quantosItens(itens.length)}`} aoEnviar={salvar}>
        <Escolha rotulo="O que você quer mudar?" valor={muda} aoMudar={(m) => { setMuda(m); setErro(""); }}
          opcoes={[["secao", "Seção"], ["preco", "Preço"], ["venda", "Em falta"]]} />
        {muda === "secao" && (
          <Campo rotulo="Mover para qual seção?">
            {(id) => (
              <>
                <div className="pilulas">
                  {secoes.map((s) => <button key={s} type="button" aria-pressed={secao === s} onClick={() => setSecao(s)}>{s}</button>)}
                </div>
                <input id={id} value={secao} onChange={(e) => setSecao(e.target.value)} minLength={2} maxLength={40} required
                  autoComplete="off" placeholder="Toque numa seção ou escreva outra" />
              </>
            )}
          </Campo>
        )}
        {perdeMeio && <p className="observacao">Fora da seção de pizzas, estes itens deixam de aceitar meio a meio.</p>}
        {muda === "preco" && (
          <>
            <Escolha rotulo="O preço vai" valor={sentido} aoMudar={setSentido} opcoes={[["mais", "Aumentar"], ["menos", "Diminuir"]]} />
            <Escolha rotulo="Em" valor={medida} aoMudar={(m) => { setMedida(m); setQuanto(""); }} opcoes={[["porcento", "Por cento (%)"], ["reais", "Reais (R$)"]]} />
            <Campo rotulo="Quanto?" dica={medida === "porcento" ? "O preço novo é arredondado de 10 em 10 centavos." : undefined}>
              {(id) => (medida === "porcento"
                ? <input key="p" id={id} inputMode="decimal" autoComplete="off" pattern="\d{1,3}([.,]\d{1,2})?" required placeholder="Ex.: 10" value={quanto} onChange={(e) => setQuanto(e.target.value)} />
                : <EntradaDinheiro key="r" id={id} required aoMudar={setQuanto} />)}
            </Campo>
            {vale && !impossivel && (
              <div className="previa-precos">
                <b>Como fica</b>
                <ul>
                  {itens.map((p) => {
                    const de = Math.min(...precos(p));
                    return <li key={p.id}><span>{p.nome}</span><small><s>{reais(de)}</s> <b>{reais(novo(de))}</b></small></li>;
                  })}
                </ul>
                <small>{itens.some((p) => p.tamanhos.length > 1) && "Todos os tamanhos mudam junto. "}Os adicionais continuam com o mesmo preço.</small>
              </div>
            )}
          </>
        )}
        {muda === "venda" && (
          <Escolha rotulo="Marcar todos como" valor={venda} aoMudar={setVenda} opcoes={[["nao", "Em falta"], ["sim", "À venda"]]} />
        )}
        {combos.length > 0 && (
          <p className="observacao">{lista(combos.map((c) => c.nome))} {combos.length === 1 ? "fica sem item e para" : "ficam sem item e param"} de vender até {itens.length === 1 ? "ele voltar" : "eles voltarem"}.</p>
        )}
      </Formulario>
    </Janela>
  );
}
