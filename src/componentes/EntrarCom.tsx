import { type ReactNode, useEffect, useState } from "react";
import { entrarCom, type Meio, type Provedor, PROVEDORES, provedoresLigados, ultimoMeio } from "../lib/entrada";

const SIMBOLOS: Record<Provedor, ReactNode> = {
  google: (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  ),
  facebook: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path fill="#1877F2" d="M24 12a12 12 0 1 0-13.88 11.85v-8.38H7.08V12h3.04V9.36c0-3 1.8-4.67 4.54-4.67 1.31 0 2.68.23 2.68.23v2.96h-1.5c-1.5 0-1.96.93-1.96 1.88V12h3.33l-.53 3.47h-2.8v8.38A12 12 0 0 0 24 12z" />
    </svg>
  ),
  apple: (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path fill="currentColor" d="M17.05 12.54c-.02-2.3 1.88-3.41 1.97-3.46-1.08-1.57-2.75-1.79-3.34-1.81-1.42-.15-2.78.84-3.5.84-.72 0-1.84-.82-3.02-.8-1.55.02-2.99.9-3.79 2.29-1.62 2.81-.41 6.96 1.16 9.24.77 1.11 1.69 2.36 2.9 2.32 1.16-.05 1.6-.75 3.01-.75s1.8.75 3.03.73c1.25-.02 2.04-1.14 2.81-2.25.88-1.29 1.25-2.54 1.27-2.6-.03-.01-2.44-.94-2.46-3.71zM14.74 5.8c.64-.78 1.07-1.85.95-2.92-.92.04-2.04.61-2.7 1.39-.59.69-1.11 1.78-.97 2.83 1.03.08 2.08-.52 2.72-1.3z" />
    </svg>
  ),
};

/** A etiqueta de quem já entrou neste aparelho por este meio. */
export const UltimoLogin = ({ meio }: { meio: Meio }) => {
  const [ultimo] = useState(ultimoMeio);
  return ultimo === meio ? <span className="ultimo-login">Último login</span> : null;
};

/** Entrar sem senha, pelas contas que a pessoa já tem. Só aparece o que está ligado no Supabase. */
export function EntrarCom({ volta, aoFalhar, aoTer }: { volta: string; aoFalhar: () => void; aoTer: () => void }) {
  const [ligados, setLigados] = useState<Provedor[]>([]);
  const [saindo, setSaindo] = useState(false);
  useEffect(() => {
    let vale = true;
    void provedoresLigados().then((p) => {
      if (!vale || !p.length) return;
      setLigados(p);
      aoTer();
    });
    // Voltar pelo botão do navegador reabre a página como estava.
    const voltou = () => setSaindo(false);
    window.addEventListener("pageshow", voltou);
    return () => {
      vale = false;
      window.removeEventListener("pageshow", voltou);
    };
  }, [aoTer]);

  if (!ligados.length) return null;
  return (
    <div className="entrar-com">
      {ligados.map((p) => (
        <button key={p} type="button" className="botao secundario" disabled={saindo} onClick={async () => {
          setSaindo(true);
          if (await entrarCom(p, volta)) return;
          setSaindo(false);
          aoFalhar();
        }}>
          {SIMBOLOS[p]} Continuar com {PROVEDORES[p]} <UltimoLogin meio={p} />
        </button>
      ))}
      <p className="ou">ou com e-mail <UltimoLogin meio="email" /></p>
    </div>
  );
}
