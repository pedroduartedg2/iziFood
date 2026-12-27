/** Os gestos de uma janela: tocar fora e puxar para baixo. E o aviso de que há algo preenchido, para nenhum dos dois jogar fora sem querer. */

const TEXTO = "input:not([type=radio], [type=checkbox], [type=button]), textarea";
const daqui = (janela: HTMLElement, alvo: EventTarget | null) => alvo instanceof Element && alvo.closest("dialog") === janela;

/** Tudo o que a pessoa pode ter mudado num formulário. O modo de escolher uma opção só (rádio) não conta: é um toque para refazer. */
const retrato = (form: HTMLFormElement) => JSON.stringify([
  ...[...form.querySelectorAll<HTMLInputElement>("input:not([type=radio], [type=search]), select, textarea")]
    .map((c) => (c.type === "checkbox" ? c.checked : c.value)),
  ...[...form.querySelectorAll("img")].map((i) => i.src),
]);

/** Devolve a pergunta "tem algo preenchido e não salvo?". */
export function vigiarFormularios(janela: HTMLDialogElement) {
  const antes = new Map<HTMLFormElement, string>();
  // Antes de qualquer mudança vem um toque ou uma tecla.
  const olhar = (e: Event) => {
    const form = daqui(janela, e.target) && (e.target as Element).closest("form");
    if (form && !antes.has(form)) antes.set(form, retrato(form));
  };
  // Salvou e a janela continua aberta. Num formulário em partes, enviar pode ser só passar para a próxima.
  const enviar = (e: Event) => {
    if (daqui(janela, e.target) && !(e.target as HTMLElement).hasAttribute("data-partes")) antes.set(e.target as HTMLFormElement, retrato(e.target as HTMLFormElement));
  };
  for (const tipo of ["pointerdown", "focusin", "keydown"]) janela.addEventListener(tipo, olhar, true);
  janela.addEventListener("submit", enviar, true);
  return () => [...antes].some(([form, como]) => form.isConnected
    // Tentou salvar e deu erro: ainda não está salvo.
    && (retrato(form) !== como || janela.querySelector("[aria-invalid=true], .erro") !== null));
}

let abertas = 0;
/** A página de trás fica parada enquanto houver janela aberta. Devolve como soltar. */
export function travarFundo() {
  const { style, clientWidth } = document.documentElement;
  if (!abertas++) {
    // No computador, a barra de rolagem deixa o lugar dela guardado, para nada pular de lado.
    if (innerWidth > clientWidth) style.scrollbarGutter = "stable";
    style.overflow = "hidden";
  }
  return () => {
    if (!--abertas) style.overflow = style.scrollbarGutter = "";
  };
}

/** Há, dentro da janela, algo que ainda role para onde o dedo vai? Sem isso o gesto passaria para a página de trás. */
function temOQueRolar(alvo: Element, janela: Element, x: number, y: number) {
  if (alvo.matches("input[type=range]")) return true;
  const deLado = Math.abs(x) > Math.abs(y);
  for (let e: Element | null = alvo; e; e = e.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(e);
    const [total, visto, onde, anda, modo] = deLado
      ? [e.scrollWidth, e.clientWidth, e.scrollLeft, x, overflowX] : [e.scrollHeight, e.clientHeight, e.scrollTop, y, overflowY];
    if (/auto|scroll/.test(modo) && (anda > 0 ? onde > 0 : onde + visto < total - 1)) return true;
    if (e === janela) return false;
  }
  return false;
}

