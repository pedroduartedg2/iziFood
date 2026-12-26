import { Camera, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Janela } from "../componentes/Base";
import { EntradaDinheiro } from "../componentes/Campos";
import { editavel, paraCentavos } from "../lib/formato";
import { fotoParaLer } from "../lib/foto";
import { chamar, chamarFuncao } from "../lib/supabase";
import type { Opcao, Produto } from "../lib/tipos";

/** O que a função ler-cardapio devolve. Sem preço: não deu para ler. */
export interface ItemLido extends Pick<Produto, "nome" | "descricao" | "categoria" | "adicionais"> {
  preco_centavos: number | null;
  tamanhos: Opcao[];
  duvida: boolean;
}
interface Linha extends Omit<ItemLido, "preco_centavos" | "tamanhos"> {
  chave: number;
  entra: boolean;
  repetido: boolean;
  /** Um preço sem nome, ou um por tamanho. */
  precos: { nome: string | null; valor: string }[];
}

const MAX_FOTOS = 4;
let ligado: Promise<boolean> | undefined;
/** Só depois de a chave da IA estar no servidor. Pergunta uma vez por visita. */
export function useLeitura(podeEditar: boolean) {
  const [sim, setSim] = useState(false);
  useEffect(() => {
    if (!podeEditar) return;
    ligado ??= chamarFuncao<{ ligado: boolean }>("ler-cardapio", { acao: "status" }).then((r) => r.ligado, () => false);
    void ligado.then(setSim);
  }, [podeEditar]);
  return podeEditar && sim;
}

const igual = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const contar = (n: number) => (n === 1 ? "1 item" : `${n} itens`);

