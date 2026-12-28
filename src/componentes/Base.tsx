import { ArrowLeft, X } from "lucide-react";
import { type ReactNode, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ESTE_APP, NOMES } from "../lib/apps";
import { gestosDaJanela, travarFundo, vigiarFormularios } from "../lib/gestosDaJanela";
import { Ir } from "./Ir";
import { Falhas } from "./Formulario";

export const Carregando = ({ texto }: { texto?: string }) => (
  <div className="carregando" role="status">
    <span className="giro" />
    {texto ?? <span className="so-leitor">Carregando</span>}
  </div>
);

/** Símbolo do iziFood com o nome escrito como nos outros apps izi. */
export const Marca = ({ tamanho }: { tamanho?: "grande" | "mini" }) => (
  <span className={`marca ${tamanho ?? ""}`} role="img" aria-label={NOMES[ESTE_APP]}>
    <svg viewBox="0 0 64 54" aria-hidden>
      <path fill="currentColor" d="M64 29.4545C64 30.7565 63.4813 32.0052 62.5581 32.9258C61.6348 33.8464 60.3826 34.3636 59.0769 34.3636H4.92308C3.6174 34.3636 2.36519 33.8464 1.44194 32.9258C0.51868 32.0052 0 30.7565 0 29.4545C0 28.1526 0.51868 26.9039 1.44194 25.9833C2.36519 25.0627 3.6174 24.5455 4.92308 24.5455H59.0769C60.3826 24.5455 61.6348 25.0627 62.5581 25.9833C63.4813 26.9039 64 28.1526 64 29.4545ZM12.3077 39.2727H4.92308C4.92308 43.1786 6.47912 46.9246 9.24889 49.6865C12.0187 52.4484 15.7753 54 19.6923 54H44.3077C48.2247 54 51.9814 52.4484 54.7511 49.6865C57.5209 46.9246 59.0769 43.1786 59.0769 39.2727H12.3077ZM9.84615 19.6364H4.92308V9.81818C4.92308 7.21424 5.96044 4.71694 7.80695 2.87568C9.65346 1.03441 12.1579 0 14.7692 0H49.2308C51.8421 0 54.3465 1.03441 56.1931 2.87568C58.0396 4.71694 59.0769 7.21424 59.0769 9.81818V19.6364H9.84615ZM49.2308 12.2727C49.2308 12.9237 49.4901 13.548 49.9517 14.0084C50.4134 14.4687 51.0395 14.7273 51.6923 14.7273C52.3452 14.7273 52.9713 14.4687 53.4329 14.0084C53.8945 13.548 54.1538 12.9237 54.1538 12.2727C54.1538 11.6217 53.8945 10.9974 53.4329 10.5371C52.9713 10.0768 52.3452 9.81818 51.6923 9.81818C51.0395 9.81818 50.4134 10.0768 49.9517 10.5371C49.4901 10.9974 49.2308 11.6217 49.2308 12.2727ZM39.3846 7.36364C39.3846 8.01462 39.644 8.63895 40.1056 9.09926C40.5672 9.55958 41.1933 9.81818 41.8462 9.81818C42.499 9.81818 43.1251 9.55958 43.5867 9.09926C44.0484 8.63895 44.3077 8.01462 44.3077 7.36364C44.3077 6.71265 44.0484 6.08833 43.5867 5.62801C43.1251 5.16769 42.499 4.90909 41.8462 4.90909C41.1933 4.90909 40.5672 5.16769 40.1056 5.62801C39.644 6.08833 39.3846 6.71265 39.3846 7.36364ZM29.5385 12.2727C29.5385 12.9237 29.7978 13.548 30.2594 14.0084C30.7211 14.4687 31.3472 14.7273 32 14.7273C32.6528 14.7273 33.2789 14.4687 33.7406 14.0084C34.2022 13.548 34.4615 12.9237 34.4615 12.2727C34.4615 11.6217 34.2022 10.9974 33.7406 10.5371C33.2789 10.0768 32.6528 9.81818 32 9.81818C31.3472 9.81818 30.7211 10.0768 30.2594 10.5371C29.7978 10.9974 29.5385 11.6217 29.5385 12.2727ZM19.6923 7.36364C19.6923 8.01462 19.9516 8.63895 20.4133 9.09926C20.8749 9.55958 21.501 9.81818 22.1538 9.81818C22.8067 9.81818 23.4328 9.55958 23.8944 9.09926C24.356 8.63895 24.6154 8.01462 24.6154 7.36364C24.6154 6.71265 24.356 6.08833 23.8944 5.62801C23.4328 5.16769 22.8067 4.90909 22.1538 4.90909C21.501 4.90909 20.8749 5.16769 20.4133 5.62801C19.9516 6.08833 19.6923 6.71265 19.6923 7.36364ZM9.84615 12.2727C9.84615 12.9237 10.1055 13.548 10.5671 14.0084C11.0288 14.4687 11.6549 14.7273 12.3077 14.7273C12.9605 14.7273 13.5866 14.4687 14.0483 14.0084C14.5099 13.548 14.7692 12.9237 14.7692 12.2727C14.7692 11.6217 14.5099 10.9974 14.0483 10.5371C13.5866 10.0768 12.9605 9.81818 12.3077 9.81818C11.6549 9.81818 11.0288 10.0768 10.5671 10.5371C10.1055 10.9974 9.84615 11.6217 9.84615 12.2727Z" />
    </svg>
    <span aria-hidden><b>izi</b>Food</span>
    {ESTE_APP !== "cliente" && <em aria-hidden>{NOMES[ESTE_APP].split(" ")[1]}</em>}
  </span>
);

