/**
 * A marca de foco só aparece para quem anda pelo teclado. O :focus-visible sozinho não basta: no iPhone ele vale
 * também quando é o app que move o foco, como ao abrir e fechar uma janela com o dedo.
 */
const raiz = document.documentElement;
const pelaTela = () => void delete raiz.dataset.teclado;

window.addEventListener("keydown", (e) => {
  if (e.key === "Tab" || e.key.startsWith("Arrow")) raiz.dataset.teclado = "";
}, true);
window.addEventListener("pointerdown", pelaTela, true);