/** A loja manda a foto do cardápio, confere o que foi lido e salva tudo de uma vez. */
export function LerCardapio({ loja, produtos, aoFechar, aoSalvar }: {
  loja: string;
  produtos: Produto[];
  aoFechar: () => void;
  aoSalvar: (quantos: number) => void;
}) {
  const [fotos, setFotos] = useState<{ arquivo: File; url: string }[]>([]);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  function escolher(arquivos: FileList | null) {
    setErro("");
    const novas = [...(arquivos ?? [])].slice(0, MAX_FOTOS - fotos.length).map((arquivo) => ({ arquivo, url: URL.createObjectURL(arquivo) }));
    setFotos([...fotos, ...novas]);
  }

  async function ler() {
    setErro("");
    setOcupado(true);
    try {
      const prontas = [];
      for (const f of fotos) prontas.push(await fotoParaLer(f.arquivo)); // uma por vez: várias juntas travam celular simples
      const { itens } = await chamarFuncao<{ itens: ItemLido[] }>("ler-cardapio", { empresa: loja, fotos: prontas });
      const jaTem = new Set(produtos.map((p) => igual(p.nome)));
      setLinhas(itens.map(({ preco_centavos, tamanhos, ...x }, chave) => {
        const repetido = jaTem.has(igual(x.nome));
        return {
          ...x, chave, repetido, entra: !repetido,
          precos: tamanhos.length ? tamanhos.map((t) => ({ nome: t.nome, valor: editavel(t.preco_centavos) })) : [{ nome: null, valor: preco_centavos === null ? "" : editavel(preco_centavos) }],
        };
      }));
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  const entram = (linhas ?? []).filter((l) => l.entra);
  const incompletas = entram.filter((l) => l.nome.trim().length < 2 || l.precos.some((p) => !paraCentavos(p.valor)));

  async function salvar() {
    const falta = incompletas[0];
    if (falta) {
      setErro(falta.nome.trim().length < 2 ? "Falta o nome de um item." : `Falta o preço de "${falta.nome}".`);
      document.getElementById(`lido-${falta.chave}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    setErro("");
    setOcupado(true);
    try {
      const p_itens = entram.map((l) => {
        const precos = l.precos.map((p) => ({ nome: p.nome, preco_centavos: paraCentavos(p.valor)! }));
        return {
          nome: l.nome.trim(), descricao: l.descricao, categoria: l.categoria, adicionais: l.adicionais,
          preco_centavos: Math.min(...precos.map((p) => p.preco_centavos)), tamanhos: precos[0]!.nome === null ? [] : precos,
        };
      });
      aoSalvar(await chamar<number>("adicionar_produtos", { p_empresa_id: loja, p_itens }));
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  function trocar(chave: number, parte: Partial<Linha>) {
    setErro("");
    setLinhas((antes) => antes!.map((l) => (l.chave === chave ? { ...l, ...parte } : l)));
  }
  const secoes = [...new Set((linhas ?? []).map((l) => l.categoria))];

  return (
    <Janela titulo={linhas ? "Confira os itens" : "Cardápio por foto"} aoFechar={aoFechar}>
      {!linhas ? (
        <div className="ler-cardapio">
          <p>Fotografe seu cardápio e o app monta os itens. Você confere tudo antes de salvar.</p>
          {fotos.length > 0 && (
            <ul className="fotos-lidas">
              {fotos.map((f, i) => (
                <li key={f.url}>
                  <img src={f.url} alt={`Foto ${i + 1}`} />
                  {!ocupado && <button type="button" className="icone" aria-label={`Tirar a foto ${i + 1}`} onClick={() => setFotos(fotos.filter((x) => x !== f))}><X /></button>}
                </li>
              ))}
            </ul>
          )}
          {!ocupado && fotos.length < MAX_FOTOS && (
            <label className="escolher-foto">
              <span className="foto"><Camera aria-hidden /></span>
              <span>{fotos.length ? "Mais uma foto" : "Escolher fotos"}</span>
              <input type="file" accept="image/*" multiple onChange={(e) => { escolher(e.target.files); e.target.value = ""; }} />
            </label>
          )}
          <small>Até {MAX_FOTOS} fotos por vez. De perto, com luz e sem reflexo, a leitura sai melhor.</small>
          {ocupado && <p className="faixa" role="status"><span><b>Lendo seu cardápio...</b> Costuma levar até um minuto. Deixe esta tela aberta.</span></p>}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao principal" disabled={!fotos.length || ocupado} onClick={ler}>{ocupado ? "Lendo..." : "Ler cardápio"}</button>
        </div>
      ) : (
        <div className="ler-cardapio">
          <p>Achei {contar(linhas.length)}. A leitura pode errar: <b>confira os preços</b>. Desmarque o que não quer.</p>
          {secoes.map((secao) => (
            <fieldset key={secao} className="lidos">
              <legend>{secao}</legend>
              {linhas.filter((l) => l.categoria === secao).map((l) => (
                <div key={l.chave} id={`lido-${l.chave}`} className={l.entra ? undefined : "fora"}>
                  <input type="checkbox" checked={l.entra} aria-label={`Adicionar ${l.nome}`} onChange={(e) => trocar(l.chave, { entra: e.target.checked })} />
                  <div>
                    <input value={l.nome} maxLength={80} aria-label="Nome do item" disabled={!l.entra} onChange={(e) => trocar(l.chave, { nome: e.target.value })} />
                    {l.precos.map((p, i) => (
                      <label key={i}>
                        {p.nome && <span>{p.nome}</span>}
                        <EntradaDinheiro value={p.valor} disabled={!l.entra} aria-label={`Preço de ${[l.nome, p.nome].filter(Boolean).join(", ")}`}
                          aoMudar={(valor) => trocar(l.chave, { precos: l.precos.map((x, n) => (n === i ? { ...x, valor } : x)) })} />
                      </label>
                    ))}
                    {l.descricao && <small>{l.descricao}</small>}
                    {l.adicionais.length > 0 && <small>Adicionais: {l.adicionais.map((a) => a.nome).join(", ")}</small>}
                    {l.repetido ? <small className="aviso">Já está no seu catálogo.</small> : l.duvida && <small className="aviso">Estava difícil de ler. Confira.</small>}
                  </div>
                </div>
              ))}
            </fieldset>
          ))}
          <div className="adicionar">
            {erro && <p className="erro" role="alert">{erro}</p>}
            <button className="botao principal" disabled={!entram.length || ocupado} onClick={salvar}>
              {ocupado ? "Salvando..." : entram.length ? `Adicionar ${contar(entram.length)}` : "Marque pelo menos um item"}
            </button>
          </div>
        </div>
      )}
    </Janela>
  );
}
