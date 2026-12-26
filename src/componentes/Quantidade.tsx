import { Minus, Plus } from "lucide-react";

export function Quantidade(props: { valor: number; minimo: number; maximo?: number; nome: string; aoMudar: (n: number) => void }) {
  return (
    <span className="quantidade">
      <button type="button" className="icone" aria-label={`Menos ${props.nome}`} disabled={props.valor <= props.minimo}
        onClick={() => props.aoMudar(props.valor - 1)}><Minus /></button>
      <b aria-live="polite">{props.valor}</b>
      <button type="button" className="icone" aria-label={`Mais ${props.nome}`} disabled={props.valor >= (props.maximo ?? 50)}
        onClick={() => props.aoMudar(props.valor + 1)}><Plus /></button>
    </span>
  );
}
