import type { Session } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import {
  type DadosCliente, esquecerCliente, esquecerPedidos, gravarAbreNoPainel, gravarCliente, lerCliente, lerPedidos,
} from "./aparelho";
import { completarConta } from "./entrada";
import { desligarAparelho } from "./notificacoes";
import { chamar, supabase } from "./supabase";

/** usuario: undefined enquanto confere, null para quem não entrou. */
export function useSessao() {
  const [sessao, setSessao] = useState<Session | null>();
  /** Chegou pelo link do e-mail para trocar a senha. */
  const [recuperando, setRecuperando] = useState(false);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((evento, nova) => {
      setSessao(nova);
      if (evento === "PASSWORD_RECOVERY") setRecuperando(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return { usuario: sessao === undefined ? undefined : sessao?.user.id ?? null, recuperando, setRecuperando };
}

const guardar = (d: Partial<DadosCliente>) => chamar("guardar_entrega", {
  p_nome: d.nome, p_telefone: d.telefone, p_endereco: d.endereco ?? "", p_bairro: d.bairro ?? "",
  p_cidade: d.cidade ?? null, p_complemento: d.complemento ?? "",
});

/** Guarda o endereço na conta, se a pessoa entrou. Sem internet, vai na próxima vez. */
export async function guardarEntrega(dados: Partial<DadosCliente>) {
  const { data } = await supabase.auth.getSession();
  if (data.session) await guardar(dados).catch((e) => console.error("conta", e));
}

/** Junta o que está neste aparelho com o que está na conta. */
export async function sincronizarConta() {
  const { data } = await supabase.auth.getSession();
  if (data.session) await completarConta(data.session.user).catch((e) => console.error("conta", e));
  const p_tokens = lerPedidos().map((p) => p.token);
  const [, daConta] = await Promise.all([
    p_tokens.length ? chamar("guardar_pedidos", { p_tokens }) : null,
    chamar<Omit<DadosCliente, "cidade"> & { cidade: string | null } | null>("minha_entrega"),
  ]);
  const daqui = lerCliente();
  if (daConta && (daConta.endereco || !daqui.endereco)) gravarCliente({ ...daConta, cidade: daConta.cidade ?? undefined });
  else if (daqui.nome && daqui.telefone) await guardar(daqui);
}

export async function sairDaConta(usuario: string) {
  // Offline, o entregador para de ser chamado depois de sair.
  await supabase.from("perfis").update({ online: false }).eq("id", usuario).eq("online", true);
  await desligarAparelho().catch((e) => console.error("push", e));
  // O que está na conta sai do aparelho, para a próxima pessoa não ver. Sem internet, fica: ainda pode não estar guardado.
  try {
    await sincronizarConta();
    esquecerPedidos(await chamar<string[]>("guardar_pedidos", { p_tokens: lerPedidos().map((p) => p.token) }));
    esquecerCliente();
  } catch (e) {
    console.error("conta", e);
  }
  gravarAbreNoPainel(false);
  await supabase.auth.signOut();
}
