import { soDigitos } from "./formato";

export interface EnderecoDoCep {
  cidade: string;
  uf: string;
  /** Vazios nas cidades com um CEP só. */
  rua: string;
  bairro: string;
}

export function mascararCep(texto: string) {
  const d = soDigitos(texto).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/** "Avenida Paulista - de 612 a 1510 - lado par": o trecho não faz parte do nome. */
const semTrecho = (rua: string) => rua.replace(/\s+-\s+(de|até|lado)\s.*$/i, "").trim();

type Resposta = Partial<Record<"city" | "state" | "street" | "neighborhood" | "localidade" | "uf" | "logradouro" | "bairro", string | null>>;

async function perguntar(url: string): Promise<EnderecoDoCep | null> {
  const resposta = await fetch(url, { signal: AbortSignal.timeout(6000), referrerPolicy: "no-referrer" });
  if (resposta.status === 400 || resposta.status === 404) return null;
  if (!resposta.ok) throw new Error(String(resposta.status));
  const r = (await resposta.json()) as Resposta;
  const cidade = r.city ?? r.localidade;
  const uf = r.state ?? r.uf;
  if (!cidade || !uf) return null;
  return { cidade, uf, rua: semTrecho(r.street ?? r.logradouro ?? ""), bairro: (r.neighborhood ?? r.bairro ?? "").trim() };
}

/** null: o CEP não existe. "falhou": nenhum dos dois serviços respondeu. Recebe os 8 números. */
export async function buscarCep(cep: string): Promise<EnderecoDoCep | "falhou" | null> {
  try {
    const achado = await perguntar(`https://brasilapi.com.br/api/cep/v1/${cep}`);
    if (achado) return achado;
  } catch {
    // Fora do ar: tenta o outro.
  }
  try {
    return await perguntar(`https://viacep.com.br/ws/${cep}/json/`);
  } catch {
    return "falhou";
  }
}

/** "Rua Um, 10, Centro" vira as partes. O que não dá para separar fica na rua. */
export function separarEndereco(texto: string) {
  const partes = /^(.+?),\s*(?:n[º°.]?\s*)?(\d+\s?[a-z]?|s\/?n)(?![\p{L}\d])[\s,-]*(.*)$/iu.exec(texto.trim());
  if (partes) return { rua: partes[1]!.trim(), numero: partes[2]!.trim(), resto: partes[3]!.trim() };
  return { rua: texto.trim(), numero: "", resto: "" };
}
