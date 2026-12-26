// WhatsApp, Instagram e afins não rodam o app: só leem as etiquetas do HTML.
// O vercel.json manda para cá apenas esses robôs, e devolvemos nome, descrição e logo da loja.

import { CHAVE_PADRAO, URL_PADRAO } from "../src/projeto.js";

// Os outros apps, pelo começo do endereço, como em src/lib/apps.ts.
const APPS: Partial<Record<string, [string, string, string]>> = {
  loja: ["iziFood Loja", "Receba os pedidos, cuide do cardápio e chame o entregador.", "/icone-loja-512.png"],
  entrega: ["iziFood Entrega", "Receba as entregas das lojas da sua cidade.", "/icone-entrega-512.png"],
  vendas: ["iziFood Vendas", "Área do representante: documentos, links e apresentação.", "/icone-vendas-512.png"],
};

declare const process: { env: Record<string, string | undefined> };

const escapar = (texto: string) =>
  texto.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function GET(pedido: Request): Promise<Response> {
  const { searchParams, origin, hostname } = new URL(pedido.url);
  const slug = searchParams.get("slug") ?? "";
  const banco = process.env.VITE_SUPABASE_URL || URL_PADRAO;
  const chave = process.env.VITE_SUPABASE_KEY || CHAVE_PADRAO;

  let titulo = "iziFood";
  let descricao = "Peça nas lojas da sua cidade.";
  let imagem = `${origin}/icone-512.png`;
  const divulgacao = slug === "sobre";
  const app = APPS[hostname.split(".")[0] ?? ""];
  if (app) {
    [titulo, descricao] = app;
    imagem = origin + app[2];
  } else if (divulgacao) {
    titulo = "iziFood: vender por delivery ficou izi";
    descricao = "O cliente pede pelo link, você aceita com um toque e chama o motoboy. Cadastre sua loja.";
    imagem = `${origin}/previa-sobre.jpg`;
  } else if (/^[a-z0-9-]{3,40}$/.test(slug)) {
    try {
      const resposta = await fetch(`${banco}/rest/v1/rpc/ver_loja`, {
        method: "POST",
        headers: { apikey: chave, "content-type": "application/json" },
        body: JSON.stringify({ p_slug: slug }),
      });
      const loja = resposta.ok ? await resposta.json() : null;
      if (loja) {
        titulo = loja.nome;
        descricao = loja.descricao || `Veja o cardápio e peça online. ${loja.categoria} em ${loja.cidade}.`;
        const foto = loja.logo ?? loja.produtos.find((p: { foto: string | null }) => p.foto)?.foto;
        // As da galeria são arquivos do próprio site.
        if (foto) imagem = foto.startsWith("/") ? origin + foto : `${banco}/storage/v1/object/public/produtos/${foto}`;
      }
    } catch (erro) {
      console.error("prévia", erro); // sem banco, vai a prévia geral
    }
  }

  const etiquetas = { title: titulo, description: descricao, image: imagem, url: `${origin}/${slug}`, type: "website" };
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapar(titulo)}</title>
<meta name="description" content="${escapar(descricao)}"><meta name="twitter:card" content="${divulgacao ? "summary_large_image" : "summary"}">
${Object.entries(etiquetas).map(([k, v]) => `<meta property="og:${k}" content="${escapar(v)}">`).join("\n")}
</head><body><h1>${escapar(titulo)}</h1><p>${escapar(descricao)}</p></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, s-maxage=300" },
  });
}
