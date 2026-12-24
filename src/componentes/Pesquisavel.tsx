import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { simples } from "../lib/texto";
import { Foto } from "./Foto";

export interface Opcao {
  valor: string;
  /** O que aparece no campo depois de escolher. */
  nome: string;
  /** Texto a mais na lista, que a busca também acha. */
  detalhe?: string;
  /** Falta: lista sem fotos. null: esta opção ainda não tem. */
  foto?: string | null;
}

/** Quem começa com o que foi digitado vem antes de quem só contém. */
function filtrar(opcoes: Opcao[], digitado: string) {
  const busca = simples(digitado.trim());
  if (!busca) return opcoes;
  const textos = (o: Opcao) => [simples(o.nome), simples(o.detalhe ?? "")];
  const comeca = opcoes.filter((o) => textos(o).some((t) => t.startsWith(busca)));
  return [...comeca, ...opcoes.filter((o) => !comeca.includes(o) && textos(o).some((t) => t.includes(busca)))];
}

/** Lista em que dá para digitar para achar. Só aceita o que está nela. */
export function Pesquisavel(props: {
  id: string;
  name?: string;
  /** Para quando não há um rótulo escrito na tela. */
  rotulo?: string;
  valor: string;
  opcoes: Opcao[];
  aoEscolher: (valor: string) => void;
  vazio: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const { opcoes, valor } = props;
  const [aberta, setAberta] = useState(false);
  const [digitado, setDigitado] = useState("");
  const [marcada, setMarcada] = useState(0);
  const caixa = useRef<HTMLDivElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const idLista = useId();

  const atual = opcoes.find((o) => o.valor === valor);
  const achadas = aberta ? filtrar(opcoes, digitado) : [];

  function abrir() {
    if (aberta || props.disabled) return;
    setAberta(true);
    setDigitado("");
    setMarcada(Math.max(0, opcoes.findIndex((o) => o.valor === valor)));
  }
  function escolher(o: Opcao) {
    setAberta(false);
    if (o.valor !== valor) props.aoEscolher(o.valor);
  }

  useEffect(() => {
    if (!aberta) return;
    // No celular o teclado cobre metade da tela: o campo sobe para a lista caber.
    if (window.matchMedia("(pointer: coarse)").matches) caixa.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    else lista.current?.scrollIntoView({ block: "nearest" });
  }, [aberta]);
  useEffect(() => {
    const item = lista.current?.children[marcada] as HTMLElement | undefined;
    if (aberta && item) lista.current!.scrollTop = item.offsetTop - 96;
  }, [aberta, marcada, digitado]);

  return (
    <div className="pesquisavel" ref={caixa}>
      <input
        id={props.id} type="text" role="combobox" aria-label={props.rotulo} autoComplete="off" autoCorrect="off" spellCheck={false}
        aria-expanded={aberta} aria-controls={idLista} aria-autocomplete="list"
        aria-activedescendant={aberta && achadas[marcada] ? `${idLista}-${marcada}` : undefined}
        value={aberta ? digitado : atual?.nome ?? ""} placeholder={(aberta && atual?.nome) || props.vazio}
        required={props.required} disabled={props.disabled}
        onFocus={abrir} onClick={abrir} onBlur={() => setAberta(false)}
        onChange={(e) => {
          setAberta(true);
          setDigitado(e.target.value);
          setMarcada(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!aberta) abrir();
            else setMarcada(Math.min(achadas.length - 1, Math.max(0, marcada + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (aberta && e.key === "Enter") {
            e.preventDefault();
            if (achadas[marcada]) escolher(achadas[marcada]);
          } else if (aberta && e.key === "Escape") {
            e.preventDefault(); // senão fecha também a janela
            setAberta(false);
          }
        }}
      />
      <ChevronDown aria-hidden />
      {props.name && <input type="hidden" name={props.name} value={atual?.valor ?? ""} />}
      {aberta && (
        <ul ref={lista} id={idLista} role="listbox" aria-label="Opções" onMouseDown={(e) => e.preventDefault()}>
          {achadas.map((o, i) => (
            <li key={o.valor} id={`${idLista}-${i}`} role="option" aria-selected={o.valor === valor} className={i === marcada ? "marcada" : undefined}
              onClick={() => {
                escolher(o);
                (document.activeElement as HTMLElement | null)?.blur(); // fecha o teclado do celular
              }}>
              {o.foto !== undefined && <Foto caminho={o.foto} />}
              <span>{o.nome}{o.detalhe && <small>{o.detalhe}</small>}</span>
              {o.valor === valor && <Check aria-hidden />}
            </li>
          ))}
          {!achadas.length && <li className="nada" role="presentation">Nada encontrado. Confira como escreveu.</li>}
        </ul>
      )}
    </div>
  );
}
