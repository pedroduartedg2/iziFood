/** Igual a chave_cidade no banco: "São Paulo", "SP" vira "sao-paulo-sp". */
export const chaveCidade = (cidade: string, uf: string) =>
  `${cidade.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${uf.trim().toLowerCase()}`;

export interface Local {
  cidade: string;
  uf: string;
  /** Das cidades pedidas, a mais perto de quem acessa. null: nenhuma por perto. */
  perto: string | null;
}

/** Cidade aproximada, pelo endereço IP. Não pede permissão e não fica guardada. */
export async function ondeEstou(cidades: string[] = []): Promise<Local | null> {
  try {
    const resposta = await fetch(`/api/local?cidades=${cidades.join(",")}`);
    return resposta.ok ? ((await resposta.json()) as Local | null) : null;
  } catch {
    return null; // sem isso, a pessoa escolhe na lista
  }
}
