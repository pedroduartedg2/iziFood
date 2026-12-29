import "@fontsource-variable/cairo";
import "@fontsource-variable/inter";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Carregando } from "./componentes/Base";
import { Esqueleto } from "./componentes/Esqueleto";
import { fecharAbertura } from "./lib/abertura";
import "./estilo.css";
import { abreNoPainel } from "./lib/aparelho";
import { AREA_DE_VENDAS, enderecoDo, ESTE_APP, PAINEL_DEMO, SEPARADOS } from "./lib/apps";
import { lerCidadeDoLink } from "./lib/cidadeDemo";
import { CHEGADA } from "./lib/google";
import "./lib/indicacao"; // antes de a página trocar de endereço
import "./lib/nativo";
import "./lib/mapa";
import "./lib/instalar"; // cedo, para não perder o aviso do navegador de que dá para instalar
import { acompanharLogin } from "./lib/entrada";
import { concluirEntrada, temSessao } from "./lib/supabase";
import "./lib/teclado";
import { Acompanhar } from "./telas/cliente/Acompanhar";
import { AreaDoCliente } from "./telas/cliente/AreaDoCliente";
import { MarketplaceDemo } from "./telas/cliente/MarketplaceDemo";
import { Inicio } from "./telas/cliente/Inicio";
import { PaginaDemo, PaginaLoja } from "./telas/cliente/PaginaLoja";
import { Pedidos } from "./telas/cliente/Pedidos";

// O cliente que só quer pedir não baixa o painel da loja.
const App = lazy(() => import("./App"));
const NovaSenhaPorLink = lazy(() => import("./telas/Entrar").then((m) => ({ default: m.NovaSenhaPorLink })));
const Perfil = lazy(() => import("./telas/cliente/Perfil").then((m) => ({ default: m.Perfil })));
const Termos = lazy(() => import("./telas/Legal").then((m) => ({ default: m.Termos })));
const Privacidade = lazy(() => import("./telas/Legal").then((m) => ({ default: m.Privacidade })));
const Apresentar = lazy(() => import("./telas/Apresentar").then((m) => ({ default: m.Apresentar })));
const PainelDemo = lazy(() => import("./telas/PainelDemo").then((m) => ({ default: m.PainelDemo })));
const Representante = lazy(() => import("./telas/Representante").then((m) => ({ default: m.Representante })));
const RotaDaSaida = lazy(() => import("./telas/RotaDaSaida").then((m) => ({ default: m.RotaDaSaida })));
const Sobre = lazy(() => import("./telas/Sobre").then((m) => ({ default: m.Sobre })));
const VoltaMercadoPago = lazy(() => import("./telas/MercadoPago").then((m) => ({ default: m.VoltaMercadoPago })));

// Saiu versão nova com o app aberto, e a parte que faltava baixar não existe mais: recarrega, uma vez só.
window.addEventListener("vite:preloadError", (e) => {
  if (Date.now() - Number(sessionStorage.getItem("recarregou") ?? 0) < 30_000) return;
  e.preventDefault();
  sessionStorage.setItem("recarregou", String(Date.now()));
  window.location.reload();
});

if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");

// Aberto pelo ícone: quem trabalha com o iziFood começa no painel.
if (window.location.search === "?app" && window.location.pathname === "/") {
  window.history.replaceState(null, "", abreNoPainel() ? "/painel" : "/");
}

/** Quem abre a página de uma loja no endereço do painel vai para o app de quem pede. */
function NoAppDoCliente() {
  useEffect(() => window.location.replace(enderecoDo("cliente") + window.location.pathname + window.location.search), []);
  return <Carregando />;
}

/** A área do representante tem endereço próprio. */
function NoAppDeVendas() {
  useEffect(() => window.location.replace(AREA_DE_VENDAS), []);
  return <Carregando />;
}

/** O painel de demonstração só entra e sai recarregando: ele troca o servidor pelo próprio navegador. */
function Recarregar() {
  useEffect(() => window.location.reload(), []);
  return <Carregando />;
}

/** Enquanto a parte do app que falta baixa. */
function Chegando() {
  if (!/^\/(painel|admin|inicio|representante|demo\/[^/]+\/painel)\/?$/.test(window.location.pathname)) return <main className="estreito"><Esqueleto como="texto" /></main>;
  return temSessao() ? <Esqueleto como="painel" /> : <Carregando />;
}

const doCliente = (
  <>
    <Route element={<AreaDoCliente />}>
      <Route path="/" element={<Inicio />} />
      <Route path="/buscar" element={<Inicio />} />
      <Route path="/pedidos" element={<Pedidos />} />
      <Route path="/perfil" element={<Perfil />} />
    </Route>
    <Route element={<MarketplaceDemo />}>
      <Route path="/demo" element={<Inicio />} />
      <Route path="/demo/buscar" element={<Inicio />} />
    </Route>
    <Route path="/:slug" element={<PaginaLoja />} />
    <Route path="/loja/:slug" element={<PaginaLoja />} />
    <Route path="/demo/:tipo" element={<PaginaDemo />} />
    <Route path="/demo/:tipo/painel" element={<Recarregar />} />
    <Route path="/pedido/:token" element={<Acompanhar />} />
    <Route path="/sobre" element={<Sobre />} />
    <Route path="/apresentar" element={<Apresentar />} />
    <Route path="/representante" element={SEPARADOS ? <NoAppDeVendas /> : <Representante />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </>
);
const doPainel = (
  <>
    <Route path="/" element={<Navigate to={`/painel${window.location.search}`} replace />} />
    <Route path="*" element={<NoAppDoCliente />} />
  </>
);
/** O convite leva o e-mail no fim do endereço, e ele não pode se perder no caminho. */
const comConvite = `/inicio${/^#(criar|entrar)=/.test(window.location.hash) ? window.location.hash : ""}`;
const deVendas = (
  <>
    <Route path="/inicio" element={<Representante />} />
    <Route path="/apresentar" element={<Apresentar />} />
    <Route path="/" element={<Navigate to={comConvite} replace />} />
    <Route path="/representante" element={<Navigate to={comConvite} replace />} />
    <Route path="*" element={<NoAppDoCliente />} />
  </>
);
const daqui = (
  <>
    {ESTE_APP === "cliente" ? doCliente : doPainel}
    <Route path="/painel" element={<App />} />
    <Route path="/painel/mercado-pago" element={<VoltaMercadoPago />} />
    <Route path="/entrar/nova-senha" element={<NovaSenhaPorLink />} />
    <Route path="/convite/:token" element={<App />} />
    <Route path="/admin" element={<App admin />} />
  </>
);

const daDemonstracao = (
  <>
    <Route path="/demo/:tipo/painel" element={<PainelDemo />} />
    <Route path="*" element={<Recarregar />} />
  </>
);

const raiz = createRoot(document.getElementById("root")!);
if (CHEGADA) raiz.render(<Carregando />);
acompanharLogin();
void lerCidadeDoLink().catch(() => {}).then(concluirEntrada).finally(() => {
  raiz.render(
    <StrictMode>
      <BrowserRouter>
        <Suspense fallback={<Chegando />}>
          <Routes>
            {PAINEL_DEMO ? daDemonstracao : (
              <>
                {ESTE_APP === "vendas" ? deVendas : daqui}
                <Route path="/rota/:saida" element={<RotaDaSaida />} />
                <Route path="/termos" element={<Termos />} />
                <Route path="/privacidade" element={<Privacidade />} />
              </>
            )}
          </Routes>
        </Suspense>
      </BrowserRouter>
    </StrictMode>,
  );
  fecharAbertura();
});
