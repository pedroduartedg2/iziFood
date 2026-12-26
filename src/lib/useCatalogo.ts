import { useCallback, useEffect, useMemo, useState } from "react";
import { enderecoDo, PAINEL_DEMO } from "./apps";
import { comPartes } from "./preco";
import { chamar, supabase } from "./supabase";
import type { Cardapio, Loja, Perfil, Produto } from "./tipos";

/** Loja e produtos do dono logado. loja: undefined carregando, null ainda sem catálogo. */
export function useCatalogo(perfil: Perfil) {
  const [loja, setLoja] = useState<Loja | null | undefined>();
  const [lista, setProdutos] = useState<Produto[]>([]);
  const produtos = useMemo(() => comPartes(lista, loja), [lista, loja]);
  const [falhou, setFalhou] = useState(false);
  const { id, tipo } = perfil;

  const recarregar = useCallback(async () => {
    if (tipo !== "empresa") return;
    const [l, p] = await Promise.all([
      supabase.from("lojas").select("*").eq("id", id).maybeSingle(),
      supabase.from("produtos").select("*").eq("loja_id", id).order("criado_em"),
    ]);
    setFalhou(Boolean(l.error || p.error));
    if (l.error || p.error) return;
    setLoja(l.data as Loja | null);
    setProdutos(p.data as Produto[]);
  }, [id, tipo]);
  useEffect(() => void recarregar(), [recarregar]);

  // O horário quem calcula é o banco, no fuso da loja. Aqui só mostramos.
  const [agora, setAgora] = useState<Pick<Cardapio, "aberta" | "abre"> | null>(null);
  useEffect(() => {
    if (!loja?.horarios) return setAgora(null);
    const conferir = () => chamar<Cardapio | null>("ver_loja", { p_slug: loja.slug }).then(setAgora, () => {});
    void conferir();
    const relogio = setInterval(conferir, 60_000);
    // A pausa acabou: não espera a próxima volta.
    const falta = loja.pausada_ate ? Date.parse(loja.pausada_ate) - Date.now() : 0;
    const volta = falta > 0 ? setTimeout(conferir, falta + 1000) : undefined;
    return () => {
      clearInterval(relogio);
      clearTimeout(volta);
    };
  }, [loja]);

  return { loja, agora, setLoja, produtos, setProdutos, falhou, recarregar };
}

export type Catalogo = ReturnType<typeof useCatalogo>;

export const linkDaLoja = (loja: Loja) => `${enderecoDo("cliente")}/${PAINEL_DEMO ? `demo/${PAINEL_DEMO}` : loja.slug}`;
