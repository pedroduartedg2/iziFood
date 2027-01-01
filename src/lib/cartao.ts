import { useCallback, useEffect, useRef, useState } from "react";
import { chamarPix } from "./mercadoPago";
import { Recusa } from "./supabase";

/**
 * pronto: pode digitar o cartão. verificar: o banco pediu uma confirmação. analise: esperando a resposta.
 * limite: tentativas demais. indisponivel: a loja não recebe cartão agora.
 */
type Situacao = "carregando" | "pronto" | "verificar" | "analise" | "limite" | "indisponivel" | "paga" | "fechada";
interface Estado {
  situacao: Situacao;
  /** Endereço da confirmação do banco. */
  codigo?: string;
  motivo?: string | null;
}

export interface DadosDoCartao {
  token: string;
  bandeira: string;
  email: string;
  documento?: { type: string; number: string };
  aparelho?: string;
  /** Os 4 últimos números, só para mostrar. */
  final?: string;
  /** Guarda na conta de quem está pagando, se o pagamento passar. */
  guardar?: boolean;
}
/** Pagar com um cartão que já está guardado: o token leva só o código de segurança. */
export interface CodigoDoCartao {
  token: string;
  guardado: string;
  aparelho?: string;
}

export interface CartaoGuardado {
  id: string;
  /** Como o Mercado Pago chama este cartão. */
  mp: string;
  bandeira: string;
  final: string;
  /** Do código de segurança: 3 ou 4. */
  digitos: number;
  validade: string;
  vencido: boolean;
  loja: string;
}
const BANDEIRAS: Record<string, string> = { visa: "Visa", master: "Mastercard", elo: "Elo", hipercard: "Hipercard", amex: "American Express" };
export const nomeDoCartao = (c: CartaoGuardado) => `${BANDEIRAS[c.bandeira] ?? "Cartão"} final ${c.final}`;

const MOTIVOS: [RegExp, string][] = [
  [/insufficient|amount_limit/, "O cartão não tem limite para este valor."],
  [/bad_filled|invalid_card_token/, "Algum dado do cartão não confere. Revise e tente de novo."],
  [/call_for_authorize/, "O banco quer confirmar com você. Autorize no app do banco e tente de novo."],
  [/card_disabled/, "Este cartão está bloqueado. Fale com o banco ou use outro."],
  [/3ds|challenge|expired/, "A confirmação do banco não foi concluída. Tente de novo."],
];
export const textoDaRecusa = (motivo: string) =>
  MOTIVOS.find(([regra]) => regra.test(motivo))?.[1] ?? "O banco não aprovou este cartão. Tente outro ou pague de outro jeito.";

/** Acompanha o pagamento de um pedido no cartão, do formulário até a resposta. */
export function useCartao(token: string) {
  const [estado, setEstado] = useState<Estado>({ situacao: "carregando" });
  const ocupado = useRef(false);

  const conferir = useCallback(async () => {
    if (ocupado.current) return;
    ocupado.current = true;
    try {
      setEstado(await chamarPix<Estado>({ acao: "cartao", token }));
    } catch (e) {
      // Sem internet, a próxima volta tenta de novo.
      if (e instanceof Recusa) setEstado((antes) => (antes.situacao === "carregando" ? { situacao: "indisponivel" } : antes));
    } finally {
      ocupado.current = false;
    }
  }, [token]);

  /** Lança um Error se os dados não chegaram lá. */
  const pagar = useCallback(async (cartao: DadosDoCartao | CodigoDoCartao) => {
    ocupado.current = true;
    try {
      setEstado(await chamarPix<Estado>({ acao: "cartao", token, cartao }));
    } finally {
      ocupado.current = false;
    }
  }, [token]);

  const { situacao } = estado;
  const andando = situacao === "carregando" || situacao === "verificar" || situacao === "analise";
  useEffect(() => {
    if (!andando) return;
    const seVisivel = () => document.visibilityState === "visible" && void conferir();
    seVisivel();
    const relogio = setInterval(seVisivel, situacao === "carregando" ? 2_000 : 5_000);
    // Quem volta do app do banco quer a resposta na hora.
    document.addEventListener("visibilitychange", seVisivel);
    return () => {
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", seVisivel);
    };
  }, [andando, situacao, conferir]);

  return { ...estado, pagar, conferir };
}

// --------------------------------------------------------------- formulário do Mercado Pago (Card Payment Brick)

