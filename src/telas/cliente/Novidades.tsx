import { useState } from "react";
import { chamar } from "../../lib/supabase";

/** A pessoa escolhe se a loja pode mandar ofertas. Começa desligado, e desliga aqui mesmo. */
export function Novidades({ token, loja, inicial }: { token: string; loja: string; inicial: boolean }) {
  const [quer, setQuer] = useState(inicial);
  const [erro, setErro] = useState("");
  async function trocar() {
    const novo = !quer;
    setQuer(novo);
    setErro("");
    try {
      await chamar("querer_novidades", { p_token: token, p_quer: novo });
    } catch (e) {
      setQuer(!novo);
      setErro((e as Error).message);
    }
  }
  return (
    <div>
      <button type="button" className="chave mini" role="switch" aria-checked={quer} onClick={trocar}>
        <span><b>Receber ofertas de {loja}</b><small>{quer ? "A loja pode mandar no seu WhatsApp" : "No seu WhatsApp, de vez em quando"}</small></span>
        <i />
      </button>
      {erro && <p className="erro" role="alert">{erro}</p>}
    </div>
  );
}
