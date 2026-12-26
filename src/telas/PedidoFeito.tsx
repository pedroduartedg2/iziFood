import { MessageCircle, Printer } from "lucide-react";
import { useState } from "react";
import { BotaoAcao, Janela } from "../componentes/Base";
import { comoAcabou } from "../componentes/CartaoPedido";
import { formatarTelefone, linkWhatsApp, quando, reais } from "../lib/formato";
import { chamar } from "../lib/supabase";
import { type Pedido, ROTULO_STATUS } from "../lib/tipos";

const PAGOU: Record<Pedido["pagamento"], string> = { dinheiro: "Dinheiro", cartao: "Cartão na entrega", pix: "Pix", credito: "Cartão no app", pago: "Já estava pago" };

/** Um pedido encerrado, para rever, imprimir de novo ou não receber mais daquela pessoa. */
export function PedidoFeito({ pedido: p, podeBloquear, aoImprimir, aoFechar, mostrar }: {
  pedido: Pedido;
  podeBloquear: boolean;
  aoImprimir: () => void;
  aoFechar: () => void;
  mostrar: (r: { titulo: string; corpo?: string }) => void;
}) {
  const [bloqueando, setBloqueando] = useState(false);
  const [erro, setErro] = useState("");
  const { cliente } = p;
  if (!cliente) return null;
  if (bloqueando) {
    return (
      <Janela espacada titulo={`Bloquear ${cliente.nome}?`} aoFechar={aoFechar}>
        <p>Essa pessoa não consegue mais pedir na sua loja pelo app. Nas outras lojas, continua normal. Você desbloqueia quando quiser, em Loja, Clientes bloqueados.</p>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <BotaoAcao classe="perigo" acao={async () => {
            try {
              await chamar("bloquear_cliente", { p_id: p.id });
              aoFechar();
              mostrar({ titulo: "Cliente bloqueado" });
            } catch (e) {
              setErro((e as Error).message);
            }
          }}>Bloquear cliente</BotaoAcao>
          <button className="botao texto" onClick={() => setBloqueando(false)}>Voltar</button>
        </div>
      </Janela>
    );
  }
  return (
    <Janela espacada titulo={`Pedido nº ${p.numero}`} aoFechar={aoFechar}>
      <p>
        <strong className={`estado ${p.status}`}>{ROTULO_STATUS[p.status]}</strong> em {quando(p.atualizado_em)}. Pedido feito em {quando(p.criado_em)}.
      </p>
      {comoAcabou(p) && <p className="observacao">{comoAcabou(p)}.</p>}
      <p className="itens">{cliente.itens}</p>
      {p.tirados && <p className="observacao">Faltou {p.tirados}.</p>}
      {p.devolucao_centavos && <p className="observacao">{p.devolucao_pela_loja ? `Para devolver à pessoa: ${reais(p.devolucao_centavos)}.` : `${reais(p.devolucao_centavos)} voltaram sozinhos para quem pagou.`}</p>}
      {cliente.observacao && <p className="observacao copiavel">{cliente.observacao}</p>}
      <dl className="contas">
        {!p.retirada && <div><dt>Entrega</dt><dd>{p.taxa_centavos ? reais(p.taxa_centavos) : "Grátis"}</dd></div>}
        <div><dt>{PAGOU[p.pagamento]}</dt><dd>{reais(cliente.valor_centavos)}</dd></div>
      </dl>
      <div className="pessoa">
        <div>
          <b>{cliente.nome}</b>
          {cliente.telefone && <span className="copiavel">{formatarTelefone(cliente.telefone)}</span>}
          {cliente.endereco && <span className="copiavel">{cliente.endereco}{cliente.complemento && ` (${cliente.complemento})`}</span>}
        </div>
      </div>
      <div className="acoes">
        {cliente.telefone && (
          <a className="botao secundario" href={linkWhatsApp(cliente.telefone)} target="_blank" rel="noreferrer"><MessageCircle /> Falar no WhatsApp</a>
        )}
        <button className="botao secundario" onClick={aoImprimir}><Printer /> Imprimir de novo</button>
        {podeBloquear && p.origem === "catalogo" && cliente.telefone && (
          <button className="botao texto" onClick={() => setBloqueando(true)}>Bloquear este cliente</button>
        )}
      </div>
    </Janela>
  );
}
