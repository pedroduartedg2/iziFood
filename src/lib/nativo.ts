/**
 * Jeito de app nativo: a tela não aumenta com os dedos, e segurar o dedo não abre o menu do navegador.
 * O que ainda se copia está em COPIAVEL e na mesma lista do estilo.css.
 */
const COPIAVEL = "input, textarea, code, .copiavel, .ficha, .documento, .erro";

// O Safari ignora o user-scalable da página. É este aviso que só ele manda que segura o zoom.
document.addEventListener("gesturestart", (e) => e.preventDefault());

window.addEventListener("contextmenu", (e) => {
  const comMouse = (e as PointerEvent).pointerType === "mouse";
  if (!comMouse && !(e.target as Element).closest?.(COPIAVEL)) e.preventDefault();
});
