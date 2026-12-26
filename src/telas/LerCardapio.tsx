import { Camera, ImagePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Janela } from "../componentes/Base";
import { EntradaDinheiro } from "../componentes/Campos";
import { Galeria } from "../componentes/Galeria";
import { editavel, paraCentavos } from "../lib/formato";
import { fotoParaLer } from "../lib/foto";
import { miniDaPronta, sugerirFotos } from "../lib/galeria";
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
  /** Da galeria. Acompanha o nome até a pessoa mexer nela. */
  foto: string | null;
  mexeuNaFoto: boolean;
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

const fotoPara = (nome: string, secao: string) => sugerirFotos(nome, secao, true)[0]?.caminho ?? null;
const semNome = (l: Linha) => l.nome.trim().length < 2;
const semPreco = (valor: string) => !paraCentavos(valor);
const igual = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const contar = (n: number) => (n === 1 ? "1 item" : `${n} itens`);

/** A loja manda a foto do cardápio, confere o que foi lido e salva tudo de uma vez. */
export function LerCardapio({ loja, produtos, aoFechar, aoSalvar }: {
  loja: string;
  produtos: Produto[];
  aoFechar: () => void;
  aoSalvar: (quantos: number, semFoto: number) => void;
}) {
  const [fotos, setFotos] = useState<{ arquivo: File; url: string }[]>([]);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [trocandoFoto, setTrocandoFoto] = useState<Linha | null>(null);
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
          ...x, chave, repetido, entra: !repetido, foto: fotoPara(x.nome, x.categoria), mexeuNaFoto: false,
          precos: tamanhos.length ? tamanhos.map((t) => ({ nome: t.nome, valor: editavel(t.preco_centavos) })) : [{ nome: null, valor: preco_centavos === null ? "" : editavel(preco_centavos) }],
        };
      }));
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  const entram = (linhas ?? []).filter((l) => l.entra);
  const incompletas = entram.filter((l) => semNome(l) || l.precos.some((p) => semPreco(p.valor)));
  const nomes = entram.map((l) => igual(l.nome));

  /** Leva ao campo, já com o teclado aberto. Sem animação: em lista comprida, o iPhone desiste no meio. */
  function mostrarFalta() {
    const campo = document.querySelector<HTMLInputElement>(`#lido-${incompletas[0]!.chave} [aria-invalid=true]`);
    campo?.scrollIntoView({ block: "center" });
    campo?.focus({ preventScroll: true });
  }

  async function salvar() {
    setErro("");
    setOcupado(true);
    try {
      const p_itens = entram.map((l) => {
        const precos = l.precos.map((p) => ({ nome: p.nome, preco_centavos: paraCentavos(p.valor)! }));
        return {
          nome: l.nome.trim(), descricao: l.descricao, categoria: l.categoria, adicionais: l.adicionais, foto: l.foto,
          preco_centavos: Math.min(...precos.map((p) => p.preco_centavos)), tamanhos: precos[0]!.nome === null ? [] : precos,
        };
      });
      aoSalvar(await chamar<number>("adicionar_produtos", { p_empresa_id: loja, p_itens }), entram.filter((l) => !l.foto).length);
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
    <Janela segura={ocupado || Boolean(linhas) || fotos.length > 0} titulo={linhas ? "Confira os itens" : "Cardápio por foto"} aoFechar={aoFechar}>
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
          <p>{linhas.some((l) => l.foto) ? "Já coloquei fotos ilustrativas nos itens que reconheci. Toque na foto para trocar." : "Toque no quadrinho para pôr uma foto da galeria."}</p>
          {secoes.map((secao) => (
            <fieldset key={secao} className="lidos">
              <legend>{secao}</legend>
              {linhas.filter((l) => l.categoria === secao).map((l) => (
                <div key={l.chave} id={`lido-${l.chave}`} className={l.entra ? undefined : "fora"}>
                  <input type="checkbox" checked={l.entra} aria-label={`Adicionar ${l.nome}`} onChange={(e) => trocar(l.chave, { entra: e.target.checked })} />
                  <button type="button" disabled={!l.entra || ocupado} aria-label={`${l.foto ? "Trocar" : "Escolher"} a foto de ${l.nome}`} onClick={() => setTrocandoFoto(l)}>
                    <span className="foto">{l.foto ? <img src={miniDaPronta(l.foto)} alt="" loading="lazy" /> : <ImagePlus aria-hidden />}</span>
                    <small>{l.foto ? "Trocar" : "Pôr foto"}</small>
                  </button>
                  <div>
                    <input value={l.nome} maxLength={80} aria-label="Nome do item" aria-invalid={l.entra && semNome(l)} disabled={!l.entra} onChange={(e) => trocar(l.chave, { nome: e.target.value, ...(!l.mexeuNaFoto && { foto: fotoPara(e.target.value, l.categoria) }) })} />
                    {l.precos.map((p, i) => (
                      <label key={i}>
                        {p.nome && <span>{p.nome}</span>}
                        <EntradaDinheiro value={p.valor} disabled={!l.entra} aria-invalid={l.entra && semPreco(p.valor)} aria-label={`Preço de ${[l.nome, p.nome].filter(Boolean).join(", ")}`}
                          aoMudar={(valor) => trocar(l.chave, { precos: l.precos.map((x, n) => (n === i ? { ...x, valor } : x)) })} />
                      </label>
                    ))}
                    {l.entra && (semNome(l) || l.precos.some((p) => semPreco(p.valor))) && (
                      <small className="falta">{semNome(l) ? "Falta o nome." : "Falta o preço."} Preencha ou desmarque o item.</small>
                    )}
                    {l.descricao && <small>{l.descricao}</small>}
                    {l.adicionais.length > 0 && <small>Adicionais: {l.adicionais.map((a) => a.nome).join(", ")}</small>}
                    {l.repetido ? <small className="aviso">Já está no seu catálogo.</small> : l.duvida && <small className="aviso">Estava difícil de ler. Confira.</small>}
                    {l.entra && !semNome(l) && nomes.filter((n) => n === igual(l.nome)).length > 1 && <small className="aviso">Tem outro item com este nome na lista. Confira.</small>}
                  </div>
                </div>
              ))}
            </fieldset>
          ))}
          <div className="adicionar">
            {erro && <p className="erro" role="alert">{erro}</p>}
            {incompletas.length > 0 ? (
              <button className="botao principal" onClick={mostrarFalta}>
                {incompletas.length === 1 ? "Falta completar 1 item" : `Falta completar ${incompletas.length} itens`}
              </button>
            ) : (
              <button className="botao principal" disabled={!entram.length || ocupado} onClick={salvar}>
                {ocupado ? "Salvando..." : entram.length ? `Adicionar ${contar(entram.length)}` : "Marque pelo menos um item"}
              </button>
            )}
          </div>
        </div>
      )}
      {trocandoFoto && (
        <Galeria nome={trocandoFoto.nome} secao={trocandoFoto.categoria} atual={trocandoFoto.foto} aoFechar={() => setTrocandoFoto(null)}
          aoEscolher={(foto) => { trocar(trocandoFoto.chave, { foto, mexeuNaFoto: true }); setTrocandoFoto(null); }}
          aoTirar={() => { trocar(trocandoFoto.chave, { foto: null, mexeuNaFoto: true }); setTrocandoFoto(null); }} />
      )}
    </Janela>
  );
}
