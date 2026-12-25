import { UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { chamar, supabase, urlDaFoto } from "../lib/supabase";

/** Foto da pessoa, ou as iniciais enquanto ela não coloca uma. */
export function Avatar({ nome, foto, grande, medio }: { nome: string | null; foto?: string | null; grande?: boolean; medio?: boolean }) {
  const partes = (nome ?? "").trim().split(/\s+/);
  const iniciais = [...new Set([partes.at(0), partes.at(-1)])].map((p) => Array.from(p ?? "")[0]).join("");
  return (
    <span className={grande ? "avatar grande" : medio ? "avatar medio" : "avatar"} aria-hidden>
      {foto ? <img src={urlDaFoto(foto, "pessoas")} alt="" /> : iniciais ? iniciais.toUpperCase() : <UserRound />}
    </span>
  );
}

/** Fotos de quem trabalha com a pessoa logada, pela conta. */
export function useRostos(ids: string[]) {
  const [rostos, setRostos] = useState<Record<string, string | null>>({});
  const chave = ids.join();
  useEffect(() => {
    if (!chave) return;
    let vivo = true;
    // Sem as fotos, a lista continua útil com as iniciais.
    void supabase.from("contas").select("id, foto").in("id", chave.split(",")).then(({ data }) => {
      if (vivo && data) setRostos(Object.fromEntries(data.map((c) => [c.id, c.foto])));
    });
    return () => {
      vivo = false;
    };
  }, [chave]);
  return rostos;
}

/** Fotos de quem fez os pedidos em andamento, por pedido. Só de quem entrou na conta e colocou uma. */
export function useFotosDeQuemPediu(pedidos: string[]) {
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const chave = pedidos.join();
  useEffect(() => {
    if (!chave) return;
    let vivo = true;
    void chamar<{ pedido_id: string; foto: string }[]>("fotos_de_quem_pediu", { p_ids: chave.split(",") }).then((lista) => {
      if (vivo) setFotos(Object.fromEntries(lista.map((f) => [f.pedido_id, f.foto])));
    }, () => {});
    return () => {
      vivo = false;
    };
  }, [chave]);
  return fotos;
}
