import type { ItemSacola } from "./aparelho";
import { chaveCidade } from "./cidades";
import type { Cardapio, Cupom, Loja, Opcao, OpcaoAberta, ParteAberta, Produto, Sabor } from "./tipos";

type NoCardapio = Omit<Produto, "disponivel"> & { disponivel?: boolean };

/** null: o produto não tem esse tamanho. */
export const precoNoTamanho = (p: Pick<Produto, "preco_centavos" | "tamanhos">, tamanho: string | null) =>
  (p.tamanhos.length || tamanho ? p.tamanhos.find((t) => t.nome === tamanho)?.preco_centavos : p.preco_centavos) ?? null;

/** Dois produtos só dividem a mesma pizza no mesmo tamanho. */
const combinam = (a: Sabor, b: Sabor) =>
  a.id !== b.id && (a.tamanhos.length ? a.tamanhos : [{ nome: null }]).some((t) => precoNoTamanho(b, t.nome) !== null);

/** Duas opções da mesma parte do combo que cabem numa pizza só. */
export const dividem = (a: OpcaoAberta, b: OpcaoAberta) => a.divide && b.divide && a.sabor !== b.sabor && a.tamanho === b.tamanho;

/** O preço de dois sabores juntos. Meio centavo sobe, como no banco. */
const juntar = (regra: Loja["meio_preco"], a: number, b: number) => (regra === "maior" ? Math.max(a, b) : Math.ceil((a + b) / 2));

/** O nome que vai para o pedido. O banco procura exatamente este. */
export const nomeDoMeio = (a: OpcaoAberta, b: OpcaoAberta) => ["Meio a meio: " + a.sabor + " + " + b.sabor, a.tamanho].filter(Boolean).join(" ");

/** O que foi escolhido numa parte do combo: uma opção, ou dois sabores juntos. */
export function escolhaDaParte(parte: ParteAberta, nome: string | undefined): Pick<OpcaoAberta, "preco_centavos" | "separado"> | undefined {
  const uma = parte.opcoes.find((o) => o.nome === nome);
  if (uma || !parte.meio || !nome) return uma;
  for (const a of parte.opcoes) {
    const b = parte.opcoes.find((o) => dividem(a, o) && nomeDoMeio(a, o) === nome);
    if (b) return { preco_centavos: juntar(parte.meio, a.preco_centavos, b.preco_centavos), separado: juntar(parte.meio, a.separado, b.separado) };
  }
  return undefined;
}

/** Junta a cada combo os produtos dele, e a cada sabor os que fazem meio a meio com ele. Só o que está à venda. */
export function comPartes<P extends NoCardapio>(produtos: P[], loja?: Pick<Loja, "meio_secoes" | "meio_preco"> | null): P[] {
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const secoes = loja?.meio_secoes ?? [];
  const sabores = produtos.filter((p) => secoes.includes(p.categoria) && !p.combo.length && p.disponivel !== false);
  return produtos.map((p) => (!p.combo.length ? {
    ...p,
    metades: secoes.includes(p.categoria) ? { preco: loja!.meio_preco, sabores: sabores.filter((s) => combinam(p, s)) } : undefined,
  } : {
    ...p,
    partes: p.combo.map((parte) => {
      const opcoes = parte.opcoes.flatMap((o): OpcaoAberta[] => {
        const x = porId.get(o.produto_id);
        const separado = o.tamanho ? x?.tamanhos.find((t) => t.nome === o.tamanho)?.preco_centavos : x?.preco_centavos;
        if (!x || x.disponivel === false || x.combo.length || separado === undefined || (!o.tamanho && x.tamanhos.length)) return [];
        return [{
          nome: [x.nome, o.tamanho].filter(Boolean).join(" "), sabor: x.nome, tamanho: o.tamanho, foto: x.foto,
          preco_centavos: o.preco_centavos, separado, divide: secoes.includes(x.categoria),
        }];
      });
      const meio = opcoes.some((a) => opcoes.some((b) => dividem(a, b)));
      return { nome: parte.nome, opcoes, ...(meio && { meio: loja!.meio_preco }) };
    }),
  }));
}

/** Falso quando alguma parte do combo está toda em falta. */
export const daParaMontar = (p: Pick<Produto, "partes">) => !p.partes?.some((parte) => !parte.opcoes.length);

/** O item pronto, quando não há nada para a pessoa escolher. */
export function itemDireto(p: NoCardapio): ItemSacola | null {
  if (p.tamanhos.length > 1 || p.adicionais.length || p.metades?.sabores.length || p.partes?.some((parte) => parte.opcoes.length > 1)) return null;
  return {
    produto_id: p.id, quantidade: 1, observacao: "", tamanho: p.tamanhos[0]?.nome ?? null, adicionais: [],
    ...(p.partes && { escolhas: p.partes.map((parte) => parte.opcoes[0]!.nome) }),
  };
}

