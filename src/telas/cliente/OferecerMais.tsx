import { Plus } from "lucide-react";
import { useState } from "react";
import { Janela } from "../../componentes/Base";
import { EscolherProduto } from "../../componentes/EscolherProduto";
import { Foto } from "../../componentes/Foto";
import { Quantidade } from "../../componentes/Quantidade";
import type { ItemSacola } from "../../lib/aparelho";
import { reais } from "../../lib/formato";
import { itemDireto, mesmoItem, somarItem } from "../../lib/preco";
import type { Cardapio } from "../../lib/tipos";

/** Mais alguns itens antes do endereço. Fechar de qualquer jeito segue com o pedido. */
export function OferecerMais(props: {
  titulo: string;
  produtos: Cardapio["produtos"];
  itens: ItemSacola[];
  mudarItens: (itens: ItemSacola[]) => void;
  aoSeguir: () => void;
}) {
  const { produtos, itens, mudarItens } = props;
  const [escolhido, setEscolhido] = useState<Cardapio["produtos"][number] | null>(null);
  const quantos = (id: string) => itens.reduce((soma, i) => soma + (i.produto_id === id ? i.quantidade : 0), 0);
  const pegou = produtos.some((p) => quantos(p.id));
  return (
    <Janela titulo={props.titulo} aoFechar={props.aoSeguir}>
      <ul className="oferta">
        {produtos.map((p) => {
          const direto = itemDireto(p);
          const linha = direto && itens.find((i) => mesmoItem(i, direto));
          const total = quantos(p.id);
          return (
            <li key={p.id}>
              <Foto caminho={p.foto} />
              <div>
                <b>{p.nome}</b>
                <span>{p.tamanhos.length > 1 && <small>a partir de </small>}{reais(p.preco_centavos)}</span>
                {!direto && total > 0 && <em>{total} na sacola</em>}
              </div>
              {linha ? (
                <Quantidade valor={linha.quantidade} minimo={0} nome={p.nome} lixeira
                  aoMudar={(quantidade) => mudarItens(itens.flatMap((i) => (i !== linha ? [i] : quantidade ? [{ ...i, quantidade }] : [])))} />
              ) : (
                <button type="button" className="icone mais" aria-label={`Adicionar ${p.nome}`}
                  onClick={() => (direto ? mudarItens(somarItem(itens, direto)) : setEscolhido(p))}><Plus /></button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="acoes">
        <button type="button" className={`botao ${pegou ? "principal" : "secundario"}`} onClick={props.aoSeguir}>{pegou ? "Continuar" : "Não, obrigado"}</button>
      </div>
      {escolhido && (
        <EscolherProduto produto={escolhido} aoFechar={() => setEscolhido(null)}
          aoAdicionar={(novo) => { mudarItens(somarItem(itens, novo)); setEscolhido(null); }} />
      )}
    </Janela>
  );
}
