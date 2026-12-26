/** A janela da Meta onde a loja conecta o número que já usa no WhatsApp Business. */
interface FB {
  init: (o: object) => void;
  login: (volta: (r: { authResponse?: { code?: string } | null }) => void, o: object) => void;
}
declare global {
  interface Window { FB?: FB }
}

/** Do servidor: só vem quando a Meta já liberou o iziFood. */
export interface AppDaMeta { app: string; config: string; versao: string }

let carregando: Promise<FB> | undefined;
/** Carrega antes do toque: aberta depois de uma espera, a janela é bloqueada pelo navegador. */
export function carregarMeta({ app, versao }: AppDaMeta): Promise<FB> {
  carregando ??= new Promise<FB>((pronto, falhou) => {
    const script = document.createElement("script");
    script.src = "https://connect.facebook.net/pt_BR/sdk.js";
    script.async = true;
    script.crossOrigin = "anonymous";
    script.onload = () => {
      window.FB!.init({ appId: app, autoLogAppEvents: false, xfbml: false, version: versao });
      pronto(window.FB!);
    };
    script.onerror = () => {
      carregando = undefined;
      script.remove();
      falhou(new Error("Não consegui abrir a página da Meta. Desligue o bloqueador de anúncios e tente de novo."));
    };
    document.head.append(script);
  });
  return carregando;
}

/** Devolve o que o servidor precisa para terminar. null: a pessoa fechou a janela. */
export function conectarZap(fb: FB, config: string): Promise<{ codigo: string; conta: string } | null> {
  return new Promise((pronto) => {
    // A conta chega por mensagem e o código, pela volta da janela, em qualquer ordem.
    let conta: string | undefined;
    let codigo: string | undefined;
    const terminar = (r: { codigo: string; conta: string } | null) => {
      window.removeEventListener("message", ouvir);
      pronto(r);
    };
    const conferir = () => void (codigo && conta && terminar({ codigo, conta }));
    function ouvir({ origin, data }: MessageEvent) {
      if (!/^https:\/\/([a-z0-9-]+\.)*facebook\.com$/.test(origin) || typeof data !== "string") return;
      try {
        const m = JSON.parse(data) as { type?: string; data?: { waba_id?: string } };
        if (m.type === "WA_EMBEDDED_SIGNUP" && m.data?.waba_id) conta = m.data.waba_id;
        conferir();
      } catch { /* a página deles manda outras mensagens */ }
    }
    window.addEventListener("message", ouvir);
    fb.login((r) => {
      codigo = r.authResponse?.code;
      if (!codigo) return terminar(null);
      conferir();
      setTimeout(() => terminar(null), 5000); // sem a conta, não dá para continuar
    }, {
      config_id: config, response_type: "code", override_default_response_type: true,
      extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
    });
  });
}
