import { paraSlug } from "../telas/Ajustes";
import { mensagemDeErro, supabase } from "./supabase";
import type { Loja, Perfil, Produto } from "./tipos";

/** Cria o catálogo já com um link. Nome repetido ou reservado: tenta com a cidade e depois com um número. */
export async function criarLoja(perfil: Perfil, linha: Partial<Loja>): Promise<Loja> {
  const base = paraSlug(perfil.nome);
  const tentativas = [base, paraSlug(`${base.slice(0, 24)} ${perfil.cidade}`), `${base.slice(0, 30)}-${Date.now() % 10000}`]
    .map((s) => (s.length < 3 ? `loja-${Date.now() % 100000}` : s));
  let erro = { message: "" } as { message: string; code?: string };
  for (const slug of tentativas) {
    const { data, error } = await supabase.from("lojas").insert({ ...linha, id: perfil.id, slug }).select().single();
    if (!error) return data as Loja;
    erro = error;
    if (error.code !== "23505" && !error.message.includes("lojas_slug_livre")) break;
  }
  throw new Error(mensagemDeErro(erro));
}

/** Cada unidade tem a própria cópia da foto: apagar numa não mexe na outra. */
async function copiarFoto(caminho: string | null, para: string) {
  if (!caminho) return null;
  const novo = `${para}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from("produtos").copy(caminho, novo);
  return error ? null : novo;
}

/** Leva cardápio e ajustes para a unidade nova. Bairros e outras cidades ficam de fora, porque mudam com o endereço. */
export async function copiarCatalogo(loja: Loja, produtos: Produto[], para: Perfil) {
  await criarLoja(para, {
    categoria: loja.categoria,
    descricao: loja.descricao,
    taxa_centavos: loja.taxa_centavos,
    minimo_centavos: loja.minimo_centavos,
    horarios: loja.horarios,
    retirada: loja.retirada,
    entrega_propria: loja.entrega_propria,
    agenda: loja.agenda,
    chave_pix: loja.chave_pix,
    cor: loja.cor,
    logo: await copiarFoto(loja.logo, para.id),
  });
  const linhas = await Promise.all(
    produtos.map(async (p) => ({
      loja_id: para.id,
      nome: p.nome,
      descricao: p.descricao,
      categoria: p.categoria,
      preco_centavos: p.preco_centavos,
      tamanhos: p.tamanhos,
      adicionais: p.adicionais,
      disponivel: p.disponivel,
      foto: await copiarFoto(p.foto, para.id),
    })),
  );
  if (!linhas.length) return;
  const { error } = await supabase.from("produtos").insert(linhas);
  if (error) throw new Error(mensagemDeErro(error));
}
