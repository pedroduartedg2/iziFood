import { ESTE_APP } from "./apps";
import { supabase } from "./supabase";
import type { Aviso } from "./tipos";

/** A etiqueta da notificação do celular: diz o pedido e o tipo do aviso. A função enviar-push monta igual. */
export const etiqueta = (a: Pick<Aviso, "pedido_id" | "tipo">) => `${a.pedido_id}-${a.tipo}`;

/** O aviso por trás da notificação tocada. Sem conexão, vai com o que a etiqueta já conta. */
export async function acharAviso(texto: string): Promise<Aviso | null> {
  const [, pedido, tipo] = /^(null|[0-9a-f-]{36})-([a-z_]+)$/.exec(texto) ?? [];
  if (!pedido || !tipo) return null;
  const pedido_id = pedido === "null" ? null : pedido;
  let busca = supabase.from("avisos").select("*").eq("tipo", tipo);
  busca = pedido_id ? busca.eq("pedido_id", pedido_id) : busca.is("pedido_id", null);
  if (ESTE_APP !== "cliente") busca = busca.eq("app", ESTE_APP);
  const { data } = await busca.order("id", { ascending: false }).limit(1).maybeSingle();
  return (data as Aviso | null) ?? { id: 0, empresa_id: null, pedido_id, tipo, titulo: "", corpo: "", lido_em: null, criado_em: "" };
}

/** Avisos de quem opera o iziFood se resolvem na administração, e não no painel da loja. */
export const doAdmin = ({ tipo, pedido_id, empresa_id }: Aviso) =>
  ["novo_cadastro", "fatura_informada", "fatura_paga", "fatura_recusada", "anual_loja"].includes(tipo) || (tipo === "acerto" && !pedido_id && !empresa_id);

/** Leva até o pedido e pisca o contorno, para a pessoa achar qual é entre os outros. */
export function mostrarNaTela(e: HTMLElement) {
  e.scrollIntoView({ block: e.offsetHeight > window.innerHeight - 200 ? "start" : "center" });
  e.tabIndex = -1;
  e.focus({ preventScroll: true });
  const cor = getComputedStyle(e).getPropertyValue("--marca");
  e.animate([
    { outline: `3px solid ${cor}`, outlineOffset: "-3px" },
    { outline: `3px solid ${cor}`, outlineOffset: "-3px", offset: 0.6 },
    { outline: "3px solid transparent", outlineOffset: "-3px" },
  ], 2500);
}
