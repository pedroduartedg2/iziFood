// O cliente não tem conta: sacola, endereço e pedidos ficam só neste aparelho.

export interface ItemSacola {
  produto_id: string;
  quantidade: number;
  observacao: string;
  tamanho: string | null;
  adicionais: string[];
}

export interface DadosCliente {
  nome: string;
  telefone: string;
  endereco: string;
  bairro: string;
  /** Chave da cidade. Falta em quem pediu antes de as lojas atenderem mais de uma. */
  cidade?: string;
  complemento: string;
}

export interface PedidoFeito {
  token: string;
  loja: string;
  slug: string;
  quando: string;
  itens: ItemSacola[];
}

function ler<T>(chave: string, padrao: T): T {
  try {
    return (JSON.parse(localStorage.getItem(chave) ?? "null") as T | null) ?? padrao;
  } catch {
    return padrao;
  }
}

function gravar(chave: string, valor: unknown) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // Navegação privada pode bloquear. O pedido funciona, só não fica lembrado.
  }
}

export const lerSacola = (slug: string) => ler<ItemSacola[]>(`sacola:${slug}`, []);
export const gravarSacola = (slug: string, itens: ItemSacola[]) => gravar(`sacola:${slug}`, itens);

export const lerCliente = () => ler<Partial<DadosCliente>>("cliente", {});
export const gravarCliente = (dados: DadosCliente) => gravar("cliente", dados);

/** Prêmio do cartão fidelidade, que entra sozinho na próxima sacola desta loja. */
export const lerPremio = (slug: string) => ler(`premio:${slug}`, "");
export const gravarPremio = (slug: string, codigo: string) => gravar(`premio:${slug}`, codigo);

/** Impressão automática: só no computador ligado à impressora. */
export const lerImpressao = () => ler("imprimir", false);
export const gravarImpressao = (ligada: boolean) => gravar("imprimir", ligada);
export const lerImpressos = () => ler<string[]>("impressos", []);
export const gravarImpressos = (ids: string[]) => gravar("impressos", ids.slice(-300));

export const lerPedidos = () => ler<PedidoFeito[]>("pedidos", []);
export const lembrarPedido = (pedido: PedidoFeito) =>
  gravar("pedidos", [pedido, ...lerPedidos().filter((p) => p.token !== pedido.token)].slice(0, 10));

export const esquecerPedidos = (tokens: string[]) => gravar("pedidos", lerPedidos().filter((p) => !tokens.includes(p.token)));
export const esquecerCliente = () => gravar("cliente", {});

export const lerConvite = () => ler("convite", "");
export const gravarConvite = (token: string) => gravar("convite", token);

/** Última unidade aberta, para quem cuida de mais de uma. */
export const lerAcesso = () => ler("acesso", "");
export const gravarAcesso = (id: string) => gravar("acesso", id);

/** O tablet do balcão já abre no balcão. */
export const lerNoBalcao = () => ler("no-balcao", false);
export const gravarNoBalcao = (sim: boolean) => gravar("no-balcao", sim);

/** O navegador só pergunta da localização sozinho uma vez. Depois, só no botão. */
export const jaPediuLocal = () => ler("pediu-local", false);
export const lembrarQuePediu = () => gravar("pediu-local", true);

/** null: a pessoa ainda não escolheu. "": quer ver todas. */
export const lerCidade = () => ler<string | null>("cidade", null);
export const gravarCidade = (chave: string) => gravar("cidade", chave);
