import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import logoClaro from "../logo-claro.svg";

export const Carregando = ({ texto }: { texto?: string }) => (
  <div className="carregando" role="status">
    <span className="giro" />
    {texto ?? <span className="so-leitor">Carregando</span>}
  </div>
);

export const TelaMarca = ({ children }: { children: ReactNode }) => (
  <div className="tela-marca">
    <img src={logoClaro} alt="iziFood" width={200} />
    <div className="caixa">{children}</div>
  </div>
);

export function Campo(props: {
  rotulo: string;
  dica?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="campo">
      <label htmlFor={id}>{props.rotulo}</label>
      {props.children(id)}
      {props.dica && <small>{props.dica}</small>}
    </div>
  );
}

/** Botão que trava enquanto a ação roda, para um toque duplo não enviar duas vezes. */
export function BotaoAcao(props: { acao: () => Promise<void>; classe?: string; children: ReactNode }) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <button
      type="button"
      className={`botao ${props.classe ?? ""}`}
      disabled={ocupado}
      onClick={async () => {
        setOcupado(true);
        await props.acao().finally(() => setOcupado(false));
      }}
    >
      {props.children}
    </button>
  );
}

/** espacada: para conteúdo solto, sem um formulário que já cuide dos espaços. */
export function Janela(props: { titulo: string; espacada?: boolean; aoFechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const janela = ref.current!;
    janela.showModal();
    return () => janela.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={props.espacada ? "espacada" : undefined}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        props.aoFechar();
      }}
    >
      <header>
        <h2 id={id}>{props.titulo}</h2>
        <button type="button" className="icone" aria-label="Fechar" onClick={props.aoFechar}>
          <X />
        </button>
      </header>
      {props.children}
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
