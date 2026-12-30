import { useState } from "react";
import { Janela } from "../componentes/Base";
import { dia, nomeDoMes, porcento, reais } from "../lib/formato";
import { chamar } from "../lib/supabase";
import type { Fatura, Plano, Precos } from "../lib/tipos";
import { PagarPix, PagarPixAutomatico } from "./cliente/PagarPix";

export function descreverPrecos(p: Precos) {
  const partes = [
    p.mensalidade_centavos && `${reais(p.mensalidade_centavos)} por mês`,
    p.comissao_bps && `${porcento(p.comissao_bps)} dos pedidos que vêm da lista do iziFood`,
  ].filter(Boolean);
  return partes.join(" e ") || "nada";
}

export function situacaoFatura(f: Fatura) {
  if (f.paga_em) return "Paga";
  if (f.informada_em) return "Conferindo o Pix";
  return f.vencida ? `Venceu em ${dia(f.vence_em)}` : `Vence em ${dia(f.vence_em)}`;
}

export const contaDaFatura = (f: Fatura) =>
  [
    f.mensalidade_centavos && `${reais(f.mensalidade_centavos)} de mensalidade`,
    f.comissao_centavos && `${reais(f.comissao_centavos)} de ${f.pedidos} ${f.pedidos === 1 ? "pedido" : "pedidos"} da lista do iziFood`,
    f.whatsapp_centavos && `${reais(f.whatsapp_centavos)} dos avisos no WhatsApp`,
  ].filter(Boolean).join(" e ");

export function JanelaPlano(props: { plano: Plano; aoFechar: () => void; recarregar: () => Promise<void> }) {
  const { plano } = props;
  const [erro, setErro] = useState("");
  const aberta = [...plano.faturas].reverse().find((f) => !f.paga_em);
  const outras = plano.faturas.filter((f) => f !== aberta);
  const cobra = Boolean(plano.comissao_bps || plano.mensalidade_centavos);
  const naChave = aberta && (plano.pix ? (
    <PagarPix
      pix={plano.pix}
      centavos={aberta.total_centavos}
      referencia={`FATURA${aberta.mes.slice(0, 7).replace("-", "")}`}
      informado={Boolean(aberta.informada_em)}
      aoInformar={async () => {
        try {
          await chamar("informar_fatura", { p_id: aberta.id });
        } catch (e) {
          setErro((e as Error).message);
        }
        await props.recarregar();
      }}
    />
  ) : <p>Total de {reais(aberta.total_centavos)}. Fale com o iziFood para pagar.</p>);

  return (
    <Janela espacada titulo="Plano e faturas" aoFechar={props.aoFechar}>
      {aberta && (
        <section className="grupo">
          <div>
            <h3>Fatura de {nomeDoMes(aberta.mes)}</h3>
            <p>{situacaoFatura(aberta)}. {contaDaFatura(aberta)}.</p>
          </div>
          {plano.em_atraso && <p className="erro">Seu catálogo está fechado até o pagamento.</p>}
          {aberta.informada_em ? naChave : (
            <PagarPixAutomatico key={aberta.id} alvo={{ fatura: aberta.id }} centavos={aberta.total_centavos}
              manual={naChave} aoPagar={props.recarregar} />
          )}
          {erro && <p className="erro" role="alert">{erro}</p>}
        </section>
      )}
      <section className="grupo">
        <h3>Seu plano</h3>
        <p>
          {!cobra ? "Você usa o iziFood de graça."
            : plano.gratis_ate ? `Grátis até ${dia(plano.gratis_ate)}. Depois, ${descreverPrecos(plano)}.`
            : `Você paga ${descreverPrecos(plano)}.`}
        </p>
        {plano.comissao_bps > 0 && (
          <small>Pedido pelo seu link, pelo QR Code da mesa, no balcão ou registrado à mão não paga comissão. Na lista, a conta é só sobre os produtos, sem a taxa de entrega.</small>
        )}
        {!plano.gratis_ate && plano.comissao_bps > 0 && (
          <dl className="contas">
            <div><dt>Pedidos da lista neste mês</dt><dd>{plano.mes.pedidos}</dd></div>
            <div><dt>Vendas da lista</dt><dd>{reais(plano.mes.vendas_centavos)}</dd></div>
            <div><dt>Comissão até agora</dt><dd>{reais(plano.mes.comissao_centavos)}</dd></div>
          </dl>
        )}
      </section>
      {outras.length > 0 && (
        <section className="grupo">
          <h3>Outras faturas</h3>
          <ul className="linhas">
            {outras.map((f) => (
              <li key={f.id} className="linha">
                <div><b>{nomeDoMes(f.mes)}</b><small>{situacaoFatura(f)}</small></div>
                <b>{reais(f.total_centavos)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Janela>
  );
}
