import { Check, Pipette, ShoppingBag } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { corDoLogo, tema } from "../lib/cores";
import { urlDaFoto } from "../lib/supabase";

const PRONTAS = [
  ["#c62828", "Vermelho"], ["#f2711c", "Laranja"], ["#f5b81c", "Amarelo"], ["#1b7f3b", "Verde"],
  ["#1565c0", "Azul"], ["#d6247f", "Rosa"], ["#5d3a1a", "Marrom"], ["#1f1f1f", "Preto"],
] as const;

/** Cor da página da loja. null: o roxo do iziFood. */
export function CampoCor(props: { valor: string | null; aoMudar: (cor: string | null) => void; logo: string | null; novoLogo: File | null; nome?: string }) {
  const { valor, aoMudar, logo, novoLogo } = props;
  const [doLogo, setDoLogo] = useState<string | null>(null);
  useEffect(() => {
    let vale = true;
    const endereco = novoLogo ? URL.createObjectURL(novoLogo) : logo && urlDaFoto(logo);
    if (!endereco) return;
    void corDoLogo(endereco).then((cor) => {
      if (novoLogo) URL.revokeObjectURL(endereco);
      if (vale) setDoLogo(cor);
    });
    return () => { vale = false; };
  }, [logo, novoLogo]);

  const opcoes: [string | null, string][] = [
    ...(doLogo ? [[doLogo, "Cor do logo"] as [string, string]] : []),
    [null, "Roxo do iziFood"],
    ...PRONTAS.map(([cor, nome]) => [cor, nome] as [string, string]),
  ];
  const outra = valor !== null && !opcoes.some(([cor]) => cor === valor);

  return (
    <fieldset className="campo cores">
      <legend>Cor da loja</legend>
      <div>
        {opcoes.map(([cor, nome]) => (
          <label key={nome} title={nome} style={{ "--amostra": cor ?? "#7700b3" } as CSSProperties}>
            <input type="radio" name="cor-da-loja" aria-label={nome} checked={cor === valor} onChange={() => aoMudar(cor)} />
            <span>{cor === valor && <Check aria-hidden />}</span>
          </label>
        ))}
        <label title="Outra cor" style={outra ? ({ "--amostra": valor } as CSSProperties) : undefined} className={outra ? undefined : "outra"}>
          <input type="color" aria-label="Outra cor" value={valor ?? "#7700b3"} onChange={(e) => aoMudar(e.target.value)} />
          <span>{outra ? <Check aria-hidden /> : <Pipette aria-hidden />}</span>
        </label>
      </div>
      {doLogo && doLogo !== valor && (
        <button type="button" className="ligacao" onClick={() => aoMudar(doLogo)}>Usar a cor do logo</button>
      )}
      <div className="previa-cor" style={valor ? (tema(valor) as CSSProperties) : undefined} aria-hidden>
        <b>{props.nome ?? "Sua loja"}</b>
        <span><i><ShoppingBag /> Ver sacola</i></span>
      </div>
      <small>É assim que o cliente vê a sua página e o pedido.</small>
    </fieldset>
  );
}
