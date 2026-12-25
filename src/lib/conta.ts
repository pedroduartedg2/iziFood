import type { Session } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import {
  type Cliente, type ClienteGuardado, esquecerCliente, esquecerPedidos, gravarAbreNoPainel, gravarCliente, lerCliente, lerPedidos,
  mesmoLugar, montarCliente, soltar,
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

async function levarParaConta(cliente: Cliente) {
  const { nome, telefone, endereco, bairro, cidade, complemento, enderecos } = soltar(cliente);
  await chamar("guardar_entrega", {
    p_nome: nome, p_telefone: telefone, p_endereco: endereco, p_bairro: bairro, p_cidade: cidade ?? null, p_complemento: complemento,
    p_enderecos: enderecos.map(({ naConta: _, ...e }) => e),
  });
  gravarCliente({ ...cliente, enderecos: enderecos.map((e) => ({ ...e, naConta: true })) });
}

/**
 * Junta os endereços daqui com os da conta. O que só está aqui e já foi para a conta é o que outro aparelho apagou.
 * mudou: acabou de mexer aqui, então o contato e a ordem daqui valem.
 */
async function juntarEnderecos(mudou: boolean, apagado?: string) {
  const guardado = await chamar<ClienteGuardado | null>("minha_entrega");
  const daqui = lerCliente();
  if (!guardado) {
    if (daqui.nome && daqui.telefone) await levarParaConta(daqui);
    return;
  }
  const conta = montarCliente(guardado);
  const ids = new Set(guardado.enderecos?.map((e) => e.id));
  const novos = daqui.enderecos.filter((e) => !e.naConta && (ids.has(e.id) || !conta.enderecos.some((c) => mesmoLugar(c, e))));
  const daConta = conta.enderecos.filter((c) => c.id !== apagado && !novos.some((e) => e.id === c.id))
    .map((c) => ({ ...c, naConta: ids.has(c.id) }));
  const juntos: Cliente = {
    nome: (mudou && daqui.nome) || conta.nome, telefone: (mudou && daqui.telefone) || conta.telefone, enderecos: [...novos, ...daConta],
  };
  gravarCliente(juntos);
  if (mudou || juntos.enderecos.some((e) => !e.naConta)) await levarParaConta(juntos);
}

/** Leva para a conta o que mudou aqui, se a pessoa entrou. Falso: sem internet, vai na próxima vez. */
export async function guardarEntrega(apagado?: string) {
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session) await juntarEnderecos(true, apagado);
    return true;
  } catch (e) {
    console.error("conta", e);
    return false;
  }
}

/** Junta o que está neste aparelho com o que está na conta. */
export async function sincronizarConta() {
  const { data } = await supabase.auth.getSession();
  if (data.session) await completarConta(data.session.user).catch((e) => console.error("conta", e));
  const p_tokens = lerPedidos().map((p) => p.token);
  await Promise.all([
    p_tokens.length ? chamar("guardar_pedidos", { p_tokens }) : null,
    juntarEnderecos(false),
  ]);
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
