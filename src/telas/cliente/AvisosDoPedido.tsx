import { BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { BotaoAcao } from "../../componentes/Base";
import { InstalarParaAvisos } from "../../componentes/Instalar";
import { acompanharPedido, situacaoNotificacao } from "../../lib/notificacoes";

/** Oferece o aviso no celular. Quem já deixou uma vez não precisa tocar de novo nos próximos pedidos. */
export function AvisosDoPedido({ token }: { token: string }) {
  const [situacao, setSituacao] = useState(situacaoNotificacao);
  const [resultado, setResultado] = useState<"" | "ligado" | "falhou">("");

  useEffect(() => {
    if (situacao !== "ativa") return;
    acompanharPedido(token).then((ligou) => setResultado(ligou ? "ligado" : "falhou"), (e) => {
      console.error("push", e);
      setResultado("falhou");
    });
  }, [situacao, token]);

  if (situacao === "pedir") {
    return (
      <div className="faixa">
        <BellRing />
        <span>Quer saber quando o pedido andar, mesmo com o app fechado?</span>
        <BotaoAcao classe="secundario pequeno" acao={async () => {
          await Notification.requestPermission();
          setSituacao(situacaoNotificacao());
        }}>
          Ligar avisos
        </BotaoAcao>
      </div>
    );
  }
  if (situacao === "instalar") return <InstalarParaAvisos para="cliente" />;
  if (resultado === "ligado") {
    return <p className="faixa" role="status"><BellRing /><span>Avisos ligados. Pode fechar o app, a gente chama você.</span></p>;
  }
  if (situacao === "ativa" && !resultado) return null; // ligando
  // Bloqueada, sem suporte ou com falha: a página continua se atualizando sozinha.
  return <p className="faixa">Deixe esta página aberta para acompanhar. Ela se atualiza sozinha.</p>;
}
