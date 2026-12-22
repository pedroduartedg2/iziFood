import "@fontsource-variable/cairo";
import "@fontsource-variable/inter";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Carregando, TelaMarca } from "./componentes/Base";
import "./estilo.css";
import { configurado } from "./lib/supabase";
import { Acompanhar } from "./telas/cliente/Acompanhar";
import { Inicio } from "./telas/cliente/Inicio";
import { PaginaLoja } from "./telas/cliente/PaginaLoja";

// O cliente que só quer pedir não baixa o painel da loja.
const App = lazy(() => import("./App"));

if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");

const SemConfiguracao = () => (
  <TelaMarca>
    <h1>Falta conectar o Supabase</h1>
    <p>
      Copie <code>.env.example</code> para <code>.env.local</code>, preencha a URL e a chave pública do projeto e
      reinicie o app. O passo a passo está no README.
    </p>
  </TelaMarca>
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {configurado ? (
      <BrowserRouter>
        <Suspense fallback={<Carregando />}>
          <Routes>
            <Route path="/" element={<Inicio />} />
            <Route path="/:slug" element={<PaginaLoja />} />
            <Route path="/loja/:slug" element={<PaginaLoja />} />
            <Route path="/pedido/:token" element={<Acompanhar />} />
            <Route path="/painel" element={<App />} />
            <Route path="/convite/:token" element={<App />} />
            <Route path="/admin" element={<App admin />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    ) : (
      <SemConfiguracao />
    )}
  </StrictMode>,
);