export function gestosDaJanela(janela: HTMLDialogElement, sair: () => void) {
  const aberta = performance.now();
  const parar = new AbortController();
  const { signal } = parar;

  /* ---------- tocar fora ---------- */
  let fora = false;
  const longe = (e: MouseEvent) => {
    const r = janela.getBoundingClientRect();
    return e.target === janela && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  janela.addEventListener("pointerdown", (e) => {
    // O toque precisa começar fora: quem seleciona um texto e solta o mouse lá fora não quer fechar. E o segundo de um toque duplo não vale.
    fora = longe(e) && performance.now() - aberta > 350;
    const campo = document.activeElement;
    // Com o teclado do celular aberto, o primeiro toque só guarda o teclado.
    if (fora && e.pointerType === "touch" && campo instanceof HTMLElement && janela.contains(campo) && campo.matches(TEXTO)) {
      campo.blur();
      fora = false;
    }
  }, { signal });
  janela.addEventListener("click", (e) => {
    if (fora && longe(e)) sair();
    fora = false;
  }, { signal });

  /* ---------- puxar para baixo ---------- */
  let inicio: { x: number; y: number } | null = null;
  let puxa = false;
  let rolando = false;
  let puxada = 0;
  /** Por onde o dedo passou há pouco, para saber a velocidade ao soltar. */
  let rastro: { y: number; quando: number }[] = [];
  const mover = (y: number) => {
    puxada = y;
    janela.style.translate = y ? `0 ${y}px` : "";
    janela.style.setProperty("--puxada", String(Math.min(1, y / janela.offsetHeight)));
  };
  const voltar = () => {
    janela.style.transition = "translate .25s cubic-bezier(.2, .8, .2, 1)";
    mover(0);
    setTimeout(() => (janela.style.transition = ""), 260);
  };
  /** Só quando não há nada para rolar de volta: senão o dedo está rolando o conteúdo. */
  const noComeco = (alvo: Element) => {
    if (alvo.closest("header")?.parentElement === janela) return true;
    for (let e: Element | null = alvo; e; e = e.parentElement) {
      if (e.scrollTop > 0) return false;
      if (e === janela) return true;
    }
    return false;
  };
  janela.addEventListener("touchstart", (e) => {
    const [dedo] = e.touches;
    const alvo = e.target as Element;
    inicio = null;
    if (e.touches.length > 1 || !dedo || !daqui(janela, alvo) || alvo.closest("[data-gesto]")) return; // o mapa cuida dos próprios gestos
    inicio = { x: dedo.clientX, y: dedo.clientY };
    rolando = false;
    // Só onde a janela sobe da borda de baixo. No computador ela fica no meio, e ali basta clicar fora.
    const folha = innerHeight - janela.getBoundingClientRect().bottom < 2;
    puxa = folha && !(alvo === document.activeElement && alvo.matches(TEXTO)) && !alvo.matches("input[type=range]")
      && !janela.getAnimations().length && noComeco(alvo);
    rastro = [{ y: 0, quando: e.timeStamp }];
  }, { passive: true, signal });
  janela.addEventListener("touchmove", (e) => {
    const [dedo] = e.touches;
    if (!inicio || !dedo || rolando) return;
    const [x, y] = [dedo.clientX - inicio.x, dedo.clientY - inicio.y];
    if (!puxada) {
      // Um tremor do dedo ainda é um toque.
      if (Math.hypot(x, y) < 5) return;
      if (!e.cancelable) return void (rolando = true);
      // O primeiro movimento decide: para cima ou para o lado não é puxar.
      puxa &&= y > 0 && Math.abs(x) <= y;
      if (!puxa) {
        rolando = temOQueRolar(e.target as Element, janela, x, y);
        if (!rolando) e.preventDefault();
        return;
      }
    }
    e.preventDefault();
    rastro = [...rastro.filter((r) => e.timeStamp - r.quando < 150), { y, quando: e.timeStamp }];
    mover(Math.max(.1, y));
  }, { passive: false, signal });
  const soltar = (e: TouchEvent) => {
    if (!inicio) return;
    inicio = null;
    if (!puxada) return;
    // Foi longe, ou foi um peteleco para baixo.
    const de = rastro[0]!;
    const rapido = (puxada - de.y) / Math.max(1, e.timeStamp - de.quando) > .35;
    if (e.type === "touchcancel" || !(puxada > Math.min(140, janela.offsetHeight * .35) || (rapido && puxada > 24))) return voltar();
    sair();
    // Quem abriu pode ter perguntado antes, ou só voltado um passo: a janela continua e volta para o lugar.
    setTimeout(() => janela.open && !janela.classList.contains("saindo") && voltar(), 60);
  };
  janela.addEventListener("touchend", soltar, { signal });
  janela.addEventListener("touchcancel", soltar, { signal });

  return () => parar.abort();
}
