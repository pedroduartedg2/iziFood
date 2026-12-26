import { useId, useState } from "react";
import { reais } from "../lib/formato";
import { dividem, nomeDoMeio } from "../lib/preco";
import type { ParteAberta } from "../lib/tipos";
import { Escolha } from "./Campos";

/** Uma parte do combo em que a pessoa escolhe. Pizzas do mesmo tamanho podem dividir a mesma. */
export function ParteDoCombo({ parte, escolhida, aoEscolher }: {
  parte: ParteAberta;
  /** Vazio: ainda falta. */
  escolhida: string;
  aoEscolher: (nome: string) => void;
}) {
  const grupo = useId();
  const [meio, setMeio] = useState(false);
  const [sabores, setSabores] = useState<string[]>([]);
  const primeiro = parte.opcoes.find((o) => o.nome === sabores[0]);
  // Só o que divide com alguém, e depois do primeiro, só o que divide com ele.
  const opcoes = meio ? parte.opcoes.filter((a) => (primeiro ? a === primeiro || dividem(primeiro, a) : parte.opcoes.some((b) => dividem(a, b)))) : parte.opcoes;

  function marcar(nome: string) {
    const lista = sabores.includes(nome) ? sabores.filter((s) => s !== nome) : [...sabores, nome];
    setSabores(lista);
    const [a, b] = lista.map((s) => parte.opcoes.find((o) => o.nome === s)!);
    aoEscolher(a && b ? nomeDoMeio(a, b) : "");
  }

  return (
    <div className={parte.meio && "meio"}>
      {parte.meio && (
        <Escolha rotulo={`${parte.nome}: quantos sabores?`} valor={meio ? "meio" : "inteira"} opcoes={[["inteira", "Um só"], ["meio", "Meio a meio"]]}
          aoMudar={(v) => { setMeio(v === "meio"); setSabores([]); aoEscolher(""); }} />
      )}
      <fieldset className="opcoes">
        <legend>{meio ? (sabores.length === 1 ? "Escolha mais um sabor" : "Escolha dois sabores") : parte.meio ? "Escolha o sabor" : `Escolha um: ${parte.nome}`}</legend>
        {opcoes.map((o) => {
          const marcada = meio ? sabores.includes(o.nome) : escolhida === o.nome;
          return (
            <label key={o.nome} className={meio && sabores.length === 2 && !marcada ? "apagada" : undefined}>
              <input type={meio ? "checkbox" : "radio"} name={grupo} checked={marcada} disabled={meio && sabores.length === 2 && !marcada}
                onChange={() => (meio ? marcar(o.nome) : aoEscolher(o.nome))} />
              <span>{o.nome}</span>{o.preco_centavos > 0 && <b>+ {reais(o.preco_centavos)}</b>}
            </label>
          );
        })}
      </fieldset>
      {meio && opcoes.some((o) => o.preco_centavos > 0) && (
        <small>{parte.meio === "maior" ? "Soma o valor do sabor mais caro." : "Soma metade do valor de cada sabor."}</small>
      )}
    </div>
  );
}
