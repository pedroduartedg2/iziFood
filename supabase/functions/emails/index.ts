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

/** O desenho do alto, de public/emails, e o que dá para fazer agora. O corpo já diz os passos em frase: aqui ele para antes deles. */
function visual({ app, tipo, titulo, corpo }: Email): { capa: string; corpo: string; chamada?: string; passos?: string[] } {
  const entregador = app === "entregador";
  if (tipo === "recebido" && entregador) return { capa: "entregador-recebido", corpo };
  if (tipo === "recebido") return {
    capa: "loja-recebida",
    corpo: corpo.split(" Enquanto isso,")[0],
    chamada: "Enquanto isso, já dá para adiantar",
    passos: ["Monte o cardápio. Dá para começar por uma foto dele", "Coloque o logo e a cor da sua loja", "Defina o horário e a taxa de entrega"],
  };
  if (tipo === "cadastro" && !titulo.includes("aprovad")) return { capa: "cadastro", corpo };
  if (tipo === "cadastro" && entregador) return {
    capa: "entregador-aprovado",
    corpo: corpo.split(" Abra o app,")[0],
    chamada: "Para começar",
    passos: ["Abra o app e ligue os avisos no celular", "Fique online para receber as entregas da sua cidade", "Aceite, busque na loja e entregue"],
  };
  if (tipo === "cadastro") return {
    capa: "loja-aprovada",
    corpo: corpo.split(" Antes de divulgar")[0],
    chamada: "Antes de divulgar o link",
    passos: ["Confira o horário e a taxa de entrega", "Revise o cardápio e as fotos", "Ligue os avisos no celular, para saber na hora quando chegar um pedido"],
  };
  if (tipo === "equipe") return { capa: titulo.includes("entregador") ? "entregador-fixo" : "equipe", corpo };
  if (tipo === "fatura" && titulo === "Pagamento confirmado") return { capa: "pago", corpo };
  const capas: Record<string, string> = { novo_pedido: "pedido", preco: "preco", whatsapp: "whatsapp", novo_cadastro: "admin", fatura_informada: "admin" };
  return { capa: capas[tipo] ?? "fatura", corpo };
}

const passo = (texto: string, i: number) => `
            <tr>
              <td width="28" valign="top" style="padding:8px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="28" height="28" align="center" bgcolor="#7700b3" style="border-radius:14px;background:#7700b3;font-size:14px;line-height:28px;font-weight:bold;color:#ffffff">${i + 1}</td></tr></table></td>
              <td style="padding:10px 0 8px 12px;font-size:16px;line-height:24px;color:#1f0a33">${seguro(texto)}</td>
            </tr>`;

// O mesmo desenho de supabase/templates.
function pagina(e: Email) {
  const v = visual(e);
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${seguro(e.titulo)}</title></head>
<body style="margin:0;background:#f5eefb">
<div style="display:none;max-height:0;overflow:hidden">${seguro(v.corpo)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5eefb" style="background:#f5eefb">
  <tr><td align="center" style="padding:28px 12px;font-family:Arial,Helvetica,sans-serif">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:560px;background:#ffffff;border-radius:24px;overflow:hidden">
      <tr><td bgcolor="#5c0a94" style="background:#5c0a94;font-size:0;line-height:0"><img src="https://izifood.app/emails/${v.capa}.jpg" width="560" alt="iziFood" style="display:block;width:100%;height:auto;border:0;font-size:24px;line-height:72px;font-weight:bold;text-align:center;color:#ffffff"></td></tr>
      <tr><td align="left" style="padding:32px 28px 36px">
        <h1 style="margin:0 0 12px;font-size:26px;line-height:32px;color:#1f0a33">${seguro(e.titulo)}</h1>
        <p style="margin:0 0 24px;font-size:16px;line-height:25px;color:#5f4a73">${seguro(v.corpo)}</p>${v.passos ? `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px"><tr><td bgcolor="#f5eefb" style="padding:20px 20px 14px;border-radius:18px;background:#f5eefb">
          <p style="margin:0 0 6px;font-size:16px;line-height:24px;font-weight:bold;color:#4e0880">${v.chamada}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${v.passos.map(passo).join("")}
          </table>
        </td></tr></table>` : ""}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td align="center" bgcolor="#c6f91f" style="border-radius:16px;background:#c6f91f"><a href="${link(e)}" style="display:block;padding:18px 20px;font-size:17px;line-height:22px;font-weight:bold;color:#4e0880;text-decoration:none">${seguro(e.botao)}</a></td>
        </tr></table>
      </td></tr>
      <tr><td align="left" bgcolor="#4e0880" style="padding:24px 28px;background:#4e0880;color:#e3cdf5;font-size:14px;line-height:21px">
        <span style="font-size:20px;line-height:28px;color:#ffffff"><b>izi</b>Food</span><br>Você recebeu este e-mail porque tem uma conta no <a href="https://izifood.app" style="color:#c6f91f">izifood.app</a>.
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
}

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
