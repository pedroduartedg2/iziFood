import { useState } from "react";
import { BotaoAcao, Janela } from "../componentes/Base";
import { dataCompleta, dia, nomeDoMes, porcento, reais } from "../lib/formato";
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
    f.mensalidade_centavos && `${reais(f.mensalidade_centavos)} ${f.anual_de ? "do plano anual" : "de mensalidade"}`,
    f.comissao_centavos && `${reais(f.comissao_centavos)} de ${f.pedidos} ${f.pedidos === 1 ? "pedido" : "pedidos"} da lista do iziFood`,
    f.whatsapp_centavos && `${reais(f.whatsapp_centavos)} dos avisos no WhatsApp`,
  ].filter(Boolean).join(" e ");

export const nomeDaFatura = (f: Fatura) => (f.anual_de ? "Plano anual" : nomeDoMes(f.mes));

/** A que está para pagar. O plano anual fica à parte: pedir e não pagar não é dívida. */
export const faturaAberta = (p: Plano) => [...p.faturas].reverse().find((f) => !f.paga_em && !f.anual_de);
export const anualAberta = (p: Plano) => p.faturas.find((f) => !f.paga_em && f.anual_de);

/** "vence em 3 dias", para completar "O plano anual...". */
export const venceEm = (dias: number) =>
  dias < -1 ? `venceu há ${-dias} dias` : dias === -1 ? "venceu ontem" : dias === 0 ? "vence hoje" : dias === 1 ? "vence amanhã" : `vence em ${dias} dias`;

export function situacaoAnual({ de, ate, dias }: { de: string | null; ate: string | null; dias: number | null }) {
  if (!de || !ate || dias === null) return "Paga por mês";
  return dias < 0 ? `Plano anual venceu em ${dataCompleta(ate)}` : `Plano anual de ${dataCompleta(de)} até ${dataCompleta(ate)}`;
}

