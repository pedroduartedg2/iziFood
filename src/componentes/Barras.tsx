import { useState } from "react";

export interface Barra {
  chave: string;
  valor: number;
  /** O valor por extenso, e o que vai embaixo dele. */
  texto: string;
  detalhe?: string;
  nome: string;
  /** Embaixo da barra. Vazio quando não cabe. */
  rotulo: string;
}

/** Barras de um assunto só. Tocar em uma mostra o valor dela; de saída, mostra a maior. */
export function Barras({ titulo, maior, barras }: { titulo: string; maior: string; barras: Barra[] }) {
  const [tocada, setTocada] = useState<string | null>(null);
  const topo = barras.reduce((a, b) => (b.valor > a.valor ? b : a));
  const vista = barras.find((b) => b.chave === tocada) ?? topo;
  return (
    <div className="cartao">
      <header>
        <div>
          <h2>{titulo}</h2>
          <small aria-live="polite">{vista === topo && `${maior}: `}{vista.nome}</small>
        </div>
        <div className="taxa">
          <b>{vista.texto}</b>
          {vista.detalhe && <small>{vista.detalhe}</small>}
        </div>
      </header>
      <div className="barras">
        {barras.map((b) => (
          <button key={b.chave} type="button" aria-pressed={b === vista} aria-label={[b.nome + ": " + b.texto, b.detalhe].filter(Boolean).join(", ")}
            onClick={() => setTocada(b.chave)} onFocus={() => setTocada(b.chave)} onPointerEnter={() => setTocada(b.chave)}>
            <span><i style={{ height: `${topo.valor ? (b.valor / topo.valor) * 100 : 0}%` }} /></span>
            <small>{b.rotulo}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
