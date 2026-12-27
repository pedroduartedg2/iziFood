const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const reais = (centavos: number) => moeda.format(centavos / 100);

/** "1.250,90", "1250.9" e "12" viram centavos. Devolve null se não for um valor. */
export function paraCentavos(texto: string): number | null {
  let t = texto.replace(/[R$\s]/g, "");
  if (t.includes(",")) t = t.replaceAll(".", "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replaceAll(".", "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export const soDigitos = (texto: string) => texto.replace(/\D/g, "");

export function telefoneValido(texto: string): string | null {
  let d = soDigitos(texto);
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d : null;
}

export const formatarTelefone = (d: string) => `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;

/** Vai pondo parênteses e traço enquanto a pessoa digita. */
export function mascararTelefone(texto: string) {
  let d = soDigitos(texto);
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length < 3) return d;
  if (d.length < 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;
}

/** 2490 vira "24,90", para preencher campos. */
export const editavel = (centavos: number) => (centavos / 100).toFixed(2).replace(".", ",");

/** Quantos minutos já se passaram. */
export const minutosDesde = (iso: string) => Math.max(Math.floor((Date.now() - new Date(iso).getTime()) / 60_000), 0);
/** 12 vira "12 min" e 65 vira "1h05". */
export const duracao = (minutos: number) =>
  minutos < 60 ? `${minutos} min` : minutos < 1440 ? `${Math.floor(minutos / 60)}h${String(minutos % 60).padStart(2, "0")}` : `${Math.floor(minutos / 1440)} d`;

/** 750 vira "7,5%". */
export const porcento = (bps: number) => `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

/** Datas sem hora, "2026-12-10": o fuso do aparelho não pode mudar o dia. */
export const dia = (data: string) => data.slice(0, 10).split("-").reverse().slice(0, 2).join("/");
export const dataCompleta = (data: string) => data.slice(0, 10).split("-").reverse().join("/");
export const nomeDoMes = (data: string) =>
  new Date(`${data.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

const mesmoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const ehHoje = (iso: string) => mesmoDia(new Date(iso), new Date());

export function quando(iso: string) {
  const data = new Date(iso);
  const hora = data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return ehHoje(iso) ? hora : `${data.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${hora}`;
}

/** Pelo caminho, sem precisão de minuto. "" quando não sabemos, ou quando a hora já passou. */
export const porVolta = (iso?: string | null) => (iso && Date.parse(iso) > Date.now() ? `Chega por volta de ${quando(iso)}` : "");

/** "hoje, 19:00", "amanhã, 19:00" ou "sex, 25/12, 19:00". */
export function marcado(iso: string) {
  const data = new Date(iso);
  const amanha = new Date();
  amanha.setDate(amanha.getDate() + 1);
  const hora = data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const quando = ehHoje(iso) ? "hoje" : mesmoDia(data, amanha) ? "amanhã"
    : data.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
  return `${quando}, ${hora}`;
}

export const linkWaze = (endereco: string) => `https://waze.com/ul?${/^[-\d.]+,[-\d.]+$/.test(endereco) ? "ll" : "q"}=${encodeURIComponent(endereco)}&navigate=yes`;
/** Com texto, a conversa abre com ele escrito, e a pessoa só toca em enviar. */
export const linkWhatsApp = (telefone: string, texto?: string) =>
  `https://wa.me/55${telefone}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
/** A pessoa escolhe para quem mandar. */
export const linkParaMandar = (texto: string) => `https://wa.me/?text=${encodeURIComponent(texto)}`;
