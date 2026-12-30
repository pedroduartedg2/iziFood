import { Download } from "lucide-react";
import { useState } from "react";
import { BotaoAcao, Campo } from "../componentes/Base";
import { dataCompleta, editavel, nomeDoMes } from "../lib/formato";
import { chamar } from "../lib/supabase";
import type { Pagamento } from "../lib/tipos";

interface Linha {
  numero: number;
  /** "2026-12-24T19:00", no fuso da loja. */
  quando: string;
  origem: keyof typeof ORIGEM;
  /** Achou a loja na lista do iziFood. Só esses pagam comissão. */
  da_lista: boolean;
  retirada: boolean;
  no_local?: boolean;
  pagamento: Pagamento;
  total: number;
  taxa: number;
  desconto: number;
  comissao: number;
}

const ORIGEM = { catalogo: "Link da loja", balcao: "Balcão", manual: "Anotado" };
const PAGAMENTO: Record<Pagamento, string> = { pago: "Pago antes", dinheiro: "Dinheiro", cartao: "Cartão", pix: "Pix", credito: "Cartão no app" };
const COLUNAS = [
  "Data", "Hora", "Pedido", "Origem", "Tipo", "Pagamento", "Produtos", "Desconto", "Taxa de entrega", "Total", "Comissão iziFood",
];

/** Ponto e vírgula, vírgula decimal e a marca do início: é como o Excel em português abre certo. */
function montar(linhas: Linha[]) {
  const corpo = linhas.map((l) => [
    dataCompleta(l.quando), l.quando.slice(11), l.numero, l.da_lista ? "Lista do iziFood" : ORIGEM[l.origem],
    l.no_local ? "No local" : l.retirada ? "Retirada" : "Entrega", PAGAMENTO[l.pagamento],
    ...[l.total - l.taxa + l.desconto, l.desconto, l.taxa, l.total, l.comissao].map(editavel),
  ]);
  return "\uFEFF" + [COLUNAS, ...corpo].map((c) => c.join(";")).join("\r\n");
}

const doisDigitos = (n: number) => String(n).padStart(2, "0");
function ultimosMeses() {
  const hoje = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const m = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    return `${m.getFullYear()}-${doisDigitos(m.getMonth() + 1)}-01`;
  });
}

export function Planilha({ empresa }: { empresa: string }) {
  const [meses] = useState(ultimosMeses);
  const [mes, setMes] = useState(meses[0]!);
  const [recado, setRecado] = useState("");

  async function baixar() {
    setRecado("");
    try {
      const linhas = await chamar<Linha[]>("planilha_vendas", { p_empresa_id: empresa, p_mes: mes });
      if (!linhas.length) return setRecado(`Nenhum pedido entregue em ${nomeDoMes(mes)}.`);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([montar(linhas)], { type: "text/csv;charset=utf-8" }));
      a.download = `vendas-${mes.slice(0, 7)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setRecado(linhas.length === 1 ? "Planilha baixada, com 1 pedido." : `Planilha baixada, com ${linhas.length} pedidos.`);
    } catch (e) {
      setRecado((e as Error).message);
    }
  }

  return (
    <div className="cartao">
      <div>
        <h2>Planilha para o contador</h2>
        <small>Os pedidos entregues no mês, com valores e pagamento. Abre no Excel e no Google Planilhas.</small>
      </div>
      <Campo rotulo="Mês">
        {(id) => (
          <span className="com-botao">
            <select id={id} value={mes} onChange={(e) => { setMes(e.target.value); setRecado(""); }}>
              {meses.map((m) => <option key={m} value={m}>{nomeDoMes(m).replace(" de ", " ")}</option>)}
            </select>
            <BotaoAcao classe="secundario" acao={baixar}><Download /> Baixar</BotaoAcao>
          </span>
        )}
      </Campo>
      {recado && <small role="status">{recado}</small>}
    </div>
  );
}
