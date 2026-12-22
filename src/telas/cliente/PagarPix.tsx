import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { encode } from "uqr";
import { BotaoAcao } from "../../componentes/Base";
import { reais } from "../../lib/formato";
import { codigoPix } from "../../lib/pix";
import type { Acompanhamento } from "../../lib/tipos";

function QrCode({ texto }: { texto: string }) {
  const { data, size } = encode(texto, { border: 2 });
  const caminho = data.flatMap((linha, y) => linha.flatMap((preto, x) => (preto ? `M${x} ${y}h1v1h-1z` : []))).join("");
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR Code do Pix" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={caminho} fill="#000" />
    </svg>
  );
}

/** Depois do "Já paguei" o código sai da frente, mas continua à mão. */
export function PagarPix(props: Parameters<typeof Codigo>[0]) {
  if (!props.pedido.pix_informado) return <Codigo {...props} />;
  return <details><summary>Ver o código Pix de novo</summary><Codigo {...props} /></details>;
}

function Codigo(props: { pedido: Acompanhamento; pix: NonNullable<Acompanhamento["pix"]>; aoInformar: () => Promise<void> }) {
  const { pedido, pix } = props;
  const [copiado, setCopiado] = useState(false);
  const [bloqueado, setBloqueado] = useState(false);
  const codigo = codigoPix({ ...pix, centavos: pedido.total_centavos, pedido: pedido.numero });

  return (
    <div className="pix">
      <p className="valor">{reais(pedido.total_centavos)}</p>
      <BotaoAcao classe={copiado ? "secundario" : "principal"} acao={async () => {
        try {
          await navigator.clipboard.writeText(codigo);
          setCopiado(true);
        } catch {
          setBloqueado(true);
        }
      }}>
        {copiado ? <><Check /> Código copiado</> : <><Copy /> Copiar código Pix</>}
      </BotaoAcao>
      {bloqueado && <textarea readOnly rows={4} value={codigo} aria-label="Código Pix" onFocus={(e) => e.target.select()} />}
      <p>Abra o app do seu banco, escolha <b>Pix copia e cola</b> e cole o código. O valor já vem preenchido.</p>
      <details>
        <summary>Pagar com QR Code</summary>
        <QrCode texto={codigo} />
      </details>
      {!pedido.pix_informado && (
        <BotaoAcao classe={copiado ? "principal" : "secundario"} acao={props.aoInformar}>Já paguei</BotaoAcao>
      )}
    </div>
  );
}
