import { FunctionsHttpError } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

/** A conta do Mercado Pago que a loja ligou. */
export interface ContaMp {
  conta: string;
  ligada_em: string;
  /** Aceita cartão de crédito no app. */
  credito: boolean;
}

/** Função pix. Lança um Error com a mensagem em português que ela devolve. */
export async function chamarPix<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>("pix", { body: corpo });
  if (!error) return data as T;
  if (!(error instanceof FunctionsHttpError)) throw new Error("Sem conexão. Confira sua internet e tente de novo.");
  const { erro } = (await error.context.json().catch(() => ({}))) as { erro?: string };
  throw new Recusa(erro ?? "Não deu certo agora. Tente de novo em instantes.");
}
export class Recusa extends Error {}

/** manual: o Pix automático não está disponível agora, e quem recebe confere no próprio banco. */
export type Situacao = "carregando" | "esperando" | "manual" | "paga" | "fechada";
type Resposta = { situacao: Exclude<Situacao, "carregando"> | "criando"; codigo?: string };

/** Pede o código e acompanha até cair. O alvo é o token de quem pediu, o id de um pedido do balcão ou o de uma fatura. */
export type AlvoDaCobranca = { token: string } | { pedido: string } | { fatura: string };
export function useCobranca(alvo: AlvoDaCobranca) {
  const [cobranca, setCobranca] = useState<{ situacao: Situacao; codigo?: string }>({ situacao: "carregando" });
  const chave = JSON.stringify(alvo);
  const pedindo = useRef(false);

  const conferir = useCallback(async () => {
    if (pedindo.current) return;
    pedindo.current = true;
    try {
      const r = await chamarPix<Resposta>({ acao: "cobrar", ...JSON.parse(chave) });
      if (r.situacao !== "criando") setCobranca({ situacao: r.situacao, codigo: r.codigo });
    } catch (e) {
      // Sem internet, a próxima volta tenta de novo. Um código que já está na tela continua valendo.
      if (e instanceof Recusa) setCobranca((c) => (c.codigo ? c : { situacao: "manual" }));
    } finally {
      pedindo.current = false;
    }
  }, [chave]);

  const { situacao } = cobranca;
  const andando = situacao === "carregando" || situacao === "esperando";
  useEffect(() => {
    if (!andando) return;
    const seVisivel = () => document.visibilityState === "visible" && void conferir();
    seVisivel();
    const relogio = setInterval(seVisivel, situacao === "carregando" ? 2_000 : 6_000);
    // Quem volta do app do banco quer a resposta na hora.
    document.addEventListener("visibilitychange", seVisivel);
    return () => {
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", seVisivel);
    };
  }, [andando, situacao, conferir]);

  return cobranca;
}
