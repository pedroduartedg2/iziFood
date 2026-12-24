import { Check, Copy } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { encode } from "uqr";
import { BotaoAcao } from "../../componentes/Base";
import { reais } from "../../lib/formato";
import { type AlvoDaCobranca, useCobranca } from "../../lib/mercadoPago";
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
  if (!props.informado) return <PagarNaChave {...props} />;
  return <details><summary>Ver o código Pix de novo</summary><PagarNaChave {...props} /></details>;
}

/** O código sai da chave da loja, e é ela quem confere no banco. */
function PagarNaChave({ pix, centavos, referencia, informado, aoInformar }: Props) {
  const codigo = codigoPix({ chave: pix.chave, nome: pix.nome ?? "", cidade: pix.cidade ?? "", centavos, referencia });
  return (
    <Codigo codigo={codigo} centavos={centavos}>
      {(copiado) => !informado && (
        <BotaoAcao classe={copiado ? "principal" : "secundario"} acao={aoInformar}>Já paguei</BotaoAcao>
      )}
    </Codigo>
  );
}

/** O Mercado Pago avisa quando o Pix cai. Sem ele, vale o que vier em manual. */
export function PagarPixAutomatico({ alvo, centavos, manual, aoPagar }: {
  alvo: AlvoDaCobranca;
  centavos: number;
  manual: ReactNode;
  aoPagar: () => Promise<void>;
}) {
  const { situacao, codigo } = useCobranca(alvo);
  const acabou = situacao === "paga" || situacao === "fechada";
  useEffect(() => {
    if (acabou) void aoPagar();
  }, [acabou, aoPagar]);

  if (situacao === "manual") return manual;
  if (!codigo) return <p role="status">{acabou ? "Atualizando..." : "Gerando seu código Pix..."}</p>;
  return (
    <Codigo key={codigo} codigo={codigo} centavos={centavos}>
      {() => <p className="esperando" role="status">Esperando o pagamento. Quando cair, esta tela muda sozinha.</p>}
    </Codigo>
  );
}

function Codigo({ codigo, centavos, children }: { codigo: string; centavos: number; children: (copiado: boolean) => ReactNode }) {
  const largo = useLargo();
  const [copiado, setCopiado] = useState(false);
  const [bloqueado, setBloqueado] = useState(false);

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
      {children(copiado)}
    </div>
  );
}
