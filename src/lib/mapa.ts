import { abertoComoApp, EH_IOS } from "./instalar";

/**
 * No iPhone, com o app instalado, um link comum abre numa janela interna, sem passar pelo Google Maps nem pelo Waze.
 * Ali o endereço próprio de cada um chama o app direto. Nos outros aparelhos o link comum já faz isso.
 */
export function enderecoNoApp(link: string) {
  const { host, pathname, search, searchParams } = new URL(link);
  if (host === "waze.com" && pathname === "/ul") return `waze://${search}`;
  if (host !== "www.google.com" || !pathname.startsWith("/maps/dir")) return null;
  // Uma parada só, saindo de onde a pessoa está. Com mais de uma, o app lê o próprio link.
  return searchParams.has("waypoints")
    ? link.replace("https:", "comgooglemapsurl:")
    : `comgooglemaps://?daddr=${encodeURIComponent(searchParams.get("destination")!)}&directionsmode=driving`;
}

/** Sem o app do mapa no aparelho nada acontece, e o iPhone não conta. Então a tela oferece o navegador. */
function oferecerNavegador(link: string) {
  document.querySelector(".sem-mapa")?.remove();
  const aviso = document.createElement("div");
  aviso.className = "sem-mapa";
  aviso.setAttribute("role", "status");
  const nome = link.includes("waze.com") ? "Waze" : "Google Maps";
  aviso.append(Object.assign(document.createElement("span"), { textContent: `O ${nome} não abriu?` }));
  const abrir = Object.assign(document.createElement("a"), { href: link, target: "_blank", rel: "noreferrer", textContent: "Abrir no navegador" });
  abrir.dataset.navegador = "";
  abrir.addEventListener("click", () => aviso.remove());
  aviso.append(abrir);
  document.body.append(aviso);
  setTimeout(() => aviso.remove(), 10_000);
}

if (EH_IOS && abertoComoApp()) {
  let espera: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener("click", (e) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[href^='https://']");
    const app = a && !("navegador" in a.dataset) && enderecoNoApp(a.href);
    if (!app) return;
    e.preventDefault();
    clearTimeout(espera);
    espera = setTimeout(() => oferecerNavegador(a.href), 2500);
    window.location.href = app;
  }, true);
  // A tela saiu da frente: o app abriu.
  document.addEventListener("visibilitychange", () => {
    clearTimeout(espera);
    document.querySelector(".sem-mapa")?.remove();
  });
}
