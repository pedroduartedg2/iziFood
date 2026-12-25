import { X } from "lucide-react";
import { useState } from "react";
import { editavel, paraCentavos, reais } from "../lib/formato";
import type { ParteCombo, Produto } from "../lib/tipos";
import { Campo } from "./Base";
import { EntradaDinheiro } from "./Campos";
import { Foto } from "./Foto";
import { Pesquisavel } from "./Pesquisavel";

interface Parte {
  chave: number;
  nome: string;
  /** valor: o produto e o tamanho. */
  opcoes: { valor: string; preco: string }[];
}

let proxima = 0;
const juntar = (id: string, tamanho: string | null) => `${id}|${tamanho ?? ""}`;

export const abrirPartes = (combo: ParteCombo[]): Parte[] => combo.map((p) => ({
  chave: ++proxima,
  nome: p.nome,
  opcoes: p.opcoes.map((o) => ({
    valor: juntar(o.produto_id, o.tamanho), preco: o.preco_centavos ? editavel(o.preco_centavos) : "",
  })),
}));

/** Tudo que pode entrar num combo. Com tamanhos, cada um é uma opção. */
const vendaveis = (produtos: Produto[]) => produtos.filter((p) => !p.combo.length).flatMap((p) =>
  (p.tamanhos.length ? p.tamanhos : [{ nome: null, preco_centavos: p.preco_centavos }]).map((t) => ({
    valor: juntar(p.id, t.nome),
    nome: [p.nome, t.nome].filter(Boolean).join(" "),
    foto: p.foto,
    secao: p.categoria,
    preco: t.preco_centavos,
    detalhe: p.disponivel ? reais(t.preco_centavos) : `${reais(t.preco_centavos)}, em falta`,
  })));

/** Lança erro com o que falta. Produto que saiu do catálogo sai do combo. */
export function lerPartes(partes: Parte[], produtos: Produto[]): ParteCombo[] {
  const existe = new Map(vendaveis(produtos).map((v) => [v.valor, v]));
  const lidas = partes.map((p) => ({
    nome: p.nome.trim() || existe.get(p.opcoes[0]?.valor ?? "")?.secao || "Item",
    opcoes: p.opcoes.filter((o) => existe.has(o.valor)).map((o) => {
      const [produto_id, tamanho] = [o.valor.slice(0, 36), o.valor.slice(37)];
      const preco = o.preco.trim() ? paraCentavos(o.preco) : 0;
      if (preco === null) throw new Error(`Confira quanto "${existe.get(o.valor)!.nome}" soma no preço.`);
      return { produto_id, tamanho: tamanho || null, preco_centavos: preco };
    }),
  })).filter((p) => p.opcoes.length);
  if (!lidas.length || (lidas.length === 1 && lidas[0]!.opcoes.length === 1)) throw new Error("Coloque pelo menos dois itens no combo.");
  return lidas;
}

/** Quanto sairia comprar a primeira opção de cada parte, fora do combo. */
export function somaSeparada(partes: Parte[], produtos: Produto[]) {
  const preco = new Map(vendaveis(produtos).map((v) => [v.valor, v.preco]));
  return partes.reduce((soma, p) => soma + (preco.get(p.opcoes[0]?.valor ?? "") ?? 0), 0);
}

export function EditorCombo(props: { produtos: Produto[]; partes: Parte[]; aoMudar: (partes: Parte[]) => void }) {
  const { partes, aoMudar } = props;
  const [abertas, setAbertas] = useState<number[]>([]);
  const lista = vendaveis(props.produtos);
  const porValor = new Map(lista.map((v) => [v.valor, v]));
  const trocar = (chave: number, parte: Partial<Parte>) =>
    aoMudar(partes.map((p) => (p.chave === chave ? { ...p, ...parte } : p)));

  return (
    <div className="editor-combo">
      {partes.map((p, i) => {
        const varias = p.opcoes.length > 1;
        return (
          <fieldset key={p.chave}>
            <legend>{varias ? `Item ${i + 1}: o cliente escolhe um` : `Item ${i + 1}`}</legend>
            {varias && (
              <input aria-label={`Nome da escolha do item ${i + 1}`} placeholder="Nome da escolha. Ex.: Bebida" value={p.nome} maxLength={40}
                onChange={(e) => trocar(p.chave, { nome: e.target.value })} />
            )}
            {p.opcoes.map((o) => {
              const v = porValor.get(o.valor);
              const nome = v?.nome ?? "Saiu do catálogo";
              const mudar = (opcoes: Parte["opcoes"]) =>
                opcoes.length ? trocar(p.chave, { opcoes }) : aoMudar(partes.filter((x) => x.chave !== p.chave));
              return (
                <div key={o.valor} className={varias ? "com-preco" : ""}>
                  <Foto caminho={v?.foto ?? null} />
                  <b>{nome}</b>
                  {varias && (
                    <EntradaDinheiro aria-label={`Quanto ${nome} soma no preço`} value={o.preco}
                      aoMudar={(preco) => mudar(p.opcoes.map((x) => (x === o ? { ...x, preco } : x)))} />
                  )}
                  <button type="button" className="icone" aria-label={`Tirar ${nome}`}
                    onClick={() => mudar(p.opcoes.filter((x) => x !== o))}><X /></button>
                </div>
              );
            })}
            {varias && <small>O valor ao lado soma no preço do combo. Em branco, não muda.</small>}
            {varias || abertas.includes(p.chave) ? (
              <Pesquisavel id={`opcao-${p.chave}`} rotulo={`Outra opção para o item ${i + 1}`} valor="" vazio="Adicionar outra opção"
                opcoes={lista.filter((v) => !p.opcoes.some((o) => o.valor === v.valor))}
                aoEscolher={(valor) => trocar(p.chave, { opcoes: [...p.opcoes, { valor, preco: "" }] })} />
            ) : (
              <button type="button" className="ligacao" onClick={() => setAbertas([...abertas, p.chave])}>Deixar o cliente escolher</button>
            )}
          </fieldset>
        );
      })}
      {partes.length < 12 && (
        <Campo rotulo={partes.length ? "Mais um item" : "Primeiro item"}>
          {(id) => (
            <Pesquisavel id={id} valor="" vazio="Escolha um produto do catálogo" opcoes={lista}
              aoEscolher={(valor) => aoMudar([...partes, { chave: ++proxima, nome: "", opcoes: [{ valor, preco: "" }] }])} />
          )}
        </Campo>
      )}
    </div>
  );
}
