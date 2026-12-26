import {
  BellOff, BellRing, Check, Compass, Copy, Download, EllipsisVertical, LogIn, type LucideIcon, MonitorDown, RotateCw, Settings, Share, SlidersHorizontal, Smartphone, SquarePlus, X,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { gravarAbreNoPainel, gravarFechouInstalar } from "../lib/aparelho";
import { ESTE_APP, type NomeApp, NOMES, PAINEL_ANTIGO } from "../lib/apps";
import { abertoComoApp, caminho, instalarComUmToque, podeConvidar, useInstalacao } from "../lib/instalar";
import { Janela } from "./Base";
import { Ir } from "./Ir";

type Para = NomeApp;
const NOME = NOMES[ESTE_APP];

const MOTIVO: Record<Para, string> = {
  cliente: "Peça com um toque e saiba na hora quando o pedido andar.",
  loja: "Abra com um toque e receba o aviso de pedido novo mesmo com o app fechado.",
  entregador: "Abra com um toque e receba as chamadas mesmo com o app fechado.",
  vendas: "Abra com um toque na hora da visita.",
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
      [Check, "Confirme em Instalar", `O ícone do ${NOME} fica junto dos seus outros apps.`],
    ];
    case "mac": return [
      [Share, "Abra o menu Arquivo", "Fica no alto da tela, com o Safari aberto."],
      [SquarePlus, "Escolha Adicionar ao Dock", `O ${NOME} fica junto dos seus outros apps.`],
    ];
    case "firefox": return [
      [Compass, `Abra o ${NOME} no Chrome ou no Edge`, "O Firefox do computador não instala apps de sites."],
      [MonitorDown, "Clique no ícone de instalar", "Ele aparece no fim da barra de endereço."],
    ];
    default: return [
      [MonitorDown, "Clique no ícone de instalar", "Ele aparece no fim da barra de endereço, no Chrome e no Edge. Se já instalou, ali aparece Abrir no app."],
      [Check, "Confirme em Instalar", `O ${NOME} abre numa janela só dele e fica junto dos seus outros programas.`],
    ];
  }
}

export function PassosInstalar({ para, aoFechar }: { para: Para; aoFechar: () => void }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <Janela espacada titulo={`Instalar o ${NOME}`} aoFechar={aoFechar}>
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

/** O painel no endereço antigo não instala nada: leva para o app novo. O iziFood daqui passa a ser só o de fazer pedidos. */
function AbrirNovo({ para, classe }: { para: Para; classe: string }) {
  return <Ir app={para} className={`botao ${classe}`} to="/painel" onClick={() => gravarAbreNoPainel(false)}>Abrir o {NOMES[para]}</Ir>;
}
const mudou = (para: Para) => PAINEL_ANTIGO && para !== "cliente";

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
      {hora && !fechado && !mudou(para) && podeConvidar(situacao) && (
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
  if (mudou(para)) {
    return (
      <section className="cartao largo cartao-instalar">
        <span><Smartphone aria-hidden /></span>
        <div>
          <h2>{para === "loja" ? "A loja" : "Quem entrega"} agora tem um app só seu</h2>
          <p>Abra, entre com o mesmo e-mail e senha e instale. Depois, você pode apagar o ícone antigo.</p>
        </div>
        <AbrirNovo para={para} classe="principal" />
      </section>
    );
  }
  if (situacao === "instalado") return null;
  return (
    <section className="cartao largo cartao-instalar">
      <span><Smartphone aria-hidden /></span>
      <div>
        <h2>{situacao === "acabou" ? "App instalado" : `Tenha o ${NOME} no seu aparelho`}</h2>
        <p>{situacao === "acabou" ? `Procure o ícone do ${NOME} junto dos seus outros apps.` : MOTIVO[para]}</p>
      </div>
      {situacao !== "acabou" && <button className="botao principal" onClick={instalar}><Download /> Instalar o app</button>}
      {janela}
    </section>
  );
}

/** No iPhone, aviso só chega com o app instalado. */
export function InstalarParaAvisos({ para }: { para: Para }) {
  const { instalar, janela } = useInstalar(para);
  if (mudou(para)) return null; // o aviso de que mudou já está na tela
  return (
    <div className="faixa">
      <Smartphone aria-hidden />
      <span>No iPhone, os avisos chegam com o app instalado.</span>
      <button className="botao secundario pequeno" onClick={instalar}>Ver como instalar</button>
      {janela}
    </div>
  );
}

function passosDosAvisos(): Passo[] {
  const deNovo: Passo = [RotateCw, "Volte para cá", "A tela se acerta sozinha. Se este recado continuar, feche o app e abra de novo."];
  const app = abertoComoApp();
  switch (caminho()) {
    case "ios": return [
      [Settings, "Abra os Ajustes do iPhone", "É o ícone de engrenagem, na tela inicial."],
      [BellRing, `Toque em Notificações e procure ${NOME}`, "Os apps ficam em ordem alfabética."],
      [Check, "Ligue Permitir Notificações", "Deixe os sons ligados também."],
      deNovo,
    ];
    case "android": return [
      app
        ? [Smartphone, "Segure o dedo no ícone do app", "Fica na tela inicial. Depois toque em Informações do app, ou no i."]
        : [SlidersHorizontal, "Toque no ícone ao lado do endereço", "Fica à esquerda do endereço do site, no alto da tela. Depois toque em Permissões."],
      [BellRing, "Toque em Notificações", "Deixe em Permitir, com o som ligado."],
      deNovo,
    ];
    default: return [
      [SlidersHorizontal, "Clique no ícone ao lado do endereço", "Fica à esquerda do endereço do site, no alto da janela. Pode ser um cadeado."],
      [BellRing, "Ache Notificações", "Troque de Bloquear para Permitir."],
      deNovo,
    ];
  }
}

/** A pessoa disse não uma vez, e o navegador não deixa perguntar de novo. */
export function AvisosBloqueados({ para }: { para: Para }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="faixa">
      <BellOff aria-hidden />
      <span><b>Os avisos estão bloqueados.</b> {para === "loja" ? "Você pode perder pedidos" : "Você pode perder entregas"} com o app fechado.</span>
      <button className="botao secundario pequeno" onClick={() => setAberto(true)}>Como liberar</button>
      {aberto && (
        <Janela espacada titulo="Liberar os avisos" aoFechar={() => setAberto(false)}>
          <ol className="passos-instalar">
            {passosDosAvisos().map(([Icone, titulo, texto]) => (
              <li key={titulo}><span><Icone aria-hidden /></span><div><b>{titulo}</b><small>{texto}</small></div></li>
            ))}
          </ol>
          <button className="botao principal" onClick={() => setAberto(false)}>Entendi</button>
        </Janela>
      )}
    </div>
  );
}

/** No alto do painel antigo, até a pessoa mudar. */
export const AppMudou = ({ para }: { para: Para }) => mudou(para) && (
  <div className="faixa">
    <Smartphone aria-hidden />
    <span>{para === "loja" ? "A loja" : "Quem entrega"} agora tem um app só seu.</span>
    <AbrirNovo para={para} classe="secundario pequeno" />
  </div>
);
