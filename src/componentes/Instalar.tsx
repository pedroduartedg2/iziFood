import {
  Check, Compass, Copy, Download, EllipsisVertical, LogIn, type LucideIcon, MonitorDown, Share, Smartphone, SquarePlus, X,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { gravarFechouInstalar } from "../lib/aparelho";
import { caminho, instalarComUmToque, podeConvidar, useInstalacao } from "../lib/instalar";
import { Janela } from "./Base";

type Para = "cliente" | "loja" | "entregador";

const MOTIVO: Record<Para, string> = {
  cliente: "Peça com um toque e saiba na hora quando o pedido andar.",
  loja: "Abra com um toque e receba o aviso de pedido novo mesmo com o app fechado.",
  entregador: "Abra com um toque e receba as chamadas mesmo com o app fechado.",
};

type Passo = [LucideIcon, string, ReactNode];

function passos(para: Para): Passo[] {
  const mais: Passo = [EllipsisVertical, "Abra o menu do navegador", "São os três pontinhos, no canto da tela."];
  switch (caminho()) {
    case "ios": return [
      [Share, "Toque em Compartilhar", "É o quadrado com a seta para cima, na barra do navegador. Se não estiver à vista, toque antes nos três pontinhos."],
      [SquarePlus, "Escolha Adicionar à Tela de Início", "Role a lista para baixo até achar."],
      [Check, "Toque em Adicionar", "Se aparecer a opção Abrir como App, deixe ligada."],
      [LogIn, "Abra pelo ícone novo e entre na sua conta", para === "cliente"
        ? "O app começa vazio no iPhone. Entrando, seus pedidos e seu endereço aparecem nele." : "No iPhone, o app pede para entrar mais uma vez."],
    ];
    case "dentro-de-app": return [
      [Compass, "Abra no seu navegador", "Aqui dentro não dá para instalar. Toque nos três pontinhos, no alto da tela, e em Abrir no navegador."],
      [Download, "Toque em Instalar o app de novo", "O caminho aparece lá, no Safari ou no Chrome."],
    ];
    case "android": return [
      mais,
      [Download, "Toque em Instalar app", "Em alguns celulares, aparece como Adicionar à tela inicial."],
      [Check, "Confirme em Instalar", "O ícone do iziFood fica junto dos seus outros apps."],
    ];
    case "mac": return [
      [Share, "Abra o menu Arquivo", "Fica no alto da tela, com o Safari aberto."],
      [SquarePlus, "Escolha Adicionar ao Dock", "O iziFood fica junto dos seus outros apps."],
    ];
    case "firefox": return [
      [Compass, "Abra o iziFood no Chrome ou no Edge", "O Firefox do computador não instala apps de sites."],
      [MonitorDown, "Clique no ícone de instalar", "Ele aparece no fim da barra de endereço."],
    ];
    default: return [
      [MonitorDown, "Clique no ícone de instalar", "Ele aparece no fim da barra de endereço, no Chrome e no Edge. Se já instalou, ali aparece Abrir no app."],
      [Check, "Confirme em Instalar", "O iziFood abre numa janela só dele e fica junto dos seus outros programas."],
    ];
  }
}

export function PassosInstalar({ para, aoFechar }: { para: Para; aoFechar: () => void }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <Janela espacada titulo="Instalar o app" aoFechar={aoFechar}>
      <p>{MOTIVO[para]} É leve e não precisa de loja de apps.</p>
      <ol className="passos-instalar">
        {passos(para).map(([Icone, titulo, texto]) => (
          <li key={titulo}><span><Icone aria-hidden /></span><div><b>{titulo}</b><small>{texto}</small></div></li>
        ))}
      </ol>
      <div className="acoes">
        {["dentro-de-app", "firefox"].includes(caminho()) && (
          <button className="botao secundario" onClick={() => {
            void navigator.clipboard?.writeText(window.location.href).then(() => setCopiado(true), () => {});
          }}><Copy /> {copiado ? "Link copiado" : "Copiar o link"}</button>
        )}
        <button className="botao principal" onClick={aoFechar}>Entendi</button>
      </div>
    </Janela>
  );
}

function useInstalar(para: Para) {
  const [vendo, setVendo] = useState(false);
  return {
    instalar: async () => { if (!(await instalarComUmToque().catch(() => false))) setVendo(true); },
    janela: vendo && <PassosInstalar para={para} aoFechar={() => setVendo(false)} />,
  };
}

/** Flutua num canto, um pouco depois de a tela abrir. Quem fecha só vê de novo em duas semanas. */
export function ConviteInstalar({ para }: { para: Para }) {
  const situacao = useInstalacao();
  const { instalar, janela } = useInstalar(para);
  const [hora, setHora] = useState(false);
  const [fechado, setFechado] = useState(false);
  useEffect(() => {
    const espera = setTimeout(() => setHora(true), 2500);
    return () => clearTimeout(espera);
  }, []);
  return (
    <>
      {hora && !fechado && podeConvidar(situacao) && (
        <div className="convite-instalar">
          <button onClick={instalar}><Download aria-hidden /> Instalar o app</button>
          <button aria-label="Agora não" onClick={() => {
            gravarFechouInstalar();
            setFechado(true);
          }}><X aria-hidden /></button>
        </div>
      )}
      {janela}
    </>
  );
}

/** Fica sempre no perfil, mesmo para quem fechou o convite. */
export function CartaoInstalar({ para }: { para: Para }) {
  const situacao = useInstalacao();
  const { instalar, janela } = useInstalar(para);
  if (situacao === "instalado") return null;
  return (
    <section className="cartao largo cartao-instalar">
      <span><Smartphone aria-hidden /></span>
      <div>
        <h2>{situacao === "acabou" ? "App instalado" : "Tenha o iziFood no seu aparelho"}</h2>
        <p>{situacao === "acabou" ? "Procure o ícone do iziFood junto dos seus outros apps." : MOTIVO[para]}</p>
      </div>
      {situacao !== "acabou" && <button className="botao principal" onClick={instalar}><Download /> Instalar o app</button>}
      {janela}
    </section>
  );
}

/** No iPhone, aviso só chega com o app instalado. */
export function InstalarParaAvisos({ para }: { para: Para }) {
  const { instalar, janela } = useInstalar(para);
  return (
    <div className="faixa">
      <Smartphone aria-hidden />
      <span>No iPhone, os avisos chegam com o app instalado.</span>
      <button className="botao secundario pequeno" onClick={instalar}>Ver como instalar</button>
      {janela}
    </div>
  );
}
