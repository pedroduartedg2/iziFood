import { Download, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Campo, Janela } from "../componentes/Base";
import { baixarCartaz } from "../lib/cartaz";
import type { Loja } from "../lib/tipos";
import { linkDaLoja } from "../lib/useCatalogo";
import { QrCode } from "./cliente/PagarPix";

/** Quem abre por este link está na loja. Com o número, a mesa já vem escolhida. */
const linkNoLocal = (loja: Loja, mesa: number | null) => `${linkDaLoja(loja)}?local${mesa ? `=${mesa}` : ""}`;

/** Os QR Codes de quem come na loja: todos de uma vez no papel, ou um por um. */
export function JanelaQrLocal({ loja, nome, aoFechar }: { loja: Loja; nome: string; aoFechar: () => void }) {
  const [mesa, setMesa] = useState(1);
  const [imprimindo, setImprimindo] = useState(false);
  const { mesas } = loja;
  const esta = mesas ? mesa : null;
  const baixar = () => baixarCartaz(linkNoLocal(loja, esta), nome, loja.cor, esta ? `mesa-${esta}` : "no-local",
    esta ? `Mesa ${esta}: aponte a câmera e peça` : "Aponte a câmera e peça daqui mesmo");
  return (
    <Janela espacada titulo="QR Code para comer no local" aoFechar={aoFechar}>
      <p>{mesas ? "Cole um em cada mesa. A pessoa aponta a câmera, e o pedido chega com o número da mesa." : "Deixe nas mesas e no balcão. O pedido chega com o nome de quem pediu, para você chamar."}</p>
      {mesas && mesas > 1 && (
        <Campo rotulo="Ver a mesa">
          {(id) => (
            <select id={id} value={mesa} onChange={(e) => setMesa(Number(e.target.value))}>
              {Array.from({ length: mesas }, (_, i) => <option key={i} value={i + 1}>Mesa {i + 1}</option>)}
            </select>
          )}
        </Campo>
      )}
      <QrCode texto={linkNoLocal(loja, esta)} />
      <div className="acoes">
        <button className="botao principal" onClick={() => setImprimindo(true)}><Printer /> {mesas && mesas > 1 ? `Imprimir as ${mesas} mesas` : "Imprimir"}</button>
        <button className="botao secundario" onClick={baixar}><Download /> {mesas && mesas > 1 ? `Baixar só a mesa ${mesa}` : "Baixar a imagem"}</button>
      </div>
      <small>Saem 6 por folha A4, para recortar. Na janela de impressão também dá para salvar em PDF e mandar para a gráfica.</small>
      {imprimindo && <Folhas loja={loja} nome={nome} aoTerminar={() => setImprimindo(false)} />}
    </Janela>
  );
}

/** Só aparece no papel. Sem número de mesa, a folha sai cheia do mesmo código. */
function Folhas({ loja, nome, aoTerminar }: { loja: Loja; nome: string; aoTerminar: () => void }) {
  useEffect(() => {
    let relogio: number;
    // Alguns celulares avisam que terminou antes de copiar a página.
    const fim = () => (relogio = window.setTimeout(aoTerminar, 1000));
    window.addEventListener("afterprint", fim);
    window.print();
    return () => {
      clearTimeout(relogio);
      window.removeEventListener("afterprint", fim);
    };
  }, []);
  return createPortal(
    <section className="folhas">
      {Array.from({ length: loja.mesas ?? 6 }, (_, i) => {
        const mesa = loja.mesas && i + 1;
        return (
          <article key={i}>
            <b>{nome}</b>
            <h1>{mesa ? `Mesa ${mesa}` : "Peça daqui mesmo"}</h1>
            <QrCode texto={linkNoLocal(loja, mesa)} />
            <p>Aponte a câmera do celular, escolha e peça. {mesa ? "A gente leva até você." : "A gente chama pelo seu nome."}</p>
          </article>
        );
      })}
    </section>,
    document.body,
  );
}
