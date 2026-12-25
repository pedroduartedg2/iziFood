// A lista de lojas é igual para todo mundo. A Vercel guarda a resposta por alguns segundos,
// e o banco responde uma vez só, mesmo com muita gente abrindo o app ao mesmo tempo.

import { CHAVE_PADRAO, URL_PADRAO } from "../src/projeto.js";

declare const process: { env: Record<string, string | undefined> };

export async function GET(): Promise<Response> {
  const banco = process.env.VITE_SUPABASE_URL || URL_PADRAO;
  const chave = process.env.VITE_SUPABASE_KEY || CHAVE_PADRAO;
  const resposta = await fetch(`${banco}/rest/v1/rpc/listar_lojas`, {
    method: "POST",
    headers: { apikey: chave, "content-type": "application/json" },
    body: "{}",
  }).catch(() => null);
  // Erro não fica guardado: o app pergunta direto ao banco.
  if (!resposta?.ok) return new Response("[]", { status: 502, headers: { "cache-control": "no-store" } });
  return new Response(await resposta.text(), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=20, stale-while-revalidate=40" },
  });
}
