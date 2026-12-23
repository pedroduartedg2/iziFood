import { Star } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Campo } from "../../componentes/Base";
import { Estrelas } from "../../componentes/Estrelas";
import { chamar } from "../../lib/supabase";

const SENTIDO = ["", "Muito ruim", "Ruim", "Mais ou menos", "Bom", "Muito bom"];

/** Uma nota por pedido. Quem se arrepende muda aqui mesmo. */
export function Avaliar(props: {
  token: string;
  nota: number | null;
  comentario: string | null;
  aoEnviar: () => Promise<void>;
}) {
  const [nota, setNota] = useState(props.nota ?? 0);
  const [mudando, setMudando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const comentario = String(new FormData(e.currentTarget).get("comentario") ?? "");
    setErro("");
    setOcupado(true);
    try {
      await chamar("avaliar_pedido", { p_token: props.token, p_nota: nota, p_comentario: comentario });
      await props.aoEnviar();
      setMudando(false);
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  if (props.nota && !mudando) {
    return (
      <div className="avaliar" role="status">
        <b>Obrigado pela sua nota</b>
        <Estrelas nota={props.nota} />
        {props.comentario && <p>{props.comentario}</p>}
        <button type="button" className="ligacao" onClick={() => setMudando(true)}>Mudar</button>
      </div>
    );
  }
  return (
    <form className="avaliar" onSubmit={enviar}>
      <fieldset>
        <legend>Como foi o pedido?</legend>
        <div className="dar-nota">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className={n <= nota ? "cheia" : ""}>
              <input type="radio" name="nota" value={n} checked={nota === n} onChange={() => setNota(n)}
                aria-label={`${n} de 5, ${SENTIDO[n]!.toLowerCase()}`} />
              <Star aria-hidden />
            </label>
          ))}
        </div>
      </fieldset>
      {nota > 0 && (
        <>
          <span className="sentido">{SENTIDO[nota]}</span>
          <Campo rotulo="Quer contar mais? (opcional)">
            {(id) => (
              <textarea id={id} name="comentario" rows={2} maxLength={300} defaultValue={props.comentario ?? ""}
                placeholder={nota < 4 ? "O que a loja pode melhorar?" : "O que você mais gostou?"} />
            )}
          </Campo>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao principal" disabled={ocupado}>Enviar nota</button>
        </>
      )}
    </form>
  );
}
