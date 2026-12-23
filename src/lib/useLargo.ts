import { useSyncExternalStore } from "react";

/** O mesmo limite das regras de computador em estilo.css. */
const tela = window.matchMedia("(min-width: 960px)");
const ouvir = (mudou: () => void) => {
  tela.addEventListener("change", mudou);
  return () => tela.removeEventListener("change", mudou);
};

/** Tela de computador: cabe uma segunda coluna. */
export const useLargo = () => useSyncExternalStore(ouvir, () => tela.matches);
