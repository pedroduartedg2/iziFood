import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

/**
 * Gera loja.html, entrega.html e vendas.html, iguais ao index.html, mas já com o nome, o ícone e o manifesto do app.
 * Quem instala lê isso antes de qualquer script rodar. O vercel.json entrega cada página no endereço dela.
 */
const paginaDeCadaApp = {
  name: "pagina-de-cada-app",
  apply: "build",
  enforce: "post",
  generateBundle(_, saida) {
    const base = String(saida["index.html"].source);
    for (const app of ["loja", "entrega", "vendas"]) {
      const { name, description, theme_color } = JSON.parse(readFileSync(new URL(`./public/${app}.webmanifest`, import.meta.url), "utf8"));
      const trocas = [
        ["<title>iziFood</title>", `<title>${name}</title>`],
        ['title" content="iziFood"', `title" content="${name}"`],
        ["Peça nas lojas da sua cidade e acompanhe a entrega até a porta.", description],
        ['name="theme-color" content="#7700b3"', `name="theme-color" content="${theme_color}"`],
        ['href="/manifest.webmanifest"', `href="/${app}.webmanifest"`],
        ['href="/icone-192.png"', `href="/icone-${app}-192.png"`],
      ];
      const source = trocas.reduce((html, [de, para]) => {
        if (!html.includes(de)) throw new Error(`index.html mudou: não achei ${de}`);
        return html.replaceAll(de, para);
      }, base);
      this.emitFile({ type: "asset", fileName: `${app}.html`, source });
    }
  },
};

export default defineConfig({ plugins: [paginaDeCadaApp] });
