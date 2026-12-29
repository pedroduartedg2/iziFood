import { type ReactNode, useState } from "react";
import { acha } from "../lib/texto";
import type { Produto } from "../lib/tipos";

/** Marcar itens do cardápio numa ordem. */
export function EscolherItens(props: {
  produtos: Produto[];
  escolhidos: string[];
  aoMudar: (ids: string[]) => void;
  maximo: number;
  /** Um atalho antes da lista. */
  children?: ReactNode;
}) {
  const { produtos, escolhidos, aoMudar, maximo } = props;
  const [busca, setBusca] = useState("");
  const secoes = [...new Set(produtos.map((p) => p.categoria))];
  const achados = produtos.filter((p) => !busca.trim() || acha(busca, `${p.nome} ${p.categoria}`));
  return (
    <fieldset className="campo escolher-destaques">
      <legend>Quais itens? ({escolhidos.length} de {maximo})</legend>
      <small>{escolhidos.length ? "Aparecem na ordem dos números. Para mudar a ordem, desmarque e marque de novo." : "Aparecem na ordem em que você marcar."}</small>
      {props.children}
      {produtos.length > 12 && (
        <input type="search" autoComplete="off" enterKeyHint="search" aria-label="Buscar item" placeholder="Buscar item" value={busca}
          onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
      )}
      {secoes.filter((s) => achados.some((p) => p.categoria === s)).map((s) => (
        <div key={s}>
          <b>{s}</b>
          {achados.filter((p) => p.categoria === s).map((p) => {
            const lugar = escolhidos.indexOf(p.id) + 1;
            return (
              <label key={p.id} className="marcar">
                <input type="checkbox" checked={lugar > 0} disabled={!lugar && escolhidos.length >= maximo}
                  onChange={(e) => aoMudar(e.target.checked ? [...escolhidos, p.id] : escolhidos.filter((x) => x !== p.id))} />
                <span>{p.nome}{!p.disponivel && <small> (em falta)</small>}</span>
                {lugar > 0 && <em aria-hidden>{lugar}</em>}
              </label>
            );
          })}
        </div>
      ))}
      {!achados.length && <small>Nenhum item com "{busca.trim()}".</small>}
    </fieldset>
  );
}
