import { createContext, type FormEvent, Fragment, type ReactNode, type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { paraCentavos, telefoneValido } from "../lib/formato";

/** O que falta em cada campo, pelo id dele. Campo lê daqui e mostra embaixo. */
export const Falhas = createContext<Record<string, string>>({});

type Entrada = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export interface Etapa {
  chave: string;
  titulo: string;
  apoio?: ReactNode;
  conteudo: ReactNode;
  /** O que os campos sozinhos não sabem dizer. Devolve a mensagem quando falta algo. */
  conferir?: () => string | undefined;
  /** Antes de passar para a próxima, já com tudo certo nesta. Só passa quando chamar seguir. */
  aoAvancar?: (dados: FormData, seguir: () => void) => void;
}

/** Para a seta de voltar, que fica no alto da janela. voltar: false quando já está na primeira etapa. */
export interface Controle { voltar: () => boolean; irPara: (chave: string) => void }

/** Em palavras simples, o que está errado no campo. Vazio quando está certo. */
function oQueFalta(campo: Entrada): string {
  if (!campo.willValidate) return "";
  const v = campo.validity;
  const texto = campo.value.trim();
  if (campo.type === "tel" && texto && !telefoneValido(texto)) return "Digite com o DDD, por exemplo (11) 99999-0000.";
  if (campo.closest(".dinheiro") && texto && paraCentavos(texto) === null) return "Digite um valor, por exemplo 8,00.";
  if (v.valueMissing || (campo.required && !texto)) {
    return campo instanceof HTMLSelectElement || campo.role === "combobox" ? "Escolha uma opção." : "Falta preencher aqui.";
  }
  const minimo = campo instanceof HTMLSelectElement ? 0 : campo.minLength;
  if (texto && texto.length < minimo) return `Digite pelo menos ${minimo} caracteres.`;
  if (v.typeMismatch) return "Confira o e-mail. Ele é assim: voce@exemplo.com.";
  if (campo instanceof HTMLInputElement && (v.rangeUnderflow || v.rangeOverflow)) {
    return campo.type === "date" ? "Confira essa data." : `Use um número de ${campo.min} a ${campo.max}.`;
  }
  return v.valid ? "" : "Confira este campo.";
}

const camposDe = (lugar: Element) => [...lugar.querySelectorAll<Entrada>("input, select, textarea")];

/**
 * Todo formulário do app. Com etapas, mostra uma parte por vez e só avança com ela certa.
 * Nada se perde ao voltar: as partes escondidas continuam na página.
 */
export function Formulario(props: {
  /** Quem controla de fora já tem a seta: o botão de voltar não aparece embaixo. */
  controle?: Ref<Controle>;
  etapas?: Etapa[];
  /** Mostra as etapas juntas, uma embaixo da outra. Para tela grande. */
  juntas?: boolean;
  children?: ReactNode;
  /** O mesmo que o das etapas, para quando não há etapas. */
  conferir?: () => string | undefined;
  /** O que o servidor respondeu. */
  erro?: string;
  ocupado?: boolean;
  /** Texto do último botão. */
  botao?: ReactNode;
  /** No lugar do último botão, quando um só não basta. */
  final?: ReactNode;
  /** Para sair da primeira etapa. */
  aoVoltar?: () => void;
  voltar?: string;
  /** Deixa os botões sempre à vista, dentro de uma janela no computador. */
  fixo?: boolean;
  className?: string;
  aoEnviar: (dados: FormData, botao: string) => void | Promise<void>;
}) {
  const { etapas, ocupado } = props;
  const form = useRef<HTMLFormElement>(null);
  const [atual, setAtual] = useState(0);
  const [voltando, setVoltando] = useState(false);
  const [falhas, setFalhas] = useState<Record<string, string>>({});
  const [geral, setGeral] = useState("");
  const emEtapas = Boolean(etapas && etapas.length > 1 && !props.juntas);
  const passo = Math.min(atual, (etapas?.length ?? 1) - 1);
  const ultima = !emEtapas || passo === etapas!.length - 1;
  const trocou = useRef(0);
  const paraOnde = useRef<HTMLElement | null>(null);

  function ir(para: number) {
    trocou.current = Date.now();
    setVoltando(para < passo);
    setAtual(para);
    setGeral("");
    setFalhas({});
  }

  useImperativeHandle(props.controle, () => ({
    voltar: () => {
      if (passo > 0) ir(passo - 1);
      return passo > 0;
    },
    irPara: (chave) => ir(etapas!.findIndex((e) => e.chave === chave)),
  }));

  // Etapa nova começa do topo, com o foco no título ou, com teclado de verdade, já no primeiro campo.
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) return void (primeira.current = false);
    const parte = form.current?.querySelector<HTMLElement>(".etapa:not([hidden])");
    if (!parte || paraOnde.current) return;
    const campo = camposDe(parte).find((c) => c.type !== "hidden");
    const digita = window.matchMedia("(pointer: fine)").matches && campo?.matches("input:is([type=text], [type=tel], :not([type])):not([role=combobox])");
    (digita ? campo! : parte.querySelector<HTMLElement>(".titulo-etapa"))?.focus({ preventScroll: true });
    const janela = form.current!.closest("dialog");
    if (janela) janela.scrollTo(0, 0);
    else if (form.current!.getBoundingClientRect().top < 0) form.current!.scrollIntoView({ block: "start" });
  }, [passo]);
  useEffect(() => {
    const campo = paraOnde.current;
    paraOnde.current = null;
    if (!campo) return;
    campo.focus({ preventScroll: true });
    (campo.closest(".campo") ?? campo).scrollIntoView({ block: "center" });
  });

  /** Mostra o que falta e leva até o primeiro. */
  function conferir(partes: { lugar: Element; numero: number; regra?: () => string | undefined }[]) {
    for (const { lugar, regra, numero } of partes) {
      const erradas: Record<string, string> = {};
      let solta = "";
      let primeiro: Entrada | undefined;
      for (const campo of camposDe(lugar)) {
        const falta = oQueFalta(campo);
        if (!falta) continue;
        primeiro ??= campo;
        if (campo.id && campo.closest(".campo")) erradas[campo.id] = falta;
        else solta ||= campo.dataset.falta ?? falta;
      }
      const daEtapa = regra?.() ?? "";
      if (!primeiro && !daEtapa) continue;
      if (emEtapas && numero !== passo) ir(numero);
      setFalhas(erradas);
      setGeral(daEtapa || solta);
      if (primeiro) paraOnde.current = primeiro;
      return false;
    }
    setFalhas({});
    setGeral("");
    return true;
  }

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Um toque duplo em Continuar não pode valer também para o botão que aparece no lugar.
    if (ocupado || Date.now() - trocou.current < 350) return;
    const partes = etapas
      ? [...form.current!.querySelectorAll(".etapa")].map((lugar, numero) => ({ lugar, numero, regra: etapas[numero]?.conferir }))
      : [{ lugar: form.current!, numero: 0, regra: props.conferir }];
    if (!conferir(ultima ? partes : partes.slice(passo, passo + 1))) return;
    if (!ultima) {
      const seguir = () => ir(passo + 1);
      const { aoAvancar } = etapas![passo]!;
      return aoAvancar ? aoAvancar(new FormData(form.current!), seguir) : seguir();
    }
    const botao = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    void props.aoEnviar(new FormData(form.current!), botao?.value ?? "");
  }

  /** O aviso some assim que o campo fica certo. */
  function rever(alvo: Element) {
    if (alvo.closest("button:not([type=button])")) return; // enviar já confere tudo
    if (!geral && !Object.keys(falhas).length) return;
    setTimeout(() => {
      setGeral("");
      setFalhas((antes) => Object.fromEntries(Object.entries(antes).flatMap(([id]) => {
        const campo = document.getElementById(id) as Entrada | null;
        const falta = campo ? oQueFalta(campo) : "";
        return falta ? [[id, falta]] : [];
      })));
    });
  }

  const erro = geral || props.erro;
  const voltar = props.controle ? undefined : passo > 0 && emEtapas ? () => ir(passo - 1) : props.aoVoltar;
  return (
    <Falhas value={falhas}>
      <form ref={form} data-partes={props.etapas && !props.juntas ? "" : undefined} className={props.className} noValidate onSubmit={enviar} onInput={(e) => rever(e.target as Element)} onClick={(e) => rever(e.target as Element)}>
        {emEtapas && (
          <div className="andamento">
            <span aria-hidden>{etapas!.map((e, i) => <i key={e.chave} className={i <= passo ? "feita" : undefined} />)}</span>
            <small>Etapa {passo + 1} de {etapas!.length}</small>
          </div>
        )}
        {etapas?.map((e, i) => (
          <section key={e.chave} className={voltando ? "etapa volta" : "etapa"} hidden={emEtapas && i !== passo}>
            <div>
              <h2 className="titulo-etapa" tabIndex={-1}>{e.titulo}</h2>
              {e.apoio && <p>{e.apoio}</p>}
            </div>
            {e.conteudo}
          </section>
        ))}
        {props.children}
        {erro && <p className="erro" role="alert">{erro}</p>}
        {(props.botao || props.final || !ultima) && (
          <div className={props.fixo ? "acoes fixas" : "acoes"}>
            {ultima
              ? <Fragment key="fim">{props.final ?? <button className="botao principal" disabled={ocupado}>{props.botao}</button>}</Fragment>
              : <button key="continuar" className="botao principal">Continuar</button>}
            {voltar && <button type="button" className="botao texto" disabled={ocupado} onClick={voltar}>{(passo === 0 && props.voltar) || "Voltar"}</button>}
          </div>
        )}
      </form>
    </Falhas>
  );
}
