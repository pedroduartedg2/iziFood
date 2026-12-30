import type { Session } from "@supabase/supabase-js";
import { Bike, Calculator, Download, FileText, LayoutGrid, MessageCircle, Play, Send, Store, UtensilsCrossed } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Avatar } from "../componentes/Avatar";
import { BotaoAcao, Carregando, Janela, Marca, TelaMarca, Vazio } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { Escolha } from "../componentes/Campos";
import { Foto } from "../componentes/Foto";
import { CartaoInstalar } from "../componentes/Instalar";
import { enderecoDo, ESTE_APP } from "../lib/apps";
import { DEMOS, linkDaDemo, logoDaDemo, TIPOS_DEMO } from "../lib/demonstracao";
import { chaveDe, nomeDe } from "../lib/cidadeDemo";
import { lerConviteDoLink } from "../lib/convite";
import { completarConta } from "../lib/entrada";
import { comCodigo, guardarMeuCodigo } from "../lib/indicacao";
import { type Area, baixarMaterial, type Fase, linkDoMaterial, type Material } from "../lib/material";
import { chamar, supabase, temSessao } from "../lib/supabase";
import type { Conta } from "../lib/tipos";
import { usePrecos } from "../lib/usePrecos";
import { FormEntrar, NovaSenha } from "./Entrar";
import { descreverPrecos } from "./Plano";

const LINKS = [
  { Icone: Calculator, nome: "Simulador", para: "Mande depois da visita, para a loja fazer a conta", link: `${enderecoDo("cliente")}/sobre#simular`, texto: "Veja quanto o iziFood custa para a sua loja" },
  { Icone: Store, nome: "Cadastrar loja", para: "Abra no celular do dono e crie a conta junto", link: `${enderecoDo("loja")}/?criar=loja`, texto: "Cadastre sua loja no iziFood" },
  { Icone: Bike, nome: "Cadastrar entregador", para: "De moto ou carro, precisa da CNH digital em PDF", link: `${enderecoDo("entregador")}/?criar=entregador`, texto: "Cadastre-se para fazer entregas com o iziFood" },
  { Icone: UtensilsCrossed, nome: "Loja para testar de verdade", para: "O pedido chega no painel, do começo ao fim", link: `${enderecoDo("cliente")}/izi-burger`, texto: "Veja como fica o cardápio de uma loja no iziFood" },
];

const FASES: Record<Fase, string> = {
  analise: "Esperando aprovação", cardapio: "Falta o cardápio", pronta: "Pronta, ainda sem pedido", vendendo: "Já vende pelo app", bloqueada: "Bloqueada",
};

/** O último tipo de loja mostrado, neste aparelho. */
const TIPO = "representante-tipo";
/** A última cidade escolhida, neste aparelho. */
const CIDADE = "representante-cidade";

/** No celular o PDF vai direto para o WhatsApp. No computador, baixa. */
const MANDA_ARQUIVO = Boolean(navigator.canShare?.({ files: [new File(["x"], "x.pdf", { type: "application/pdf" })] }));