interface Formulario {
  token: string;
  payment_method_id: string;
  payer: { email?: string; identification?: { type?: string; number?: string } };
}
export interface Brick {
  unmount: () => void;
}
interface CampoDeles extends Brick {
  mount: (id: string) => CampoDeles;
  on: (evento: "ready", ouvir: () => void) => void;
}
interface MercadoPago {
  fields: {
    create: (tipo: "securityCode", ajustes: object) => CampoDeles;
    createCardToken: (dados: { cardId: string }) => Promise<{ id: string } | undefined>;
  };
  bricks: () => { create: (tipo: "cardPayment", id: string, ajustes: object) => Promise<Brick | null> };
}
declare global {
  interface Window {
    MercadoPago?: new (chave: string, opcoes: { locale: string }) => MercadoPago;
    MP_DEVICE_SESSION_ID?: string;
  }
}

let script: Promise<void> | null = null;
/** Só entra na página de quem vai pagar com cartão. */
function carregarScript() {
  script ??= new Promise<void>((pronto, falhou) => {
    const novo = document.createElement("script");
    novo.src = "https://sdk.mercadopago.com/js/v2";
    novo.onload = () => pronto();
    novo.onerror = () => {
      novo.remove();
      script = null;
      falhou(new Error("O formulário do cartão não abriu."));
    };
    document.head.append(novo);
  });
  return script;
}

export async function abrirFormulario(p: {
  /** id do elemento onde o formulário entra. */
  onde: string;
  chave: string;
  centavos: number;
  email?: string;
  /** O que o botão diz. Sem nada, "Pagar". */
  botao?: string;
  aoAbrir: () => void;
  aoFalhar: () => void;
  aoEnviar: (dados: DadosDoCartao) => Promise<void>;
}): Promise<Brick> {
  await carregarScript();
  const cor = (nome: string) => getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
  const brick = await new window.MercadoPago!(p.chave, { locale: "pt-BR" }).bricks().create("cardPayment", p.onde, {
    initialization: { amount: p.centavos / 100, payer: p.email ? { email: p.email } : undefined },
    customization: {
      paymentMethods: { minInstallments: 1, maxInstallments: 1, types: { excluded: ["debit_card", "prepaid_card"] } },
      visual: {
        hideFormTitle: true,
        texts: { formSubmit: p.botao ?? "Pagar" },
        style: {
          customVariables: {
            textPrimaryColor: cor("--tinta"), textSecondaryColor: cor("--cinza"),
            formBackgroundColor: "#ffffff", inputBackgroundColor: "#ffffff",
            baseColor: cor("--limao"), baseColorFirstVariant: cor("--limao-forte"), baseColorSecondVariant: cor("--limao-forte"),
            buttonTextColor: cor("--sobre-limao"), outlinePrimaryColor: cor("--marca"), outlineSecondaryColor: cor("--borda"),
            errorColor: cor("--erro"), borderRadiusSmall: "10px", borderRadiusMedium: "10px", borderRadiusLarge: "14px", formPadding: "0px",
            inputVerticalPadding: "12px", inputHorizontalPadding: "14px",
          },
        },
      },
    },
    callbacks: {
      onReady: p.aoAbrir,
      onError: (erro: { type?: string; message?: string }) => {
        if (erro.type === "critical") p.aoFalhar();
      },
      onSubmit: ({ token, payment_method_id, payer }: Formulario, mais?: { lastFourDigits?: string }) => {
        const { type, number } = payer.identification ?? {};
        return p.aoEnviar({
          token, bandeira: payment_method_id, email: payer.email ?? p.email ?? "",
          documento: type && number ? { type, number } : undefined,
          aparelho: window.MP_DEVICE_SESSION_ID, final: mais?.lastFourDigits,
        });
      },
    },
  });
  // Quando não consegue montar, ele devolve null em vez de lançar.
  if (!brick) throw new Error("O formulário do cartão não abriu.");
  return brick;
}

export interface CampoCodigo extends Brick {
  /** Lança um Error se o código não estiver completo. */
  gerar: () => Promise<Omit<CodigoDoCartao, "guardado">>;
}
/** O campo do código de segurança também é deles: o código não passa por aqui. */
export async function abrirCodigo(p: { onde: string; chave: string; cartao: CartaoGuardado; aoAbrir: () => void }): Promise<CampoCodigo> {
  await carregarScript();
  const { fields } = new window.MercadoPago!(p.chave, { locale: "pt-BR" });
  const campo = fields.create("securityCode", { placeholder: "0".repeat(p.cartao.digitos), style: { fontSize: "18px", height: "46px" } });
  campo.on("ready", p.aoAbrir);
  campo.mount(p.onde);
  return {
    unmount: () => campo.unmount(),
    gerar: async () => {
      const token = await fields.createCardToken({ cardId: p.cartao.mp }).catch(() => undefined);
      if (!token) throw new Error(`Confira os ${p.cartao.digitos} números do código de segurança e tente de novo.`);
      return { token: token.id, aparelho: window.MP_DEVICE_SESSION_ID };
    },
  };
}
