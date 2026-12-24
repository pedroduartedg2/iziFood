import { useEffect, useState } from "react";
import type { Tabela } from "./simulador";
import { chamar } from "./supabase";

const GUARDADO = "izi.precos";
function guardado(): Tabela | null {
  try {
    return JSON.parse(localStorage.getItem(GUARDADO) ?? "null") as Tabela | null;
  } catch {
    return null;
  }
}

/** A tabela de preço que vale hoje. O último valor fica no aparelho, para a apresentação abrir com internet ruim. */
export function usePrecos() {
  const [precos, setPrecos] = useState(guardado);
  const [carregou, setCarregou] = useState(false);
  useEffect(() => {
    void chamar<Tabela>("precos").then((novos) => {
      setPrecos(novos);
      try {
        localStorage.setItem(GUARDADO, JSON.stringify(novos));
      } catch { /* sem espaço ou navegação privada: segue sem guardar */ }
    }, () => {}).finally(() => setCarregou(true));
  }, []);
  return { precos, carregou };
}