/** Área do representante de vendas. Só abre para o e-mail que quem opera o iziFood liberou. */
export function Representante() {
  const [sessao, setSessao] = useState<Session | null | undefined>();
  const [recuperando, setRecuperando] = useState(false);
  const [area, setArea] = useState<Area | null | undefined>();
  const [falhou, setFalhou] = useState(false);
  const usuario = sessao?.user.id;
  const [convite] = useState(lerConviteDoLink);
  // Já entrou: o convite sai do endereço.
  useEffect(() => { if (usuario && convite) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search); }, [usuario, convite]);

  useEffect(() => {
    const antes = document.title;
    document.title = "Área do representante";
    const { data } = supabase.auth.onAuthStateChange((evento, nova) => {
      setSessao(nova);
      if (evento === "PASSWORD_RECOVERY") setRecuperando(true);
    });
    return () => {
      document.title = antes;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    setArea(undefined);
    if (!usuario) return;
    let vivo = true;
    const buscar = async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) await completarConta(data.session.user).catch((e) => console.error("conta", e));
      try {
        const nova = await chamar<Area | null>("area_do_representante");
        if (!vivo) return;
        guardarMeuCodigo(nova?.codigo ?? null);
        setArea(nova);
      } catch {
        if (!vivo) return;
        setFalhou(true);
        setTimeout(() => vivo && void buscar(), 3000);
      }
    };
    void buscar();
    return () => { vivo = false; };
  }, [usuario]);

  if (sessao === undefined) return temSessao() ? <Esqueleto como="painel" /> : <Carregando />;
  if (recuperando && sessao) return <NovaSenha aoTerminar={() => setRecuperando(false)} />;
  if (!sessao) {
    return (
      <TelaMarca>
        <FormEntrar email={convite?.email} inicial={convite?.criar ? "criar" : "entrar"}
          aviso={convite?.criar ? "Seu acesso de representante está liberado. Escolha uma senha para começar." : "Área do representante. Entre com o e-mail que o iziFood liberou."} volta={window.location.pathname} />
      </TelaMarca>
    );
  }
  if (area === undefined) return falhou ? <Carregando texto="Sem conexão. Tentando de novo..." /> : <Esqueleto como="painel" />;
  if (!area) {
    return (
      <TelaMarca>
        <h1>Acesso não liberado</h1>
        <p>Esta área é só do representante do iziFood. A conta {sessao.user.email} ainda não está na lista. Peça para liberarem este e-mail.</p>
        <button className="botao principal" onClick={() => void supabase.auth.signOut()}>Entrar com outra conta</button>
        <a className="botao texto" href={enderecoDo("cliente")}>Ir para o iziFood</a>
      </TelaMarca>
    );
  }
  return <Dentro area={area} email={sessao.user.email ?? ""} />;
}

