import { Check, X } from "lucide-react";
import { Component, type ReactNode, type RefObject } from "react";

/** O que acabou de ser feito num pedido, mostrado em cima do cartão dele. */
export interface Feito {
  titulo: string;
  texto?: string;
  /** Recusado, cancelado ou devolvido: sem festa. */
  neutro?: boolean;
  /** Saiu da lista: o histórico acende, para a pessoa saber onde achar. */
  encerrou?: boolean;
  /** O cartão já chegou no lugar novo, e o recado some. */
  saindo?: boolean;
}

export function Selo({ feito }: { feito?: Feito }) {
  if (!feito) return null;
  const Icone = feito.neutro ? X : Check;
  return (
    <div className={`acao-feita${feito.neutro ? " neutro" : ""}${feito.saindo ? " saindo" : ""}`} role="status">
      <Icone aria-hidden />
      <b>{feito.titulo}</b>
      {feito.texto && <span>{feito.texto}</span>}
    </div>
  );
}

/** Mais que isto de uma vez é outra lista, e não um pedido andando. */
const MUITOS = 4;
const CALMA = "cubic-bezier(.2, .8, .2, 1)";
interface Lugar {
  e: HTMLElement;
  caixa: DOMRect;
  estado: string;
}

/**
 * Faz cada cartão deslizar do lugar antigo para o novo, até de uma coluna para outra, e sair com calma quando termina.
 * É uma classe porque só getSnapshotBeforeUpdate mede a tela no instante antes de o React mudar.
 */
export class Movimento extends Component<{ area: RefObject<HTMLElement | null>; children: ReactNode }> {
  andando = new Map<HTMLElement, Animation>();

  medir() {
    const lugares = new Map<string, Lugar>();
    this.props.area.current?.querySelectorAll<HTMLElement>("[data-cartao]:not(.fantasma)").forEach((e) =>
      lugares.set(e.dataset.cartao!, { e, caixa: e.getBoundingClientRect(), estado: e.querySelector(".estado")?.textContent ?? "" }));
    return lugares;
  }

  override getSnapshotBeforeUpdate() {
    return this.medir();
  }

  override componentDidUpdate(_: unknown, __: unknown, antes: Map<string, Lugar>) {
    const area = this.props.area.current;
    if (!area || !antes.size || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const animacao of this.andando.values()) animacao.cancel();
    this.andando.clear();
    const depois = this.medir();

    for (const [id, { e, caixa, estado }] of depois) {
      const velho = antes.get(id);
      if (!velho) continue;
      // Trocou de coluna: é um elemento novo, mas para quem olha é o mesmo cartão.
      if (velho.e !== e) e.style.animation = "none";
      const [x, y] = [velho.caixa.left - caixa.left, velho.caixa.top - caixa.top];
      if (Math.abs(x) + Math.abs(y) > 2) {
        const animacao = e.animate([{ translate: `${x}px ${y}px` }, { translate: "0 0" }], { duration: 480, easing: CALMA });
        // Quem mudou de situação passa por cima dos que só abriram espaço.
        e.style.zIndex = velho.estado !== estado ? "2" : "1";
        animacao.onfinish = () => {
          this.andando.delete(e);
          e.style.zIndex = "";
        };
        this.andando.set(e, animacao);
      }
      // Sem estado dos dois lados, só trocou o jeito de ver.
      if (velho.estado && estado && velho.estado !== estado && !e.querySelector(".acao-feita")) acender(e);
    }

    const sumiram = [...antes].filter(([id, { e }]) => !depois.has(id) && !e.isConnected);
    if (sumiram.length <= MUITOS) for (const [, { e, caixa }] of sumiram) despedir(area, e, caixa);
  }

  override render() {
    return this.props.children;
  }
}

/** Andou sem ninguém tocar: o Pix caiu, o entregador chegou. */
function acender(e: HTMLElement) {
  const cor = getComputedStyle(e).getPropertyValue("--marca");
  e.animate([{ boxShadow: `0 0 0 3px ${cor}` }, { boxShadow: `0 0 0 3px ${cor}`, offset: 0.5 }, { boxShadow: "0 0 0 3px transparent" }], 1600);
  e.querySelector(".estado")?.animate([{ scale: 1 }, { scale: 1.12, offset: 0.3 }, { scale: 1 }], { duration: 450, easing: "ease-out" });
}

/** O React já tirou o cartão. Ele volta só como imagem, para terminar de sair. */
function despedir(area: HTMLElement, e: HTMLElement, caixa: DOMRect) {
  const base = area.getBoundingClientRect();
  e.removeAttribute("id");
  e.inert = true;
  e.ariaHidden = "true";
  e.classList.add("fantasma");
  Object.assign(e.style, { left: `${caixa.left - base.left}px`, top: `${caixa.top - base.top}px`, width: `${caixa.width}px`, height: `${caixa.height}px` });
  area.appendChild(e);
  const animacao = e.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.86 }], { duration: 340, easing: "ease-in", fill: "forwards" });
  animacao.onfinish = () => e.remove();
  animacao.oncancel = () => e.remove();
}