/** Preço de uma unidade com as opções escolhidas, ou null se algo saiu do cardápio. O banco refaz esta conta. */
export function precoDoItem(
  produto: Pick<Produto, "preco_centavos" | "tamanhos" | "adicionais" | "partes" | "metades"> | undefined,
  item: Pick<ItemSacola, "tamanho" | "adicionais" | "escolhas" | "metade">,
): number | null {
  if (!produto) return null;
  let total = precoNoTamanho(produto, item.tamanho);
  if (total === null) return null;
  if (item.metade) {
    const outro = produto.metades?.sabores.find((s) => s.id === item.metade);
    const preco = outro ? precoNoTamanho(outro, item.tamanho) : null;
    if (preco === null) return null;
    total = juntar(produto.metades!.preco, total, preco);
  }
  for (const nome of item.adicionais) {
    const adicional = produto.adicionais.find((a) => a.nome === nome);
    if (!adicional) return null;
    total += adicional.preco_centavos;
  }
  const partes = produto.partes ?? [];
  if (partes.length !== (item.escolhas?.length ?? 0)) return null;
  for (const [i, parte] of partes.entries()) {
    const opcao = escolhaDaParte(parte, item.escolhas![i]);
    if (!opcao) return null;
    total += opcao.preco_centavos;
  }
  return total;
}

export interface LocalDeEntrega {
  chave: string;
  cidade: string;
  uf: string;
  taxa: number;
  /** Vazio: a mesma taxa para a cidade toda. */
  bairros: Opcao[];
}

/** Onde a loja entrega: a cidade dela e depois as outras que ela escolheu. */
export function ondeEntrega(loja: Pick<Cardapio, "cidade" | "uf" | "cidades" | "bairros" | "taxa_centavos">): LocalDeEntrega[] {
  const daLoja = chaveCidade(loja.cidade, loja.uf);
  return [
    { chave: daLoja, cidade: loja.cidade, uf: loja.uf, taxa: loja.taxa_centavos, bairros: loja.bairros },
    ...loja.cidades.map((c) => ({
      chave: chaveCidade(c.cidade, c.uf), cidade: c.cidade, uf: c.uf, taxa: c.preco_centavos, bairros: c.bairros ?? [],
    })).filter((c) => c.chave !== daLoja),
  ];
}

/** null: falta a cidade, ou ela tem taxa por bairro e esse não está na lista. */
export function taxaDeEntrega(local: LocalDeEntrega | undefined, bairro: string): number | null {
  if (!local) return null;
  if (!local.bairros.length) return local.taxa;
  return local.bairros.find((b) => b.nome === bairro)?.preco_centavos ?? null;
}

/** Todas as taxas que o local pode ter. */
export const taxasDe = (local: Pick<LocalDeEntrega, "taxa" | "bairros">) =>
  local.bairros.length ? local.bairros.map((b) => b.preco_centavos) : [local.taxa];

export type CupomUsado = Pick<Cupom, "codigo" | "tipo" | "valor" | "minimo_centavos">;

/** O desconto é só nos produtos, sem contar a entrega. Meio centavo fica para a loja, como no banco. */
export function descontoDoCupom(cupom: CupomUsado | null, subtotal: number) {
  if (!cupom || subtotal < cupom.minimo_centavos) return 0;
  return cupom.tipo === "valor" ? cupom.valor : Math.floor((subtotal * cupom.valor) / 100);
}

export const descreverOpcoes = (item: Pick<ItemSacola, "tamanho" | "adicionais" | "escolhas">) =>
  [item.tamanho, ...(item.escolhas ?? []), ...item.adicionais].filter(Boolean).join(", ");

export function nomeDoItem(produto: Pick<Produto, "nome" | "metades">, item: Pick<ItemSacola, "metade">) {
  const outro = item.metade && produto.metades?.sabores.find((s) => s.id === item.metade);
  return outro ? `Meio a meio: ${produto.nome} + ${outro.nome}` : produto.nome;
}

export const mesmoItem = (a: ItemSacola, b: ItemSacola) =>
  a.produto_id === b.produto_id && a.observacao === b.observacao && a.tamanho === b.tamanho && a.metade === b.metade &&
  a.adicionais.join() === b.adicionais.join() && (a.escolhas ?? []).join() === (b.escolhas ?? []).join();

/** Item igual soma na mesma linha. */
export function somarItem(itens: ItemSacola[], novo: ItemSacola) {
  const igual = itens.find((i) => mesmoItem(i, novo));
  return igual
    ? itens.map((i) => (i === igual ? { ...i, quantidade: Math.min(50, i.quantidade + novo.quantidade) } : i))
    : [...itens, novo];
}

/** Os itens como a loja lê no pedido, um por linha. O banco monta igual em privado.montar_itens. */
export const descreverItens = (itens: ItemSacola[], produtos: Map<string, Pick<Produto, "nome" | "metades">>) => itens.map((i) => {
  const opcoes = descreverOpcoes(i);
  return `${i.quantidade}x ${nomeDoItem(produtos.get(i.produto_id)!, i)}${opcoes && ` - ${opcoes}`}${i.observacao.trim() && ` (${i.observacao.trim()})`}`;
}).join("\n");