export const LinksLegais = () => (
  <p className="legais"><Ir app="cliente" to="/sobre">Sobre</Ir><Link to="/termos">Termos de uso</Link><Link to="/privacidade">Privacidade</Link></p>
);

/** Fica no fim da página, mesmo quando o conteúdo é curto. assinado: na página da loja, que não tem a nossa marca no alto. */
export const Rodape = ({ assinado }: { assinado?: boolean }) => (
  <footer className="rodape">
    {assinado && <Link className="assinatura" to="/sobre">Pedidos pelo <Marca tamanho="mini" /></Link>}
    <LinksLegais />
  </footer>
);

/** Abre em outra aba, para não perder o que a pessoa já preencheu. */
export const Aceite = ({ ao }: { ao: string }) => (
  <small className="aceite">
    {ao}, você aceita os <a href="/termos" target="_blank" rel="noreferrer">termos de uso</a> e
    a <a href="/privacidade" target="_blank" rel="noreferrer">política de privacidade</a>.
  </small>
);

export const TelaMarca = ({ children }: { children: ReactNode }) => (
  <div className="tela-marca">
    <Marca tamanho="grande" />
    <div className="caixa">{children}</div>
  </div>
);

export function Campo(props: {
  rotulo: string;
  dica?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  const falta = useContext(Falhas)[id];
  useEffect(() => {
    if (!falta) return;
    const campo = document.getElementById(id);
    campo?.setAttribute("aria-invalid", "true");
    campo?.setAttribute("aria-describedby", `${id}-falta`);
    return () => {
      campo?.removeAttribute("aria-invalid");
      campo?.removeAttribute("aria-describedby");
    };
  }, [id, falta]);
  return (
    <div className="campo">
      <label htmlFor={id}>{props.rotulo}</label>
      {props.children(id)}
      {falta ? <small className="erro falta" id={`${id}-falta`}>{falta}</small> : props.dica && <small>{props.dica}</small>}
    </div>
  );
}

/** Botão que trava enquanto a ação roda, para um toque duplo não enviar duas vezes. */
export function BotaoAcao(props: { acao: () => Promise<unknown>; classe?: string; desligado?: boolean; children: ReactNode }) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <button
      type="button"
      className={`botao ${props.classe ?? ""}`}
      disabled={ocupado || props.desligado}
      aria-busy={ocupado}
      onClick={async () => {
        setOcupado(true);
        await props.acao().finally(() => setOcupado(false));
      }}
    >
      {props.children}
    </button>
  );
}

