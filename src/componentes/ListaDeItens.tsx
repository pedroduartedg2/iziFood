import { type ReactNode } from "react";
import type { ItemSacola } from "../lib/aparelho";
import { reais } from "../lib/formato";
import { descreverOpcoes, nomeDoItem, precoDoItem } from "../lib/preco";
import type { Produto } from "../lib/tipos";
import { Quantidade } from "./Quantidade";

export function ListaDeItens(props: {
  produtos: Omit<Produto, "disponivel">[];
  itens: ItemSacola[];
  mudarItens: (itens: ItemSacola[]) => void;
  extra?: (item: ItemSacola, nome: string, mudar: (parte: Partial<ItemSacola>) => void) => ReactNode;
}) {
  const { itens, mudarItens } = props;
  const produtos = new Map(props.produtos.map((p) => [p.id, p]));
  return (
    <ul className="itens-sacola">
      {itens.map((item, indice) => {
        const produto = produtos.get(item.produto_id);
        if (!produto) return null;
        const nome = nomeDoItem(produto, item);
        const detalhes = [descreverOpcoes(item), props.extra ? "" : item.observacao].filter(Boolean).join(". ");
        const mudar = (parte: Partial<ItemSacola>) => mudarItens(itens.map((x, i) => (i === indice ? { ...x, ...parte } : x)));
        return (
          <li key={indice}>
            <div>
              <b>{nome}</b>
              {detalhes && <small>{detalhes}</small>}
              <span>{reais((precoDoItem(produto, item) ?? 0) * item.quantidade)}</span>
              {props.extra?.(item, nome, mudar)}
            </div>
            <Quantidade valor={item.quantidade} minimo={0} nome={nome} lixeira
              aoMudar={(quantidade) => (quantidade ? mudar({ quantidade }) : mudarItens(itens.filter((_, i) => i !== indice)))} />
          </li>
        );
      })}
    </ul>
  );
}
