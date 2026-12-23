// Quem opera o iziFood gera um link para a pessoa criar uma senha nova, sem depender de e-mail.
// Devolve só o código. O app monta o link e o código vai depois do #, que não chega a nenhum servidor.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (nome: string) => {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta o segredo ${nome}`);
  return valor;
};

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const responder = (status: number, corpo: unknown) => Response.json(corpo, { status, headers: cors });
const semSessao = { auth: { persistSession: false, autoRefreshToken: false } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  try {
    const autorizacao = req.headers.get("authorization") ?? "";
    // Pergunta ao banco com o login de quem chamou: um login falso ou vencido não passa daqui.
    const pessoa = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
      ...semSessao,
      global: { headers: { authorization: autorizacao } },
    });
    const { data: admin, error: semAcesso } = await pessoa.rpc("sou_admin");
    if (semAcesso || admin !== true) return responder(403, { erro: "Sua conta não administra o iziFood." });

    const { email } = (await req.json().catch(() => ({}))) as { email?: unknown };
    if (typeof email !== "string" || !email.includes("@")) return responder(400, { erro: "Digite o e-mail da conta." });

    const banco = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), semSessao);
    const { data, error } = await banco.auth.admin.generateLink({ type: "recovery", email: email.trim().toLowerCase() });
    if (error?.code === "user_not_found") return responder(404, { erro: "Nenhuma conta usa este e-mail." });
    if (error) throw error;
    return responder(200, { codigo: data.properties.hashed_token });
  } catch (erro) {
    console.error("link-senha", erro);
    return responder(500, { erro: "Não deu certo agora. Tente de novo em instantes." });
  }
});
