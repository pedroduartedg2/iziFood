import { useCallback, useEffect, useRef, useState } from "react";
import { gravarPedidos, lerPedidos } from "./aparelho";
import { chamar } from "./supabase";
import { finalizado, type MeuPedido } from "./tipos";

const INTERVALO = 15_000;
// Fica entre uma tela e outra, para a lista não piscar ao voltar.
let ultima: { usuario: string | null; pedidos: MeuPedido[] } | null = null;

/** Os pedidos deste aparelho e os da conta. null enquanto carrega pela primeira vez. */
export function usePedidos(usuario: string | null | undefined) {
  const [pedidos, setPedidos] = useState<MeuPedido[] | null>(() => ultima?.pedidos ?? (lerPedidos().length ? null : []));
  const vez = useRef(0);

  const recarregar = useCallback(async () => {
    if (usuario === undefined) return;
    const minha = ++vez.current;
    const daqui = lerPedidos();
    let lista: MeuPedido[] = [];
    if (daqui.length || usuario) {
      try {
        lista = await chamar<MeuPedido[]>("meus_pedidos", { p_tokens: daqui.map((p) => p.token) });
      } catch {
        return; // sem conexão: fica o que já estava na tela, e tenta de novo depois
      }
      if (minha !== vez.current) return;
      lista = lista.map((p) => ({ ...p, sacola: p.sacola ?? daqui.find((d) => d.token === p.token)?.itens ?? null }));
      if (usuario) {
        gravarPedidos(lista.filter((p) => p.loja_slug).map((p) => ({
          token: p.token, loja: p.loja_nome, slug: p.loja_slug!, quando: p.criado_em, itens: p.sacola ?? [],
        })));
      }
    }
    ultima = { usuario, pedidos: lista };
    setPedidos(lista);
  }, [usuario]);

  useEffect(() => {
    if (usuario === undefined) return;
    if (ultima && ultima.usuario !== usuario) {
      ultima = null;
      if (usuario) setPedidos(null);
    }
    void recarregar();
  }, [usuario, recarregar]);

  const andando = !pedidos || pedidos.some((p) => !finalizado(p.status));
  useEffect(() => {
    const seVisivel = () => document.visibilityState === "visible" && void recarregar();
    const relogio = andando ? setInterval(seVisivel, INTERVALO) : undefined;
    document.addEventListener("visibilitychange", seVisivel);
    return () => {
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", seVisivel);
    };
  }, [andando, recarregar]);

  return { pedidos, recarregar };
}
