import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { encode } from "uqr";
import { BotaoAcao } from "../../componentes/Base";
import { reais } from "../../lib/formato";
import { codigoPix } from "../../lib/pix";
import { useLargo } from "../../lib/useLargo";

export function QrCode({ texto }: { texto: string }) {
  const { data, size } = encode(texto, { border: 2 });
  const caminho = data.flatMap((linha, y) => linha.flatMap((preto, x) => (preto ? `M${x} ${y}h1v1h-1z` : []))).join("");
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR Code" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={caminho} fill="#000" />
    </svg>
  );
}

interface Props {
  pix: { chave: string; nome: string | null; cidade: string | null };
  centavos: number;
  /** Aparece no extrato de quem recebe. Só letras e números. */
  referencia: string;
  informado: boolean;
  aoInformar: () => Promise<void>;
}

/** Depois do "Já paguei" o código sai da frente, mas continua à mão. */
export function PagarPix(props: Props) {
  if (!props.informado) return <Codigo {...props} />;
  return <details><summary>Ver o código Pix de novo</summary><Codigo {...props} /></details>;
}

function Codigo({ pix, centavos, referencia, informado, aoInformar }: Props) {
  const largo = useLargo();
  const [copiado, setCopiado] = useState(false);
  const [bloqueado, setBloqueado] = useState(false);
  const codigo = codigoPix({ chave: pix.chave, nome: pix.nome ?? "", cidade: pix.cidade ?? "", centavos, referencia });

  return (
    <div className="pix">
      <p className="valor">{reais(centavos)}</p>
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
      {/* No computador, quem paga aponta o celular para a tela. */}
      <details open={largo || undefined}>
        <summary>Pagar com QR Code</summary>
        <QrCode texto={codigo} />
      </details>
      {!informado && (
        <BotaoAcao classe={copiado ? "principal" : "secundario"} acao={aoInformar}>Já paguei</BotaoAcao>
      )}
    </div>
  );
}
