import { useSyncExternalStore } from "react";
import { lerFechouInstalar } from "./aparelho";

/** Chrome, Edge e Android avisam quando dá para instalar com um toque. O TypeScript não conhece este evento. */
interface ConviteDoNavegador extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let convite: ConviteDoNavegador | null = null;
let acabou = false;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

// Não cancelamos o evento: o navegador também pode sugerir do jeito dele.
window.addEventListener("beforeinstallprompt", (e) => {
  convite = e as ConviteDoNavegador;
  avisar();
});
window.addEventListener("appinstalled", () => {
  convite = null;
  acabou = true;
  avisar();
});

/** Aberto pelo ícone, e não pelo navegador. */
export const abertoComoApp = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

const agente = navigator.userAgent;
/** O iPad se apresenta como Mac, mas tem tela de toque. */
export const EH_IOS = /iPhone|iPad|iPod/.test(agente) || (/Macintosh/.test(agente) && navigator.maxTouchPoints > 1);

export type Caminho = "ios" | "dentro-de-app" | "android" | "mac" | "firefox" | "computador";
/** O passo a passo certo para este navegador. */
export const caminho = (): Caminho => {
  // Instagram e Facebook abrem links num navegador próprio, que não instala nada.
  if (/Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly/.test(agente)) return "dentro-de-app";
  if (EH_IOS) return "ios";
  if (/Android/.test(agente)) return "android";
  if (/Firefox/.test(agente)) return "firefox";
  return /Macintosh/.test(agente) && !/Chrome|Edg/.test(agente) ? "mac" : "computador";
};

const situacao = () => (abertoComoApp() ? "instalado" : acabou ? "acabou" : convite ? "um-toque" : "passo-a-passo");

export function useInstalacao() {
  return useSyncExternalStore((f) => {
    ouvintes.add(f);
    return () => void ouvintes.delete(f);
  }, situacao);
}

/** Abre a pergunta do próprio navegador. false: aqui não dá, mostre o passo a passo. */
export async function instalarComUmToque() {
  if (!convite) return false;
  const este = convite;
  await este.prompt();
  await este.userChoice;
  convite = null; // cada convite só vale uma vez, e o navegador manda outro se puder
  avisar();
  return true;
}

const DIAS_SEM_INSISTIR = 14;
/** O botão flutuante só aparece onde dá para instalar, e some por um tempo quando a pessoa fecha. */
export const podeConvidar = (agora: ReturnType<typeof situacao>) =>
  (agora === "um-toque" || (agora === "passo-a-passo" && ["ios", "dentro-de-app"].includes(caminho())))
  && Date.now() - lerFechouInstalar() > DIAS_SEM_INSISTIR * 86_400_000;
