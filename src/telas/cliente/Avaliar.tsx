import { Star } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Campo } from "../../componentes/Base";
import { Estrelas } from "../../componentes/Estrelas";
import { chamar } from "../../lib/supabase";
import type { Acompanhamento } from "../../lib/tipos";

const SENTIDO = ["", "Muito ruim", "Ruim", "Mais ou menos", "Bom", "Muito bom"];

function DarNota(props: { pergunta: string; nome: string; nota: number; obrigatoria?: boolean; aoMudar: (nota: number) => void }) {
  return (
    <fieldset>
      <legend>{props.pergunta}</legend>
      <div className="dar-nota">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={n <= props.nota ? "cheia" : ""}>
            <input type="radio" name={props.nome} value={n} checked={props.nota === n} required={props.obrigatoria}
              onChange={() => props.aoMudar(n)} aria-label={`${n} de 5, ${SENTIDO[n]!.toLowerCase()}`} />
            <Star aria-hidden />
          </label>
        ))}
      </div>
      {props.nota > 0 && <span className="sentido">{SENTIDO[props.nota]}</span>}
    </fieldset>
  );
}

/** Uma nota para a loja e outra para quem entregou. Quem se arrepende muda aqui mesmo. */
export function Avaliar({ token, pedido, aoEnviar }: { token: string; pedido: Acompanhamento; aoEnviar: () => Promise<void> }) {
  const [nota, setNota] = useState(pedido.nota ?? 0);
  const [entrega, setEntrega] = useState(pedido.nota_entrega ?? 0);
  const [mudando, setMudando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const quemLevou = pedido.entregador_nome;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const comentario = String(new FormData(e.currentTarget).get("comentario") ?? "");
    setErro("");
    setOcupado(true);
    try {
      await chamar("avaliar_pedido", { p_token: token, p_nota: nota, p_comentario: comentario, p_nota_entrega: entrega || null });
      await aoEnviar();
      setMudando(false);
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  if (pedido.nota && !mudando) {
    return (
      <div className="avaliar" role="status">
        <b>Obrigado pela sua avaliação</b>
        <div className="dada"><span>{pedido.loja_nome}</span><Estrelas nota={pedido.nota} /></div>
        {quemLevou && pedido.nota_entrega && <div className="dada"><span>Entrega de {quemLevou}</span><Estrelas nota={pedido.nota_entrega} /></div>}
        {pedido.comentario && <p>{pedido.comentario}</p>}
        <button type="button" className="ligacao" onClick={() => setMudando(true)}>Mudar</button>
      </div>
    );
  }
  return (
    <form className="avaliar" onSubmit={enviar}>
      <DarNota pergunta={`Como foi o pedido na ${pedido.loja_nome}?`} nome="nota" nota={nota} obrigatoria aoMudar={setNota} />
      {quemLevou && <DarNota pergunta={`E a entrega de ${quemLevou}?`} nome="entrega" nota={entrega} aoMudar={setEntrega} />}
      {(nota > 0 || entrega > 0) && (
        <>
          <Campo rotulo="Quer contar mais para a loja? (opcional)">
            {(id) => (
              <textarea id={id} name="comentario" rows={2} maxLength={300} defaultValue={pedido.comentario ?? ""}
                placeholder={nota && nota < 4 ? "O que a loja pode melhorar?" : "O que você mais gostou?"} />
            )}
          </Campo>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao principal" disabled={ocupado}>Enviar avaliação</button>
        </>
      )}
    </form>
  );
}
