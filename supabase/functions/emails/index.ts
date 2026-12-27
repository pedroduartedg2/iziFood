// Os e-mails do iziFood, pelo Resend. A fila e os textos ficam no banco (migration emails), que chama aqui com x-segredo.
// Segredo: RESEND_API_KEY. Sem ele, a fila espera. GET diz se já está ligado.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (nome: string) => {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta o segredo ${nome}`);
  return valor;
};
const banco = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function rpc<T = void>(funcao: string, parametros: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await banco.rpc(funcao, parametros);
  if (error) throw new Error(`${funcao}: ${error.message}`);
  return data as T;
}

interface Email {
  id: number;
  para: string;
  app: string;
  tipo: string;
  titulo: string;
  corpo: string;
  botao: string;
}

const seguro = (texto: string) =>
  texto.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** O painel lê a etiqueta e abre onde o aviso se resolve, como no toque da notificação. */
const link = ({ app, tipo }: Email) =>
  `https://${app === "entregador" ? "entrega" : "loja"}.izifood.app/painel${["recebido", "novo_pedido"].includes(tipo) ? "" : `?aviso=null-${tipo}`}`;

// O mesmo desenho de supabase/templates.
const pagina = (e: Email) => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${seguro(e.titulo)}</title></head>
<body style="margin:0;background:#f5eefb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5eefb" style="background:#f5eefb">
  <tr><td align="center" style="padding:32px 16px;font-family:Arial,Helvetica,sans-serif">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:480px;background:#ffffff;border-radius:20px;overflow:hidden">
      <tr><td bgcolor="#7700b3" style="padding:18px 28px;background:#7700b3">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
          <td><img src="https://izifood.app/icone-192.png" width="44" height="44" alt="" style="display:block;border:0"></td>
          <td style="padding-left:8px;font-size:22px;color:#ffffff"><b>izi</b>Food</td>
        </tr></table>
      </td></tr>
      <tr><td align="left" style="padding:32px 28px 28px">
        <h1 style="margin:0 0 12px;font-size:26px;line-height:32px;color:#1f0a33">${seguro(e.titulo)}</h1>
        <p style="margin:0 0 16px;font-size:16px;line-height:24px;color:#5f4a73">${seguro(e.corpo)}</p>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0"><tr>
          <td bgcolor="#c6f91f" style="border-radius:14px;background:#c6f91f"><a href="${link(e)}" style="display:inline-block;padding:16px 28px;font-size:16px;font-weight:bold;color:#4e0880;text-decoration:none">${seguro(e.botao)}</a></td>
        </tr></table>
      </td></tr>
    </table>
    <p style="margin:20px 0 0;font-size:13px;line-height:20px;color:#5f4a73">Você recebeu este e-mail porque tem uma conta no <a href="https://izifood.app" style="color:#5f4a73">izifood.app</a>.</p>
  </td></tr>
</table>
</body></html>`;

/** parar: a chave não vale ou o limite do dia acabou, e os próximos teriam o mesmo fim. */
async function enviar(e: Email, chave: string): Promise<"enviado" | "falhou" | "parar"> {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${chave}`,
      "content-type": "application/json",
      // Se a resposta se perder, a nova tentativa não manda o mesmo e-mail duas vezes.
      "idempotency-key": `izifood-${e.id}`,
    },
    body: JSON.stringify({
      from: "iziFood <avisos@izifood.app>",
      to: [e.para],
      subject: e.titulo,
      html: pagina(e),
      text: `${e.titulo}\n\n${e.corpo}\n\n${e.botao}: ${link(e)}`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (r.ok) {
    await rpc("email_enviado", { p_id: e.id });
    return "enviado";
  }
  const erro = (await r.json().catch(() => ({}))) as { name?: string; message?: string };
  console.error("resend", r.status, erro.name, erro.message, "e-mail", e.id);
  return [401, 403, 429].includes(r.status) ? "parar" : "falhou";
}

let segredo: string | null | undefined;
Deno.serve(async (req) => {
  const chave = Deno.env.get("RESEND_API_KEY")?.trim();
  if (req.method === "GET") return Response.json({ ligado: Boolean(chave) });
  try {
    segredo ??= (await rpc<{ segredo: string | null }>("segredos_push")).segredo;
    if (!segredo || req.headers.get("x-segredo") !== segredo) return new Response("não autorizado", { status: 401 });
    if (!chave) return Response.json({ ligado: false });
    let enviados = 0;
    for (const e of await rpc<Email[]>("emails_da_vez")) {
      try {
        const fim = await enviar(e, chave);
        if (fim === "enviado") enviados++;
        if (fim === "parar") break;
      } catch (erro) {
        console.error("e-mail", e.id, erro);
      }
    }
    return Response.json({ enviados });
  } catch (erro) {
    console.error("emails", erro);
    return Response.json({ erro: "falhou" }, { status: 500 });
  }
});