function Dentro({ area, email }: { area: Area; email: string }) {
  const [conta, setConta] = useState<Conta | null>(null);
  useEffect(() => void chamar<Conta>("minha_conta").then(setConta, () => {}), []); // sem ela, ficam o nome da lista e as iniciais
  const [vendo, setVendo] = useState(false);
  const nome = area.nome ?? conta?.nome ?? email;
  const { precos } = usePrecos();
  const [chave, setChave] = useState(() => localStorage.getItem(CIDADE) ?? "");
  const [tipo, setTipo] = useState(() => TIPOS_DEMO.find((t) => t === localStorage.getItem(TIPO)) ?? TIPOS_DEMO[0]!);
  const cidades = [...area.cidades].sort((a, b) => a.cidade.localeCompare(b.cidade, "pt-BR"));
  const daqui = cidades.find((l) => chaveDe(l) === chave) ?? cidades[0];
  /** Para quem recebe o link, só a escolhida. Para o representante, todas, para trocar lá dentro. */
  const mandar = daqui ? [daqui] : [];
  /** Todo link que sai daqui leva o código: a loja que se cadastrar por ele fica ligada a esta pessoa. */
  const meu = (link: string) => comCodigo(link, area.codigo);
  const abrir = daqui ? [daqui, ...cidades.filter((l) => l !== daqui)] : [];
  return (
    <div className="painel">
      <header className="topo">
        <Link to="/" aria-label="Página inicial"><Marca /></Link>
        <button className="conta rp-conta" aria-label="Sua conta" onClick={() => setVendo(true)}>
          <Avatar nome={nome} foto={conta?.foto} />
        </button>
      </header>
      <main className="estreito">
        <h1>{area.nome ? `Oi, ${area.nome.split(" ")[0]}` : "Área do representante"}</h1>
        <section className="rp-visita">
          <h2>Vai visitar uma loja?</h2>
          <p>Coloque o nome, o logo e a cor dela, e apresente como se já estivesse pronta.</p>
          <Link className="botao principal" to="/apresentar"><Play /> Preparar visita</Link>
        </section>
        {area.codigo && (
          <section className="cartao largo">
            <h2>Suas lojas{area.lojas.length > 0 && ` (${area.lojas.length})`}</h2>
            <p className="rp-codigo">Seu código <b className="copiavel">{area.codigo}</b></p>
            <small>Ele já vai em todos os links desta página. Se o dono se cadastrar sem o link, peça para digitar o código no fim do cadastro.</small>
            {area.lojas.length > 0 && (
              <ul className="rp-lojas">
                {area.lojas.map((l) => (
                  <li key={l.criado_em + l.nome}><Store aria-hidden /><div><b>{l.nome}</b><small>{nomeDe(l)}, desde {new Date(l.criado_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</small></div><span data-fase={l.fase}>{FASES[l.fase]}</span></li>
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="rp-market">
          <h2>Lojas de demonstração</h2>
          <p>Escolha o tipo da loja. Peça em <b>Cardápio</b> e veja o pedido chegar em <b>Painel</b>, a tela de quem é dono. Nada é enviado.</p>
          <div className="rp-tipos" role="group" aria-label="Tipo de loja">
            {TIPOS_DEMO.map((t) => (
              <button key={t} aria-pressed={t === tipo} onClick={() => {
                setTipo(t);
                localStorage.setItem(TIPO, t);
              }}><Foto caminho={logoDaDemo(t)} /><span>{DEMOS[t].tipo}</span></button>
            ))}
          </div>
          <div className="rp-abrir">
            <a className="botao principal" href={meu(linkDaDemo(`/${tipo}/painel`, abrir))} target="_blank" rel="noreferrer" aria-label={`Painel de ${DEMOS[tipo].tipo}`}>Painel</a>
            <a className="botao secundario" href={meu(linkDaDemo(`/${tipo}`, abrir))} target="_blank" rel="noreferrer" aria-label={`Cardápio de ${DEMOS[tipo].tipo}`}>Cardápio</a>
            <a className="botao secundario" href={`https://wa.me/?text=${encodeURIComponent(`Veja como fica o seu cardápio no iziFood: ${meu(linkDaDemo(`/${tipo}`, mandar))}`)}`}
              target="_blank" rel="noreferrer" aria-label={`Enviar ${DEMOS[tipo].tipo} pelo WhatsApp`}><MessageCircle aria-hidden /> Enviar</a>
          </div>
        </section>
        <h2>Documentos</h2>
        {area.materiais.length
          ? <ul className="linhas">{area.materiais.map((m) => <Documento key={m.id} material={m} />)}</ul>
          : <Vazio titulo="Nenhum documento ainda">Quando o iziFood colocar, aparece aqui.</Vazio>}
        <section className="rp-market">
          <div className="rp-logos" aria-hidden>{TIPOS_DEMO.map((tipo) => <Foto key={tipo} caminho={logoDaDemo(tipo)} />)}</div>
          <h2>Marketplace</h2>
          <p>O iziFood como o cliente vê: todas as lojas de demonstração juntas, com busca por loja e por comida.</p>
          <div className="rp-botoes">
            <a className="botao principal" href={meu(linkDaDemo("", abrir))} target="_blank" rel="noreferrer" aria-label="Abrir o marketplace"><LayoutGrid aria-hidden /> Abrir</a>
            <a className="botao secundario" href={`https://wa.me/?text=${encodeURIComponent(`Veja como o iziFood mostra as lojas para quem vai pedir: ${meu(linkDaDemo("", mandar))}`)}`}
              target="_blank" rel="noreferrer" aria-label="Enviar o marketplace pelo WhatsApp"><MessageCircle aria-hidden /> Enviar</a>
          </div>
          <a className="botao texto" href={enderecoDo("cliente")} target="_blank" rel="noreferrer">Ver as lojas que já estão no iziFood</a>
        </section>
        {daqui && (
          <section className="cartao largo">
            <h2>Cidade das demonstrações</h2>
            {cidades.length > 1 ? (
              <Escolha rotulo="As lojas de exemplo aparecem nela" valor={chaveDe(daqui)} opcoes={cidades.map((l) => [chaveDe(l), nomeDe(l)] as const)}
                aoMudar={(nova) => {
                  setChave(nova);
                  localStorage.setItem(CIDADE, nova);
                }} />
            ) : <p>As lojas de exemplo aparecem em {nomeDe(daqui)}.</p>}
          </section>
        )}
        <h2>Links para usar na rua</h2>
        <ul className="linhas">
          {LINKS.map((l) => ({ ...l, link: l.nome === "Cadastrar entregador" ? l.link : meu(l.link) })).map(({ Icone, nome, para, link, texto }) => (
            <li key={nome} className="linha rp-linha">
              <Icone aria-hidden />
              <a href={link} target="_blank" rel="noreferrer"><b>{nome}</b><span>{para}</span></a>
              <a className="icone" href={`https://wa.me/?text=${encodeURIComponent(`${texto}: ${link}`)}`} target="_blank" rel="noreferrer"
                aria-label={`Enviar ${nome} pelo WhatsApp`}><MessageCircle /></a>
            </li>
          ))}
        </ul>
        {precos && descreverPrecos(precos) !== "nada" && (
          <section className="cartao largo">
            <h2>Preço de hoje</h2>
            <p>{precos.dias_gratis > 0 && `${precos.dias_gratis} dias grátis. Depois, `}{descreverPrecos(precos)}.</p>
            <small>Pedido pelo link da loja, pela mesa ou pelo balcão não paga comissão. A taxa de entrega também não.</small>
          </section>
        )}
        {ESTE_APP === "vendas" && <CartaoInstalar para="vendas" />}
      </main>
      {vendo && (
        <Janela espacada titulo="Sua conta" aoFechar={() => setVendo(false)}>
          <div className="rp-quem">
            <Avatar nome={nome} foto={conta?.foto} medio />
            <div><b>{nome}</b>{nome !== email && <p className="copiavel">{email}</p>}</div>
          </div>
          <button className="botao secundario" onClick={() => void supabase.auth.signOut()}>Sair</button>
        </Janela>
      )}
    </div>
  );
}

function Documento({ material }: { material: Material }) {
  const [link, setLink] = useState("");
  const [recado, setRecado] = useState("");
  const pronto = useRef<File | null>(null);
  const renovar = useCallback(() => void linkDoMaterial(material.arquivo).then((novo) => novo && setLink(novo), () => {}), [material.arquivo]);
  // O link vence em 1 hora: ganha outro quando a pessoa volta para a página.
  useEffect(() => {
    renovar();
    const voltou = () => document.visibilityState === "visible" && renovar();
    document.addEventListener("visibilitychange", voltou);
    return () => document.removeEventListener("visibilitychange", voltou);
  }, [renovar]);

  async function mandar() {
    setRecado("");
    try {
      pronto.current ??= await baixarMaterial(material);
      if (MANDA_ARQUIVO) return await navigator.share({ files: [pronto.current] });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(pronto.current);
      a.download = pronto.current.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (e) {
      const { name, message } = e as Error;
      // Fechar a janela de compartilhar também cai aqui, e não é erro.
      if (name === "AbortError") return;
      // Demorou para baixar, e o celular pede um novo toque para abrir o WhatsApp.
      setRecado(name === "NotAllowedError" ? "Pronto. Toque em enviar de novo." : message);
    }
  }

  return (
    <li className="linha rp-linha">
      <FileText aria-hidden />
      <a href={link || undefined} target="_blank" rel="noreferrer"><b>{material.titulo}</b><span role="status">{recado || "Toque para abrir"}</span></a>
      <BotaoAcao classe="secundario pequeno" acao={mandar}>{MANDA_ARQUIVO ? <><Send /> Enviar</> : <><Download /> Baixar</>}</BotaoAcao>
    </li>
  );
}
