import { useState } from "react";
import { useSearchParams } from "react-router";
import { BotaoAcao, Janela, TelaMarca } from "../componentes/Base";
import { Ir } from "../componentes/Ir";
import { chamarPix, type ContaMp } from "../lib/mercadoPago";
import { chamar } from "../lib/supabase";
import type { Loja } from "../lib/tipos";

/** Só quem é dono liga e desliga. O dinheiro cai na conta que a pessoa autorizar. */
export function JanelaMercadoPago(props: { loja: Loja; conta: ContaMp | null; aoFechar: () => void; aoMudar: () => Promise<void> }) {
  const { loja, conta } = props;
  const [erro, setErro] = useState("");
  const [saindo, setSaindo] = useState(false);
  const [cartao, setCartao] = useState(false);
  const tentar = async (acao: () => Promise<void>) => {
    setErro("");
    await acao().catch((e: Error) => setErro(e.message));
  };

  const ligarCartao = (p_ligar: boolean) => tentar(async () => {
    await chamar("ligar_credito", { p_empresa_id: loja.id, p_ligar });
    await props.aoMudar();
    setCartao(false);
  });

  if (cartao) {
    return (
      <Janela espacada titulo="Cartão de crédito no app" aoFechar={props.aoFechar}>
        <p>O cliente coloca o cartão ao fechar o pedido, e a cobrança, à vista, só sai quando você aceita. Antes de ligar, saiba:</p>
        <ul className="lista-simples">
          <li><b>Tem taxa.</b> Quem cobra é o Mercado Pago, em cada venda, e no cartão ela costuma ser maior que no Pix. A taxa e o prazo para receber estão no app deles.</li>
          <li><b>O cliente pode contestar a compra no banco.</b> O valor fica preso até a decisão, e você pode ter que devolver. Guarde a prova da entrega.</li>
          <li><b>O banco pode pedir uma confirmação ao cliente.</b> Isso ajuda a proteger você de cartão roubado.</li>
          <li>Se você recusar, nada é cobrado. Se cancelar depois de aceitar, o valor volta para o cartão do cliente.</li>
          <li>A sua maquininha continua valendo na entrega.</li>
        </ul>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <BotaoAcao classe="principal" acao={() => ligarCartao(true)}>Entendi, ligar o cartão</BotaoAcao>
          <button className="botao texto" onClick={() => setCartao(false)}>Agora não</button>
        </div>
      </Janela>
    );
  }
  return (
    <Janela espacada titulo="Pix automático e cartão" aoFechar={props.aoFechar}>
      {conta ? (
        <>
          <p><b>Ligado na conta nº {conta.conta} do Mercado Pago</b></p>
          <p>O pedido pelo app já chega pago. Se você recusar ou cancelar, o valor volta para o cliente.</p>
          <p><b>Cartão de crédito no app: {conta.credito ? "ligado" : "desligado"}</b></p>
          {conta.credito
            ? <BotaoAcao classe="secundario" acao={() => ligarCartao(false)}>Desligar o cartão</BotaoAcao>
            : <button className="botao principal" onClick={() => { setErro(""); setCartao(true); }}>Aceitar cartão no app</button>}
        </>
      ) : (
        <>
          <p>Ligue sua conta do Mercado Pago e pare de conferir o banco. O cliente paga ao fechar o pedido, e ele já chega pago para você.</p>
          <ul className="lista-simples">
            <li>O dinheiro cai direto na sua conta do Mercado Pago.</li>
            <li>Depois de ligar, você escolhe se também aceita cartão de crédito no app.</li>
            <li>O Mercado Pago cobra uma taxa por Pix recebido. Confira o valor no app deles.</li>
            <li>Sua conta lá precisa ter uma chave Pix cadastrada.</li>
            <li>Se você recusar, cancelar ou não responder, o valor volta sozinho para o cliente. Ele sai do seu saldo no Mercado Pago.</li>
          </ul>
        </>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="acoes">
        {conta ? (
          <BotaoAcao classe="secundario" acao={() => tentar(async () => {
            await chamar("desligar_mercado_pago", { p_empresa_id: loja.id });
            await props.aoMudar();
          })}>Desligar tudo</BotaoAcao>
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
  ligado: ["Pix automático ligado", "A partir do próximo pedido, o pagamento é confirmado sozinho. Se quiser aceitar cartão no app, ligue em Loja, Pix automático e cartão."],
  aberto: ["Espere o Pix aberto", "Tem cliente pagando na conta que estava ligada. Tente trocar daqui a pouco."],
};

/** Para onde o Mercado Pago devolve a pessoa. Pode abrir em outro navegador, sem login. */
export function VoltaMercadoPago() {
  const [dados] = useSearchParams();
  const [titulo, texto] = FINS[dados.get("fim") ?? ""]
    ?? ["Não ligou desta vez", "Volte em Loja, Pix automático e cartão, e tente de novo."];
  return (
    <TelaMarca>
      <h1>{titulo}</h1>
      <p>{texto}</p>
      <Ir app="loja" className="botao principal" to="/painel">Voltar para a loja</Ir>
    </TelaMarca>
  );
}
