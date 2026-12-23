import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { BotaoAcao, Janela, TelaMarca } from "../componentes/Base";
import { chamarPix, type ContaMp } from "../lib/mercadoPago";
import { chamar } from "../lib/supabase";
import type { Loja } from "../lib/tipos";

/** Só quem é dono liga e desliga. O dinheiro cai na conta que a pessoa autorizar. */
export function JanelaMercadoPago(props: { loja: Loja; conta: ContaMp | null; aoFechar: () => void; aoMudar: () => Promise<void> }) {
  const { loja, conta } = props;
  const [erro, setErro] = useState("");
  const [saindo, setSaindo] = useState(false);
  const tentar = async (acao: () => Promise<void>) => {
    setErro("");
    await acao().catch((e: Error) => setErro(e.message));
  };

  return (
    <Janela espacada titulo="Pix automático" aoFechar={props.aoFechar}>
      {conta ? (
        <>
          <p><b>Ligado na conta nº {conta.conta} do Mercado Pago</b></p>
          <p>O pedido é confirmado sozinho quando o Pix cai. Se você cancelar um pedido pago, o valor volta para o cliente.</p>
        </>
      ) : (
        <>
          <p>Ligue sua conta do Mercado Pago e pare de conferir o banco. Quando o Pix cai, o pedido é confirmado sozinho.</p>
          <ul className="lista-simples">
            <li>O dinheiro cai direto na sua conta do Mercado Pago.</li>
            <li>O Mercado Pago cobra uma taxa por Pix recebido. Confira o valor no app deles.</li>
            <li>Sua conta lá precisa ter uma chave Pix cadastrada.</li>
            <li>Se você cancelar um pedido pago, o valor volta sozinho para o cliente.</li>
          </ul>
        </>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="acoes">
        {conta ? (
          <BotaoAcao classe="secundario" acao={() => tentar(async () => {
            await chamar("desligar_mercado_pago", { p_empresa_id: loja.id });
            await props.aoMudar();
          })}>Desligar</BotaoAcao>
        ) : loja.chave_pix ? (
          <button className="botao principal" disabled={saindo} onClick={() => {
            setSaindo(true);
            void tentar(async () => {
              const { url } = await chamarPix<{ url: string }>({ acao: "ligar", empresa: loja.id });
              window.location.assign(url);
            }).then(() => setTimeout(() => setSaindo(false), 3000));
          }}>{saindo ? "Abrindo..." : "Ligar com o Mercado Pago"}</button>
        ) : <p>Primeiro salve sua chave Pix em <b>Pix</b>. Ela continua valendo se o Mercado Pago ficar fora do ar.</p>}
      </div>
    </Janela>
  );
}

const FINS: Record<string, [string, string]> = {
  ligado: ["Pix automático ligado", "A partir do próximo pedido, o pagamento é confirmado sozinho."],
  aberto: ["Espere o Pix aberto", "Tem cliente pagando na conta que estava ligada. Tente trocar daqui a pouco."],
};

/** Para onde o Mercado Pago devolve a pessoa. Pode abrir em outro navegador, sem login. */
export function VoltaMercadoPago() {
  const [dados] = useSearchParams();
  const [titulo, texto] = FINS[dados.get("fim") ?? ""]
    ?? ["Não ligou desta vez", "Volte em Loja, Pix automático, e tente de novo."];
  return (
    <TelaMarca>
      <h1>{titulo}</h1>
      <p>{texto}</p>
      <Link className="botao principal" to="/painel">Voltar para a loja</Link>
    </TelaMarca>
  );
}
