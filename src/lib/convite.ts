import { enderecoDo } from "./apps";
import { chamar } from "./supabase";
import type { Papel } from "./tipos";

export interface Convite {
  loja: string;
  papel: Exclude<Papel, "dono">;
}

export const textoDoConvite = (c: Convite) =>
  c.papel === "entregador"
    ? `${c.loja} convidou você para ser entregador fixo da loja.`
    : `${c.loja} convidou você para a equipe.`;

export const appDoConvite = (c: Convite) => (c.papel === "entregador" ? "entregador" : "loja");

/** Cria o link e abre o compartilhamento do celular. Devolve o link, para mostrar na tela. */
export async function convidar(empresa: string, convite: Convite) {
  const token = await chamar<string>("criar_convite", { p_empresa_id: empresa, p_papel: convite.papel });
  return `${enderecoDo(appDoConvite(convite))}/convite/${token}`;
}

/** Quem vem da página de divulgação já chega criando a conta certa: /painel?criar=loja ou ?criar=entregador. */
export function querCriar() {
  const tipo = new URLSearchParams(window.location.search).get("criar");
  return tipo === "loja" ? "empresa" : tipo === "entregador" ? "entregador" : null;
}

/** O e-mail já vai preenchido. Fica depois do #, que o navegador não manda para nenhum servidor. */
export const linkDoConvite = (area: string, email: string, criar: boolean) => `${area}#${criar ? "criar" : "entrar"}=${encodeURIComponent(email)}`;
export function lerConviteDoLink() {
  const q = new URLSearchParams(window.location.hash.slice(1));
  const email = q.get("criar") ?? q.get("entrar");
  return email ? { email, criar: q.has("criar") } : null;
}
