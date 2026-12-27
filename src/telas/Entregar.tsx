import { useEffect, useRef, useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { cobranca } from "../componentes/CartaoPedido";
import { permissaoDeLocalizacao, posicaoDoAparelho, type Ponto } from "../lib/cidades";
import { soDigitos } from "../lib/formato";
import { temPrecisao } from "../lib/longe";
import { chamar } from "../lib/supabase";
import type { Pedido } from "../lib/tipos";

/** Na porta do cliente: receber, se for o caso, e pedir os 4 números que só ele tem. */
export function Entregar(props: {
  pedido: Pedido;
  aoFechar: () => void;
  /** Sem código: null. Devolve o que está errado, ou nada quando deu certo. */
  entregar: (codigo: string | null) => Promise<string | void>;
}) {
  const [codigo, setCodigo] = useState("");
  const [semCodigo, setSemCodigo] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const { texto, cobrar } = cobranca(props.pedido);
  const nome = props.pedido.cliente?.nome ?? "o cliente";

  // A próxima entrega neste endereço já sai com o local certo. Só para quem já liberou: na porta não é hora de pedir permissão.
  const porta = useRef<Ponto>(undefined);
  useEffect(() => void (async () => {
    if (await permissaoDeLocalizacao() !== "granted") return;
    const aqui = await posicaoDoAparelho(true);
    if (temPrecisao(aqui)) porta.current = aqui.ponto;
  })().catch(() => {}), []);

  async function enviar(valor: string | null) {
    setErro("");
    setOcupado(true);
    if (porta.current) await chamar("guardar_porta", { p_id: props.pedido.id, p_ponto: porta.current }).catch(() => {});
    const recusa = await props.entregar(valor);
    setOcupado(false);
    if (!recusa) return;
    setErro(recusa);
    setCodigo("");
  }

  return (
    <Janela espacada titulo={semCodigo ? "Entregar sem o código?" : `Entregou para ${nome}?`} aoFechar={props.aoFechar}>
      <p className={cobrar ? "observacao cobrar" : undefined}>{cobrar ? `${texto}. Só confirme depois de receber.` : "O pedido já está pago."}</p>
      {semCodigo ? (
        <>
          <p>Use só se a pessoa recebeu e não achou o código. A loja e o cliente ficam sabendo.</p>
          <div className="acoes">
            <button className="botao principal" disabled={ocupado} aria-busy={ocupado} onClick={() => enviar(null)}>Entreguei sem o código</button>
            <button className="botao texto" onClick={() => setSemCodigo(false)}>Voltar</button>
          </div>
        </>
      ) : (
        <form onSubmit={(e) => {
          e.preventDefault();
          if (codigo.length < 4) return setErro("Digite os 4 números.");
          void enviar(codigo);
        }}>
          <Campo rotulo="Código do cliente" dica="São 4 números. Aparecem no celular de quem fez o pedido.">
            {(id) => (
              <input id={id} className="digitos" value={codigo} onChange={(e) => setCodigo(soDigitos(e.target.value).slice(0, 4))}
                inputMode="numeric" autoComplete="off" maxLength={4} placeholder="0000" autoFocus />
            )}
          </Campo>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="acoes">
            <button className="botao principal" disabled={ocupado} aria-busy={ocupado}>Confirmar entrega</button>
            <button type="button" className="botao texto" onClick={() => { setErro(""); setSemCodigo(true); }}>A pessoa não tem o código</button>
          </div>
        </form>
      )}
    </Janela>
  );
}
