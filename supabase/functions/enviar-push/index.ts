// Recebe do banco os ids de avisos novos e manda um push para cada aparelho do destinatário.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const env = (nome: string) => {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta o segredo ${nome}`);
  return valor;
};

const segredo = env("PUSH_SEGREDO");
webpush.setVapidDetails(env("VAPID_CONTATO"), env("VAPID_PUBLICA"), env("VAPID_PRIVADA"));

const banco = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  if (req.headers.get("x-segredo") !== segredo) return new Response("não autorizado", { status: 401 });

  const { avisos: ids } = (await req.json()) as { avisos: number[] };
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
    avisos.flatMap((aviso) =>
      dispositivos
        .filter((d) => d.usuario_id === aviso.usuario_id)
        .map(async (d) => {
          const { titulo, corpo, tipo, pedido_id } = aviso;
          try {
            await webpush.sendNotification(
              { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
              JSON.stringify({ titulo, corpo, tag: `${pedido_id}-${tipo}` }),
              // Uma entrega oferecida há 10 minutos já não interessa.
              { urgency: "high", TTL: tipo === "nova_entrega" ? 600 : 3600 },
            );
            enviados++;
          } catch (erro) {
            const status = (erro as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) vencidos.push(d.endpoint);
            else console.error("falha no push", status, erro);
          }
        })
    ),
  );

  if (vencidos.length) await banco.from("dispositivos").delete().in("endpoint", vencidos);
  return Response.json({ enviados, vencidos: vencidos.length });
});
