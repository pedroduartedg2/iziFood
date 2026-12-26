import { Check, List } from "lucide-react";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { Janela } from "../../componentes/Base";

export const idDaSecao = (i: number) => `secao-${i}`;

const suave = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");

/** Qual seção a pessoa está lendo. */
function secaoNaTela(total: number, topo: number) {
  const { scrollY, innerHeight } = window;
  const fim = document.documentElement.scrollHeight - innerHeight;
  // Perto do fim a linha de leitura desce até o pé da tela: as últimas seções são curtas e nunca chegam ao topo.
  const trecho = Math.min(innerHeight, fim);
  const falta = trecho > 0 ? Math.min(1, Math.max(0, fim - scrollY) / trecho) : 1;
  const linha = topo + (innerHeight - topo) * (1 - falta);
  let atual = 0;
  for (let i = 0; i < total; i++) {
    const secao = document.getElementById(idDaSecao(i));
    if (secao && secao.getBoundingClientRect().top <= linha) atual = i;
  }
  return atual;
}

/** As seções do cardápio, presas no topo junto com a busca. Acompanham a rolagem e levam até a seção tocada. O botão abre todas em lista. */
export function Secoes({ secoes }: { secoes: { nome: string; itens: number }[] }) {
  const barra = useRef<HTMLElement>(null);
  const [ativa, setAtiva] = useState(0);
  /** Depois do toque, vale a seção tocada até a pessoa rolar por conta própria. */
  const tocada = useRef(false);
  const total = secoes.length;
  const [lista, setLista] = useState(false);

  useEffect(() => {
    let quadro = 0;
    const conferir = () => {
      quadro = 0;
      if (!tocada.current) setAtiva(secaoNaTela(total, barra.current!.closest<HTMLElement>(".fixo")!.offsetHeight + 24));
    };
    const aoRolar = () => void (quadro ||= requestAnimationFrame(conferir));
    const soltar = () => void (tocada.current = false);
    const daPessoa = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    conferir();
    window.addEventListener("scroll", aoRolar, { passive: true });
    window.addEventListener("resize", aoRolar);
    daPessoa.forEach((e) => window.addEventListener(e, soltar, { passive: true }));
    return () => {
      cancelAnimationFrame(quadro);
      window.removeEventListener("scroll", aoRolar);
      window.removeEventListener("resize", aoRolar);
      daPessoa.forEach((e) => window.removeEventListener(e, soltar));
    };
  }, [total]);

  // Só a barra anda para o lado: scrollIntoView mexeria também na página.
  useEffect(() => {
    const nav = barra.current!;
    const item = nav.children[ativa] as HTMLElement | undefined;
    if (!item) return;
    const meio = item.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft - (nav.clientWidth - item.offsetWidth) / 2;
    nav.scrollTo({ left: meio, behavior: suave() });
  }, [ativa]);

  function ir(e: MouseEvent, i: number) {
    const secao = document.getElementById(idDaSecao(i));
    if (!secao || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    tocada.current = true;
    setAtiva(i);
    secao.scrollIntoView({ behavior: suave(), block: "start" });
    // Pelo teclado, o próximo Tab continua dentro da seção.
    if (e.detail === 0) secao.focus({ preventScroll: true });
  }

  /** Sem animação: a janela ainda está saindo, e em cardápio comprido o iPhone desiste no meio. */
  function irDaLista(i: number) {
    setLista(false);
    requestAnimationFrame(() => {
      tocada.current = true;
      setAtiva(i);
      const secao = document.getElementById(idDaSecao(i));
      secao?.scrollIntoView({ behavior: "instant", block: "start" });
      secao?.focus({ preventScroll: true });
    });
  }

  return (
    <div className="linha-secoes">
      <button className="icone" aria-label="Ver todas as seções" aria-haspopup="dialog" onClick={() => setLista(true)}><List /></button>
      <nav ref={barra} className="secoes" aria-label="Seções do cardápio">
        {secoes.map(({ nome }, i) => (
          <a key={i} href={`#${idDaSecao(i)}`} aria-current={i === ativa || undefined} onClick={(e) => ir(e, i)}>{nome}</a>
        ))}
      </nav>
      {lista && (
        <Janela titulo="Cardápio" aoFechar={() => setLista(false)}>
          <ul className="lista-secoes">
            {secoes.map(({ nome, itens }, i) => (
              <li key={i}>
                <button aria-current={i === ativa || undefined} onClick={() => irDaLista(i)}>
                  <span>{nome}</span>{i === ativa && <Check aria-hidden />}<small>{itens === 1 ? "1 item" : `${itens} itens`}</small>
                </button>
              </li>
            ))}
          </ul>
        </Janela>
      )}
    </div>
  );
}
