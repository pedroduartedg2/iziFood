import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { chaveCidade, type CidadePerto, cidadesPerto } from "../lib/cidades";
import { editavel, paraCentavos } from "../lib/formato";
import type { CidadeAtendida } from "../lib/tipos";
import { EditorOpcoes, EntradaDinheiro, lerLinhas, type LinhaOpcao, novaLinha } from "./Campos";
import { Pesquisavel } from "./Pesquisavel";

export interface LinhaCidade {
  id: number;
  cidade: string;
  uf: string;
  preco: string;
  /** null: a mesma taxa para a cidade toda. */
  bairros: LinhaOpcao[] | null;
}

let proxima = 0;
export const linhasDeCidade = (cidades: CidadeAtendida[]): LinhaCidade[] =>
  cidades.map((c) => ({
    id: ++proxima, cidade: c.cidade, uf: c.uf,
    preco: c.bairros?.length ? "" : editavel(c.preco_centavos),
    bairros: c.bairros?.length ? c.bairros.map(novaLinha) : null,
  }));

/** Converte as linhas digitadas. Ignora linhas em branco e lança erro com o que falta. */
export const lerCidades = (linhas: LinhaCidade[]): CidadeAtendida[] =>
  linhas.filter((l) => l.cidade || l.preco.trim() || l.bairros).map((l) => {
    if (!l.cidade) throw new Error("Escolha a cidade que falta na lista.");
    if (l.bairros) {
      const bairros = lerLinhas(l.bairros);
      if (!bairros.length) throw new Error(`Adicione pelo menos um bairro de ${l.cidade}.`);
      return { cidade: l.cidade, uf: l.uf, preco_centavos: Math.min(...bairros.map((b) => b.preco_centavos)), bairros };
    }
    const preco = paraCentavos(l.preco);
    if (preco === null) throw new Error(`Digite a taxa para ${l.cidade}. Se for grátis, use 0.`);
    return { cidade: l.cidade, uf: l.uf, preco_centavos: preco };
  });

/** Cidades vizinhas onde a loja também entrega. A lista já vem da mais perto para a mais longe. */
export function EditorCidades(props: {
  local: { cidade: string; uf: string };
  linhas: LinhaCidade[];
  aoMudar: (linhas: LinhaCidade[]) => void;
}) {
  const { linhas, aoMudar, local: { cidade, uf } } = props;
  const [perto, setPerto] = useState<CidadePerto[] | null>(null);
  useEffect(() => {
    cidadesPerto(cidade, uf).then(setPerto, () => setPerto([]));
  }, [cidade, uf]);

  const trocar = (id: number, parte: Partial<LinhaCidade>) => aoMudar(linhas.map((l) => (l.id === id ? { ...l, ...parte } : l)));
  const chave = (l: LinhaCidade) => (l.cidade ? chaveCidade(l.cidade, l.uf) : "");

  return (
    <div className="editor-opcoes">
      {linhas.map((l, i) => {
        const valor = chave(l);
        const usadas = linhas.filter((x) => x !== l).map(chave);
        const opcoes = (perto ?? []).filter((c) => !usadas.includes(c.chave))
          .map((c) => ({ valor: c.chave, nome: `${c.cidade} - ${c.uf}`, detalhe: `${Math.max(1, Math.round(c.km))} km` }));
        // A cidade já salva aparece mesmo antes de a lista chegar.
        if (valor && !opcoes.some((o) => o.valor === valor)) opcoes.unshift({ valor, nome: `${l.cidade} - ${l.uf}`, detalhe: "" });
        return (
          <section key={l.id} className="cidade-atendida" aria-label={l.cidade || undefined}>
            <div>
              <Pesquisavel id={`cidade-${l.id}`} rotulo={`Cidade ${i + 1}`} valor={valor} opcoes={opcoes}
                vazio={perto ? "Escolha" : "Carregando..."} aoEscolher={(nova) => {
                  const achada = perto?.find((c) => c.chave === nova);
                  if (achada) trocar(l.id, { cidade: achada.cidade, uf: achada.uf, bairros: null }); // os bairros eram da outra
                }} />
              {!l.bairros && <EntradaDinheiro aria-label={`Taxa ${i + 1}`} value={l.preco} aoMudar={(preco) => trocar(l.id, { preco })} />}
              <button type="button" className="icone" aria-label={`Remover ${l.cidade || `cidade ${i + 1}`}`}
                onClick={() => aoMudar(linhas.filter((x) => x.id !== l.id))}><X /></button>
            </div>
            {l.bairros && (
              <EditorOpcoes linhas={l.bairros} aoMudar={(bairros) => trocar(l.id, { bairros })} exemplo="Ex.: Centro" botao="Bairro" />
            )}
            {l.cidade && (
              <button type="button" className="botao texto pequeno"
                onClick={() => trocar(l.id, { bairros: l.bairros ? null : [novaLinha()] })}>
                {l.bairros ? "Usar uma taxa só" : "Cobrar por bairro"}
              </button>
            )}
          </section>
        );
      })}
      {linhas.length < 30 && (
        <button type="button" className="botao secundario pequeno"
          onClick={() => aoMudar([...linhas, { id: ++proxima, cidade: "", uf: "", preco: "", bairros: null }])}>
          <Plus /> Cidade
        </button>
      )}
    </div>
  );
}
