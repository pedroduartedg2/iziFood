// O banco chama com { avisos: [ids] }, para loja e entregador, ou { pedido }, para quem pediu.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const env = (nome: string) => {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta o segredo ${nome}`);
  return valor;
};

const banco = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

// Na primeira chamada cria o par de chaves do Web Push. Depois usa sempre o que está no Vault.
async function configurar(): Promise<string> {
  const ler = async (parametros = {}) => {
    const { data, error } = await banco.rpc("segredos_push", parametros);
    if (error) throw error;
    return data as { segredo: string | null; chaves: { publica: string; privada: string } | null };
  };
  let { segredo, chaves } = await ler();
  if (!segredo) throw new Error("Falta push_segredo no Vault");
  if (!chaves) {
    const { publicKey, privateKey } = webpush.generateVAPIDKeys();
    ({ chaves } = await ler({ p_chaves: { publica: publicKey, privada: privateKey } }));
  }
  webpush.setVapidDetails("https://izifood.vercel.app", chaves!.publica, chaves!.privada);
  return segredo;
}
let segredo: string | undefined;

interface Aparelho {
  endpoint: string;
  p256dh: string;
  auth: string;
}
interface Mensagem {
  titulo: string;
  corpo: string;
  tag: string;
  /** Página que abre no toque. Sem ela, abre o painel. */
  url?: string;
}

async function enviar(d: Aparelho, mensagem: Mensagem, TTL: number): Promise<"enviado" | "vencido" | "falhou"> {
  try {
    await webpush.sendNotification(
      { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
      JSON.stringify(mensagem),
      { urgency: "high", TTL },
    );
    return "enviado";
  } catch (erro) {
    const status = (erro as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "vencido";
    console.error("falha no push", status, erro);
    return "falhou";
  }
}

async function avisarEquipe(ids: number[]) {
  const { data: avisos, error } = await banco
    .from("avisos")
    .select("usuario_id, pedido_id, tipo, titulo, corpo")
    .in("id", ids);
  if (error) throw error;

  const { data: dispositivos, error: erroDispositivos } = await banco
    .from("dispositivos")
    .select("endpoint, usuario_id, p256dh, auth")
    .in("usuario_id", avisos.map((a) => a.usuario_id));
  if (erroDispositivos) throw erroDispositivos;

  const vencidos: string[] = [];
  let enviados = 0;
  await Promise.all(
    avisos.flatMap(({ usuario_id, titulo, corpo, tipo, pedido_id }) =>
      dispositivos.filter((d) => d.usuario_id === usuario_id).map(async (d) => {
        // Uma entrega oferecida há 10 minutos já não interessa.
        const fim = await enviar(d, { titulo, corpo, tag: `${pedido_id}-${tipo}` }, tipo === "nova_entrega" ? 600 : 3600);
        if (fim === "enviado") enviados++;
        if (fim === "vencido") vencidos.push(d.endpoint);
      })
    ),
  );
  if (vencidos.length) await banco.from("dispositivos").delete().in("endpoint", vencidos);
  return { enviados, vencidos: vencidos.length };
}

async function avisarCliente({ token, titulo, corpo, fim }: { token: string; titulo: string; corpo: string; fim: boolean }) {
  const { data: aparelhos, error } = await banco
    .from("pedido_aparelhos")
    .select("endpoint, p256dh, auth")
    .eq("token", token);
  if (error) throw error;

  // Mesma tag no pedido inteiro: o aviso novo troca o anterior, em vez de empilhar.
  const mensagem = { titulo, corpo, tag: `pedido-${token}`, url: `/pedido/${token}` };
  const resultados = await Promise.all(aparelhos.map((a) => enviar(a, mensagem, 3600)));
  // Pedido encerrado não avisa mais nada, então os aparelhos saem do banco.
  const sobram = aparelhos.filter((_, i) => fim || resultados[i] === "vencido").map((a) => a.endpoint);
  if (sobram.length) await banco.from("pedido_aparelhos").delete().eq("token", token).in("endpoint", sobram);
  return {
    enviados: resultados.filter((r) => r === "enviado").length,
    vencidos: resultados.filter((r) => r === "vencido").length,
  };
}

Deno.serve(async (req) => {
  segredo ??= await configurar();
  if (req.headers.get("x-segredo") !== segredo) return new Response("não autorizado", { status: 401 });
  const { avisos, pedido } = await req.json();
  return Response.json(pedido ? await avisarCliente(pedido) : await avisarEquipe(avisos));
});