/**
 * O React já tirou a janela da tela. Ela volta por um instante, só como imagem, para terminar de fechar com calma.
 * Quem está por baixo já pode ser tocado.
 */
export function despedir(janela: HTMLDialogElement, lugar: Node | null, rolagem: number) {
  if (janela.isConnected || !lugar?.isConnected || !janela.showPopover) return;
  janela.inert = true;
  janela.popover = "manual";
  janela.classList.add("saindo");
  janela.removeAttribute("aria-labelledby");
  lugar.appendChild(janela);
  janela.showPopover();
  janela.setAttribute("open", "");
  janela.scrollTop = rolagem;
  const fim = () => janela.remove();
  janela.addEventListener("animationend", (e) => e.target === janela && fim());
  setTimeout(fim, 400);
}

/**
 * Fecha no X, tocando fora, puxando para baixo no celular e no voltar do aparelho.
 * espacada: para conteúdo solto, sem um formulário que já cuide dos espaços.
 * aoVoltar: põe a seta no alto, e o voltar do aparelho passa a valer por ela. Devolve se havia para onde voltar.
 * soVoltar: fechar e voltar dão no mesmo, então fica só a seta.
 * segura: há algo que daria trabalho refazer e que não está num campo de formulário. Os campos ela confere sozinha.
 */
export function Janela(props: { titulo: string; espacada?: boolean; segura?: boolean; aoVoltar?: () => boolean; soVoltar?: boolean; aoFechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [saindo, setSaindo] = useState(false);
  const preenchido = useRef<() => boolean>(null);
  /** Todo jeito de sair que pode ser sem querer passa por aqui. O X não: quem toca nele quer sair. */
  const sair = () => (props.segura || preenchido.current!() ? setSaindo(true) : props.aoFechar());
  const recuar = () => { if (!props.aoVoltar?.()) sair(); };
  const sairAgora = useRef(sair);
  useLayoutEffect(() => void (sairAgora.current = sair));
  useLayoutEffect(() => {
    const janela = ref.current!;
    janela.showModal();
    preenchido.current = vigiarFormularios(janela);
    const soltar = gestosDaJanela(janela, () => sairAgora.current());
    const destravar = travarFundo();
    return () => {
      soltar();
      destravar();
      const lugar = janela.parentNode;
      const rolagem = janela.scrollTop;
      janela.close();
      queueMicrotask(() => despedir(janela, lugar, rolagem));
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={props.espacada ? "espacada" : undefined}
      aria-labelledby={id}
      onCancel={(e) => {
        // Chega aqui também o de uma janela aberta por cima e o de quem desistiu de escolher uma foto.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        recuar();
      }}
    >
      <header>
        {props.aoVoltar && <button type="button" className="icone" aria-label="Voltar" onClick={recuar}><ArrowLeft /></button>}
        <h2 id={id}>{props.titulo}</h2>
        {!props.soVoltar && (
          <button type="button" className="icone" aria-label="Fechar" onClick={props.aoFechar}>
            <X />
          </button>
        )}
      </header>
      {props.children}
      {saindo && (
        <Janela espacada titulo="Sair sem salvar?" aoFechar={() => setSaindo(false)}>
          <p>O que você preencheu aqui vai se perder.</p>
          <div className="acoes">
            <button type="button" className="botao principal" onClick={() => setSaindo(false)}>Continuar aqui</button>
            <button type="button" className="botao texto" onClick={() => { setSaindo(false); props.aoFechar(); }}>Sair sem salvar</button>
          </div>
        </Janela>
      )}
    </dialog>
  );
}

export function Vazio({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="vazio">
      <h2>{titulo}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}
