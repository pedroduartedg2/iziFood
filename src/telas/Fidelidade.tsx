import { type FormEvent, useState } from "react";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { chamar } from "../lib/supabase";
import type { Loja } from "../lib/tipos";

export const resumoFidelidade = (loja: Loja) =>
  loja.fidelidade_pedidos ? `A cada ${loja.fidelidade_pedidos} pedidos, ${loja.fidelidade_porcento}% de desconto` : "Premie quem sempre pede";

/** A cada tantos pedidos entregues, o cliente ganha um cupom de uso único. */
export function JanelaFidelidade({ loja, aoSalvar, aoFechar }: { loja: Loja; aoSalvar: () => Promise<void>; aoFechar: () => void }) {
  const [pedidos, setPedidos] = useState(String(loja.fidelidade_pedidos ?? 10));
  const [porcento, setPorcento] = useState(String(loja.fidelidade_porcento ?? 10));
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function salvar(p_pedidos: number | null, p_porcento: number | null) {
    setErro("");
    setOcupado(true);
    try {
      await chamar("salvar_fidelidade", { p_empresa_id: loja.id, p_pedidos, p_porcento });
      await aoSalvar();
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Janela titulo="Cartão fidelidade" aoFechar={aoFechar}>
      <form onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void salvar(Number(pedidos), Number(porcento));
      }}>
        <p>O cliente junta pedidos e ganha um desconto. Não precisa de cartão nem de cadastro: a conta é pelo celular dele.</p>
        <div className="lado-a-lado junto">
          <Campo rotulo="A cada quantos pedidos">
            {(id) => <input id={id} type="number" inputMode="numeric" min={2} max={50} step={1} value={pedidos} onChange={(e) => setPedidos(e.target.value)} required />}
          </Campo>
          <Campo rotulo="Desconto em %">
            {(id) => <input id={id} type="number" inputMode="numeric" min={1} max={90} step={1} value={porcento} onChange={(e) => setPorcento(e.target.value)} required />}
          </Campo>
        </div>
        {Number(pedidos) >= 2 && Number(porcento) >= 1 && (
          <p className="faixa">Quem receber {pedidos} pedidos ganha {porcento}% nos produtos do próximo.</p>
        )}
        <small>Contam os pedidos feitos pelo seu link e entregues. O prêmio vale uma vez, por 60 dias, e fica por conta da loja.</small>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button className="botao principal" disabled={ocupado}>{loja.fidelidade_pedidos ? "Salvar" : "Ligar cartão fidelidade"}</button>
          {loja.fidelidade_pedidos && (
            <BotaoAcao classe="texto" acao={() => salvar(null, null)}>Desligar</BotaoAcao>
          )}
        </div>
        {loja.fidelidade_pedidos && <small>Se desligar, a contagem recomeça do zero. Quem já ganhou continua com o desconto.</small>}
      </form>
    </Janela>
  );
}