function Pagar({ plano, fatura, recarregar }: { plano: Plano; fatura: Fatura; recarregar: () => Promise<void> }) {
  const [erro, setErro] = useState("");
  const naChave = plano.pix ? (
    <PagarPix
      pix={plano.pix}
      centavos={fatura.total_centavos}
      referencia={`${fatura.anual_de ? "ANUAL" : "FATURA"}${fatura.mes.slice(0, 7).replace("-", "")}`}
      informado={Boolean(fatura.informada_em)}
      aoInformar={async () => {
        try {
          await chamar("informar_fatura", { p_id: fatura.id });
        } catch (e) {
          setErro((e as Error).message);
        }
        await recarregar();
      }}
    />
  ) : <p>Total de {reais(fatura.total_centavos)}. Fale com o iziFood para pagar.</p>;
  return (
    <>
      {fatura.informada_em ? naChave : (
        <PagarPixAutomatico key={fatura.id} alvo={{ fatura: fatura.id }} centavos={fatura.total_centavos} manual={naChave} aoPagar={recarregar} />
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
    </>
  );
}

/** Assinar, acompanhar e renovar os 12 meses. */
function Anual({ plano, empresa, recarregar }: { plano: Plano; empresa: string; recarregar: () => Promise<void> }) {
  const [pagando, setPagando] = useState(false);
  const [erro, setErro] = useState("");
  const { anual } = plano;
  const aberta = anualAberta(plano);

  if (!anual) {
    if (!plano.mensalidade_centavos || !plano.anual_centavos) return null;
    const economia = plano.mensalidade_centavos * 12 - plano.anual_centavos;
    return (
      <section className="grupo">
        <div>
          <h3>Plano anual: {reais(plano.anual_centavos)}</h3>
          <p>
            Pague 12 meses de uma vez. Dá {reais(Math.round(plano.anual_centavos / 12))} por mês
            {economia > 0 && `, e você economiza ${reais(economia)} no ano`}.
          </p>
        </div>
        {aberta && (pagando || aberta.informada_em) ? (
          <>
            <Pagar plano={plano} fatura={aberta} recarregar={recarregar} />
            <small>
              {plano.gratis_ate ? `Os 12 meses começam em ${dataCompleta(aberta.anual_de!)}, depois dos seus dias grátis. ` : "Os 12 meses começam no dia do pagamento. "}
              Não renova sozinho: a gente avisa antes de acabar.
            </small>
          </>
        ) : (
          <BotaoAcao classe="secundario" acao={async () => {
            setErro("");
            try {
              await chamar("pedir_anual", { p_empresa_id: empresa });
              await recarregar();
              setPagando(true);
            } catch (e) {
              setErro((e as Error).message);
            }
          }}>Assinar o plano anual</BotaoAcao>
        )}
        {erro && <p className="erro" role="alert">{erro}</p>}
      </section>
    );
  }

  const conferindo = Boolean(aberta?.informada_em);
  return (
    <section className="grupo">
      <div>
        <h3>{conferindo ? "Conferindo a sua renovação" : anual.dias < 0 ? "Seu plano anual venceu" : "Plano anual"}</h3>
        <p>
          {anual.dias < 0
            ? conferindo ? "Sua loja está recebendo pedidos enquanto a gente confere o Pix." : `Ele valeu até ${dataCompleta(anual.ate)}. Sua loja não recebe pedidos novos até a renovação.`
            : `Vale até ${dataCompleta(anual.ate)}.${anual.dias <= 60 ? ` Ele ${venceEm(anual.dias)}.` : ""}`}
        </p>
      </div>
      {aberta && (anual.dias < 0 || pagando || conferindo ? (
        <>
          <Pagar plano={plano} fatura={aberta} recarregar={recarregar} />
          <small>
            {anual.dias < 0 ? "Os novos 12 meses começam no dia do pagamento." : `Os novos 12 meses começam em ${dataCompleta(aberta.anual_de!)}. Você não perde nenhum dia.`}
          </small>
        </>
      ) : (
        <button className="botao principal" onClick={() => setPagando(true)}>Renovar por {reais(aberta.total_centavos)}</button>
      ))}
    </section>
  );
}

export function JanelaPlano(props: { plano: Plano; empresa: string; aoFechar: () => void; recarregar: () => Promise<void> }) {
  const { plano } = props;
  const aberta = faturaAberta(plano);
  const outras = plano.faturas.filter((f) => f !== aberta && (f.anual_de ? f.paga_em && f.total_centavos > 0 : true));
  const cobra = Boolean(plano.comissao_bps || plano.mensalidade_centavos);
  const anual = <Anual plano={plano} empresa={props.empresa} recarregar={props.recarregar} />;

  return (
    <Janela espacada titulo="Plano e faturas" aoFechar={props.aoFechar}>
      {plano.anual?.vencido && anual}
      {aberta && (
        <section className="grupo">
          <div>
            <h3>Fatura de {nomeDoMes(aberta.mes)}</h3>
            <p>{situacaoFatura(aberta)}. {contaDaFatura(aberta)}.</p>
          </div>
          {plano.em_atraso && !plano.anual?.vencido && <p className="erro">Seu catálogo está fechado até o pagamento.</p>}
          <Pagar plano={plano} fatura={aberta} recarregar={props.recarregar} />
        </section>
      )}
      {!plano.anual?.vencido && plano.anual && anual}
      <section className="grupo">
        <h3>{plano.anual ? "Pedidos da lista" : "Seu plano"}</h3>
        <p>
          {plano.anual ? (plano.comissao_bps ? `A mensalidade já está paga. Por mês, você só paga ${descreverPrecos({ ...plano, mensalidade_centavos: 0 })}.` : "Você não paga comissão.")
            : !cobra ? "Você usa o iziFood de graça."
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
      {!plano.anual && anual}
      {outras.length > 0 && (
        <section className="grupo">
          <h3>Outras faturas</h3>
          <ul className="linhas">
            {outras.map((f) => (
              <li key={f.id} className="linha">
                <div><b>{nomeDaFatura(f)}</b><small>{f.anual_de ? `Paga. De ${dataCompleta(f.anual_de)} até ${dataCompleta(f.anual_ate!)}` : situacaoFatura(f)}</small></div>
                <b>{reais(f.total_centavos)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Janela>
  );
}
