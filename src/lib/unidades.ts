import { paraSlug } from "../telas/Ajustes";
import { PAINEL_DEMO } from "./apps";
import { ehPronta } from "./galeria";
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

/** Cada unidade tem a própria cópia da foto: apagar numa não mexe na outra. As da galeria servem para todas. */
async function copiarFoto(caminho: string | null, para: string) {
  if (!caminho || PAINEL_DEMO || ehPronta(caminho)) return caminho;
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
    meio_secoes: loja.meio_secoes,
    meio_preco: loja.meio_preco,
    // Os escolhidos à mão entram no fim, já apontando para os produtos da unidade nova.
    destaques_modo: loja.destaques_modo,
    destaques_nome: loja.destaques_nome,
    oferta_modo: loja.oferta_modo,
    oferta_titulo: loja.oferta_titulo,
    logo: await copiarFoto(loja.logo, para.id),
  });
  const linhaDe = async (p: Produto) => ({
    loja_id: para.id,
    nome: p.nome,
    descricao: p.descricao,
    categoria: p.categoria,
    preco_centavos: p.preco_centavos,
    tamanhos: p.tamanhos,
    adicionais: p.adicionais,
    disponivel: p.disponivel,
    foto: await copiarFoto(p.foto, para.id),
  });
  // Os combos vão depois, já apontando para os produtos da unidade nova.
  const [combos, simples] = [produtos.filter((p) => p.combo.length), produtos.filter((p) => !p.combo.length)];
  if (!simples.length) return;
  const { data, error } = await supabase.from("produtos").insert(await Promise.all(simples.map(linhaDe))).select("id");
  if (error) throw new Error(mensagemDeErro(error));
  const novos = new Map(simples.map((p, i) => [p.id, (data as { id: string }[])[i]!.id]));
  const linhas = (await Promise.all(combos.map(async (p) => ({
    ...(await linhaDe(p)),
    combo: p.combo.map((parte) => ({
      ...parte,
      opcoes: parte.opcoes.flatMap((o) => (novos.has(o.produto_id) ? [{ ...o, produto_id: novos.get(o.produto_id)! }] : [])),
    })).filter((parte) => parte.opcoes.length),
  })))).filter((p) => p.combo.length);
  if (linhas.length) {
    const { data: feitos, error: falha } = await supabase.from("produtos").insert(linhas).select("id, nome");
    if (falha) throw new Error(mensagemDeErro(falha));
    for (const p of combos) {
      const novo = (feitos as { id: string; nome: string }[]).find((x) => x.nome === p.nome);
      if (novo) novos.set(p.id, novo.id);
    }
  }
  const [destaques, oferta] = [loja.destaques, loja.oferta].map((ids) => ids.flatMap((id) => novos.get(id) ?? []));
  if (!destaques!.length && !oferta!.length) return;
  const { error: faltou } = await supabase.from("lojas").update({ destaques, oferta }).eq("id", para.id);
  if (faltou) throw new Error(mensagemDeErro(faltou));
}
