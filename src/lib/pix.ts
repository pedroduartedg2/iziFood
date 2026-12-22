import { soDigitos, telefoneValido } from "./formato";

export type TipoChave = "documento" | "celular" | "email" | "aleatoria";

export function tipoDaChave(chave: string): TipoChave {
  if (chave.includes("@")) return "email";
  if (chave.startsWith("+")) return "celular";
  return chave.length === 36 ? "aleatoria" : "documento";
}

function cpfValido(d: string) {
  if (/^(\d)\1+$/.test(d)) return false;
  const digito = (n: number) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    return ((soma * 10) % 11) % 10;
  };
  return digito(9) === Number(d[9]) && digito(10) === Number(d[10]);
}

/** Deixa a chave no formato que o banco espera, ou devolve null se estiver errada. */
export function normalizarChave(tipo: TipoChave, texto: string): string | null {
  const t = texto.trim();
  if (tipo === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) && t.length <= 77 ? t.toLowerCase() : null;
  if (tipo === "celular") {
    const telefone = telefoneValido(t);
    return telefone?.length === 11 ? `+55${telefone}` : null;
  }
  if (tipo === "aleatoria") {
    return /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(t) ? t.toLowerCase() : null;
  }
  const documento = t.replace(/[.\-/\s]/g, "").toUpperCase();
  if (/^\d{11}$/.test(documento)) return cpfValido(soDigitos(documento)) ? documento : null;
  return /^[0-9A-Z]{12}\d{2}$/.test(documento) ? documento : null; // CNPJ novo pode ter letras
}

const campo = (id: string, valor: string) => id + String(valor.length).padStart(2, "0") + valor;

const simples = (texto: string, tamanho: number) =>
  texto.normalize("NFD").replace(/[^A-Za-z0-9 ]/g, "").replace(/ +/g, " ").trim().slice(0, tamanho).trim();

function crc16(texto: string) {
  let crc = 0xffff;
  for (const letra of texto) {
    crc ^= letra.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Código "copia e cola" do Pix (padrão BR Code do Banco Central), já com o valor do pedido. */
export function codigoPix(p: { chave: string; nome: string; cidade: string; centavos: number; pedido: number }) {
  const semCrc =
    campo("00", "01") +
    campo("26", campo("00", "br.gov.bcb.pix") + campo("01", p.chave)) +
    campo("52", "0000") +
    campo("53", "986") +
    campo("54", (p.centavos / 100).toFixed(2)) +
    campo("58", "BR") +
    campo("59", simples(p.nome, 25) || "LOJA") +
    campo("60", simples(p.cidade, 15) || "BRASIL") +
    campo("62", campo("05", `PEDIDO${p.pedido}`)) +
    "6304";
  return semCrc + crc16(semCrc);
}
