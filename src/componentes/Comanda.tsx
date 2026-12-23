import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { gravarImpressos, lerImpressos } from "../lib/aparelho";
import { formatarTelefone, marcado, reais } from "../lib/formato";
import { paraDepois, type Pedido } from "../lib/tipos";
import { cobranca } from "./CartaoPedido";

/** Guarda o pedido escolhido e abre a janela de impressão do aparelho quando a comanda já está na página. */
export function useImpressao() {
  const [vez, setVez] = useState<{ pedido: Pedido } | null>(null);
  useEffect(() => {
    if (!vez) return;
    let relogio: number;
    // Alguns celulares avisam que terminou antes de copiar a página.
    const fim = () => (relogio = window.setTimeout(() => setVez(null), 1000));
    window.addEventListener("afterprint", fim);
    window.print();
    return () => {
      clearTimeout(relogio);
      window.removeEventListener("afterprint", fim);
    };
  }, [vez]);
  return [vez?.pedido ?? null, useCallback((pedido: Pedido) => setVez({ pedido }), [])] as const;
}

const emPreparo = (p: Pedido) =>
  p.confirmado_em !== null && ["recebido", "buscando", "aceito", "na_loja"].includes(p.status) &&
  (p.pagamento !== "pix" || p.pix_confirmado_em !== null) && !paraDepois(p);

/** Ao ligar, o que já está na cozinha não sai de novo. */
export const marcarImpressos = (pedidos: Pedido[]) =>
  gravarImpressos([...lerImpressos(), ...pedidos.filter(emPreparo).map((p) => p.id)]);

/** Imprime uma vez cada pedido que entra em preparo, do mais antigo para o mais novo, um de cada vez. */
export function useImpressaoAutomatica(ligada: boolean, pedidos: Pedido[] | null, atual: Pedido | null, imprimir: (p: Pedido) => void) {
  useEffect(() => {
    if (!ligada || !pedidos || atual) return;
    const feitos = lerImpressos();
    const proximo = pedidos.findLast((p) => emPreparo(p) && !feitos.includes(p.id));
    if (!proximo) return;
    gravarImpressos([...feitos, proximo.id]);
    imprimir(proximo);
  }, [ligada, pedidos, atual, imprimir]);
}

/** Só aparece no papel. Letras grandes, para ler de longe, na largura de uma impressora de 58 ou 80 mm. */
export function Comanda({ pedido: p }: { pedido: Pedido }) {
  const { cliente } = p;
  if (!cliente) return null;
  const faltaPix = p.pagamento === "pix" && !p.pix_confirmado_em;
  return createPortal(
    <section className="comanda">
      <header>
        <span>{p.loja_nome}</span>
        <span>{new Date(p.criado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
      </header>
      <h1>Pedido {p.numero}</h1>
      <h2>{p.origem === "balcao" ? cliente.nome : p.retirada ? "Retirada no balcão" : "Entrega"}{p.agendado_para && `, para ${marcado(p.agendado_para)}`}</h2>
      <ul>{cliente.itens.split("\n").map((item, i) => <li key={i}>{item}</li>)}</ul>
      {cliente.observacao && <p><b>Atenção: {cliente.observacao}</b></p>}
      <footer>
        {p.origem !== "balcao" && <p><b>{cliente.nome}</b>{cliente.telefone && <><br />{formatarTelefone(cliente.telefone)}</>}</p>}
        {!p.retirada && <p>{cliente.endereco}{cliente.complemento && <><br /><b>{cliente.complemento}</b></>}</p>}
        {cliente.desconto_centavos > 0 && <p>Cupom {cliente.cupom}: - {reais(cliente.desconto_centavos)}</p>}
        <p><b>Total {reais(cliente.valor_centavos)}</b><br />{faltaPix ? "Pix ainda não recebido" : cobranca(p).texto}</p>
      </footer>
    </section>,
    document.body,
  );
}
