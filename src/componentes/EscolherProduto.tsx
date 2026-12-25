import { useState } from "react";
import type { ItemSacola } from "../lib/aparelho";
import { reais } from "../lib/formato";
import { precoDoItem } from "../lib/preco";
import type { Produto } from "../lib/tipos";
import { Janela } from "./Base";
import { Foto } from "./Foto";
import { Quantidade } from "./Quantidade";

export function EscolherProduto(props: {
  produto: Omit<Produto, "disponivel">;
  /** Por que não dá para pedir agora. */
  aviso?: string;
  bloqueado?: boolean;
  aoFechar: () => void;
  aoAdicionar: (i: ItemSacola) => void;
}) {
  const { produto, aviso, bloqueado } = props;
  const [quantidade, setQuantidade] = useState(1);
  const [observacao, setObservacao] = useState("");
  // Com um tamanho só não há o que escolher.
  const [tamanho, setTamanho] = useState(produto.tamanhos.length === 1 ? produto.tamanhos[0]!.nome : null);
  const [marcados, setMarcados] = useState<string[]>([]);
  // Na ordem do cardápio, para "Bacon, Borda" e "Borda, Bacon" serem o mesmo item.
  const adicionais = produto.adicionais.map((a) => a.nome).filter((n) => marcados.includes(n));
  const partes = produto.partes ?? [];
  const [escolhas, setEscolhas] = useState(() => partes.map((p) => (p.opcoes.length === 1 ? p.opcoes[0]!.nome : "")));
  const preco = precoDoItem(produto, { tamanho, adicionais, escolhas });
  const falta = partes.find((_, i) => !escolhas[i]);
  const fixos = partes.filter((p) => p.opcoes.length === 1).map((p) => p.opcoes[0]!.nome);
  const separado = partes.reduce((soma, p, i) => soma + (p.opcoes.find((o) => o.nome === escolhas[i])?.separado ?? 0), 0);
  const extras = produto.adicionais.reduce((soma, a) => soma + (adicionais.includes(a.nome) ? a.preco_centavos : 0), 0);
  const economia = !falta && preco !== null ? separado + extras - preco : 0;

  return (
    <Janela titulo={produto.nome} aoFechar={props.aoFechar}>
      <div className="escolher">
        {produto.foto && <Foto caminho={produto.foto} />}
        {produto.descricao && <p>{produto.descricao}</p>}
        {produto.tamanhos.length > 1 && (
          <fieldset className="opcoes">
            <legend>Escolha o tamanho</legend>
            {produto.tamanhos.map((t) => (
              <label key={t.nome}>
                <input type="radio" name="tamanho" checked={tamanho === t.nome} onChange={() => setTamanho(t.nome)} />
                <span>{t.nome}</span><b>{reais(t.preco_centavos)}</b>
              </label>
            ))}
          </fieldset>
        )}
        {fixos.length > 0 && <p><b>Vem com:</b> {fixos.join(", ")}</p>}
        {partes.map((parte, i) => parte.opcoes.length > 1 && (
          <fieldset key={i} className="opcoes">
            <legend>Escolha um: {parte.nome}</legend>
            {parte.opcoes.map((o) => (
              <label key={o.nome}>
                <input type="radio" name={`parte-${i}`} checked={escolhas[i] === o.nome}
                  onChange={() => setEscolhas(escolhas.map((x, n) => (n === i ? o.nome : x)))} />
                <span>{o.nome}</span>{o.preco_centavos > 0 && <b>+ {reais(o.preco_centavos)}</b>}
              </label>
            ))}
          </fieldset>
        ))}
        {economia > 0 && <p className="economia">Você economiza {reais(economia)} levando o combo.</p>}
        {produto.adicionais.length > 0 && (
          <fieldset className="opcoes">
            <legend>Quer adicionar algo?</legend>
            {produto.adicionais.map((a) => (
              <label key={a.nome}>
                <input type="checkbox" checked={marcados.includes(a.nome)}
                  onChange={(e) => setMarcados(e.target.checked ? [...marcados, a.nome] : marcados.filter((n) => n !== a.nome))} />
                <span>{a.nome}</span><b>{a.preco_centavos ? `+ ${reais(a.preco_centavos)}` : "Grátis"}</b>
              </label>
            ))}
          </fieldset>
        )}
        <label className="campo">
          <span>Alguma observação?</span>
          <input value={observacao} maxLength={140} placeholder="Ex.: sem cebola" onChange={(e) => setObservacao(e.target.value)} />
        </label>
        {aviso && <p className="faixa">{aviso}</p>}
      </div>
      <div className="adicionar">
        <Quantidade valor={quantidade} minimo={1} nome={produto.nome} aoMudar={setQuantidade} />
        <button className="botao principal" disabled={bloqueado || preco === null}
          onClick={() => props.aoAdicionar({ produto_id: produto.id, quantidade, observacao: observacao.trim(), tamanho, adicionais, ...(partes.length && { escolhas }) })}>
          {bloqueado ? "Loja fechada" : falta ? `Escolha: ${falta.nome}` : preco === null ? "Escolha o tamanho" : <>Adicionar <b>{reais(preco * quantidade)}</b></>}
        </button>
      </div>
    </Janela>
  );
}
