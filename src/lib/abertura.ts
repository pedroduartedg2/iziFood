/** Tempo para a marca se montar. A abertura em si está no index.html, para aparecer antes de o app baixar. */
const MONTAGEM = 1250;

export function fecharAbertura() {
  const tela = document.getElementById("abertura");
  if (!tela) return;
  const parada = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const falta = (parada ? 500 : MONTAGEM) - (performance.now() - Number(tela.dataset.desde));
  setTimeout(() => {
    tela.classList.add("saindo");
    setTimeout(() => tela.remove(), parada ? 0 : 480);
  }, Math.max(0, falta));
}
