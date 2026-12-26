import { useEffect, useState } from "react";

/** Enquanto a loja está atendendo, a tela não apaga sozinha: apagada, o navegador para o som. */
export function useTelaAcesa(ligada: boolean) {
  useEffect(() => {
    if (!ligada || !("wakeLock" in navigator)) return;
    let trava: WakeLockSentinel | undefined;
    let fim = false;
    // O navegador solta a trava quando a pessoa troca de app, então ela é pedida de novo na volta.
    const pedir = async () => {
      if (document.visibilityState !== "visible" || (trava && !trava.released)) return;
      const nova = await navigator.wakeLock.request("screen").catch(() => undefined); // com pouca bateria, o aparelho recusa
      if (fim) return void nova?.release();
      trava = nova;
    };
    void pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => {
      fim = true;
      document.removeEventListener("visibilitychange", pedir);
      void trava?.release();
    };
  }, [ligada]);
}

/** Desenha a tela de novo de tempos em tempos, para "há 12 min" não ficar parado. */
export function useRelogio(ligado: boolean, segundos = 20) {
  const [, andar] = useState(0);
  useEffect(() => {
    if (!ligado) return;
    const relogio = setInterval(() => andar((n) => n + 1), segundos * 1000);
    return () => clearInterval(relogio);
  }, [ligado, segundos]);
}
