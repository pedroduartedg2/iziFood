import { Janela } from "../../componentes/Base";
import { Foto } from "../../componentes/Foto";
import type { SacolaAberta } from "../../lib/aparelho";
import { reais } from "../../lib/formato";

/** A sacola é de uma loja por vez: antes de esvaziar a outra, a pessoa vê o que vai perder. */
export function TrocarSacola({ outra, aoTrocar, aoFechar }: { outra: SacolaAberta; aoTrocar: () => void; aoFechar: () => void }) {
  return (
    <Janela espacada titulo="Esvaziar a sacola?" aoFechar={aoFechar}>
      <p>Ela já tem itens de outra loja, e só dá para pedir em uma por vez.</p>
      <div className="endereco trocar-sacola">
        {outra.logo && <Foto caminho={outra.logo} />}
        <div><b>{outra.nome}</b><span>{outra.quantidade === 1 ? "1 item" : `${outra.quantidade} itens`}, {reais(outra.subtotal)}</span></div>
      </div>
      <div className="acoes">
        <button type="button" className="botao principal" onClick={aoTrocar}>Esvaziar e adicionar</button>
        <button type="button" className="botao texto" onClick={aoFechar}>Manter como está</button>
      </div>
    </Janela>
  );
}
