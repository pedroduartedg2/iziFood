import { Minus, Plus, Trash2 } from "lucide-react";

/** lixeira: com um só, o menos tira o item, e mostra isso. */
export function Quantidade(props: { valor: number; minimo: number; maximo?: number; nome: string; lixeira?: boolean; aoMudar: (n: number) => void }) {
  const tira = props.lixeira && props.valor === 1;
  return (
    <span className="quantidade">
      <button type="button" className="icone" aria-label={`${tira ? "Tirar" : "Menos"} ${props.nome}`} disabled={props.valor <= props.minimo}
        onClick={() => props.aoMudar(props.valor - 1)}>{tira ? <Trash2 /> : <Minus />}</button>
      <b aria-live="polite">{props.valor}</b>
      <button type="button" className="icone" aria-label={`Mais ${props.nome}`} disabled={props.valor >= (props.maximo ?? 50)}
        onClick={() => props.aoMudar(props.valor + 1)}><Plus /></button>
    </span>
  );
}
