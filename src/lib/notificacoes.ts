import { ESTE_APP, ICONE, PAINEL_DEMO } from "./apps";
import { etiqueta } from "./destino";
import { useSyncExternalStore } from "react";
import { chamar } from "./supabase";
import type { Aviso } from "./tipos";

export type SituacaoNotificacao = "ativa" | "pedir" | "bloqueada" | "instalar" | "indisponivel";

export function situacaoNotificacao(): SituacaoNotificacao {
  if (PAINEL_DEMO) return "indisponivel";
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    // No iPhone, notificação web só existe com o app na tela de início.
    return /iPhone|iPad/.test(navigator.userAgent) ? "instalar" : "indisponivel";
  }
  if (Notification.permission === "granted") return "ativa";
  return Notification.permission === "denied" ? "bloqueada" : "pedir";
}

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** A inscrição deste navegador no push, ou null se ele não tem, ou se a pessoa não deixou. */
async function inscrever() {
  if (situacaoNotificacao() !== "ativa" || !("PushManager" in window)) return null;
  const chave = await chamar<string | null>("chave_push");
  if (!chave) return null;
  const sw = await navigator.serviceWorker.ready;
  const inscricao =
    (await sw.pushManager.getSubscription()) ??
    (await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(chave) }));
  const { endpoint, keys } = inscricao.toJSON();
  return { p_endpoint: endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth };
}

/** Liga este aparelho ao usuário atual, para o push chegar mesmo com o app fechado, e só no app certo. */
export async function registrarAparelho() {
  const inscricao = await inscrever();
  if (inscricao) await chamar("registrar_dispositivo", { ...inscricao, p_app: ESTE_APP });
}

/** Liga este aparelho a um pedido, para quem não tem conta. Devolve se vai avisar. */
export async function acompanharPedido(token: string) {
  const inscricao = await inscrever();
  if (inscricao) await chamar("avisar_meu_pedido", { p_token: token, ...inscricao });
  return Boolean(inscricao);
}

/** Ao sair da conta, para o próximo usuário do aparelho não receber avisos de outra pessoa. */
export async function desligarAparelho() {
  const sw = await navigator.serviceWorker?.getRegistration();
  const inscricao = await sw?.pushManager?.getSubscription();
  if (!inscricao) return;
  await chamar("remover_dispositivo", { p_endpoint: inscricao.endpoint });
  await inscricao.unsubscribe();
}

let audio: AudioContext | undefined;
const ouvintes = new Set<() => void>();
function abrirSom() {
  if (audio) return audio;
  audio = new AudioContext();
  // Uma ligação ou o celular bloqueado também param o som, e ele não volta sozinho.
  audio.onstatechange = () => ouvintes.forEach((avisar) => avisar());
  return audio;
}
// Navegadores só liberam som depois de um toque na tela.
document.addEventListener("pointerdown", () => void abrirSom().resume(), { passive: true });

/** Se o toque dos avisos vai sair agora. Em alguns aparelhos o som já nasce ligado; nos outros, espera um toque. */
export function useSom() {
  return useSyncExternalStore((avisar) => {
    ouvintes.add(avisar);
    abrirSom();
    const aoVoltar = () => document.visibilityState === "visible" && void audio?.resume().catch(() => {});
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      ouvintes.delete(avisar);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, () => audio?.state === "running");
}

export function tocar() {
  if (audio?.state !== "running") return;
  [660, 880].forEach((frequencia, i) => {
    const inicio = audio!.currentTime + i * 0.18;
    const nota = audio!.createOscillator();
    const volume = audio!.createGain();
    nota.frequency.value = frequencia;
    volume.gain.setValueAtTime(0.25, inicio);
    volume.gain.exponentialRampToValueAtTime(0.001, inicio + 0.3);
    nota.connect(volume).connect(audio!.destination);
    nota.start(inicio);
    nota.stop(inicio + 0.3);
  });
}

/** Alerta com o app aberto. A notificação fica com o push: no iPhone, as duas apareceriam, mesmo com a mesma tag. */
export async function alertar(aviso: Aviso) {
  tocar();
  navigator.vibrate?.([200, 100, 200]);
  if (document.visibilityState === "visible" || situacaoNotificacao() !== "ativa") return;
  const sw = await navigator.serviceWorker.ready;
  if (await sw.pushManager?.getSubscription()) return;
  await sw.showNotification(aviso.titulo, {
    body: aviso.corpo,
    tag: etiqueta(aviso),
    icon: ICONE,
  });
}
