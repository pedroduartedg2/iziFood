import { Check, Images, Search } from "lucide-react";
import { useState } from "react";
import { ehPronta, type FotoPronta, GALERIA, miniDaPronta, sugerirFotos } from "../lib/galeria";
import { acha } from "../lib/texto";
import { Janela, Vazio } from "./Base";

/** Todas as fotos prontas, com as que combinam com o item na frente. */
export function Galeria({ nome, secao, atual, aoFechar, aoEscolher, aoTirar }: {
  nome: string;
  secao: string;
  atual: string | null;
  aoFechar: () => void;
  aoEscolher: (caminho: string) => void;
  /** Quando dá para deixar o item sem foto. */
  aoTirar?: () => void;
}) {
  const [busca, setBusca] = useState("");
  const [combinam] = useState(() => sugerirFotos(nome, secao));
  const grupos: [string, FotoPronta[]][] = busca.trim()
    ? [["", GALERIA.filter((f) => acha(busca, f.busca))]]
    : [[`Combinam com "${nome.trim()}"`, combinam], ...[...new Set(GALERIA.map((f) => f.secao))].map((s): [string, FotoPronta[]] => [s, GALERIA.filter((f) => f.secao === s)])];
  const cheios = grupos.filter(([, fotos]) => fotos.length);
  return (
    <Janela titulo="Galeria de fotos" aoFechar={aoFechar}>
      <div className="galeria">
        <div className="procurar" role="search">
          <Search aria-hidden />
          <input type="search" autoComplete="off" enterKeyHint="search" aria-label="Buscar foto" placeholder="Buscar foto" value={busca}
            onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        </div>
        <small>As fotos são ilustrativas, e o cliente vê esse aviso. Quando puder, troque pela foto do seu produto.</small>
        {aoTirar && atual && <button type="button" className="botao secundario" onClick={aoTirar}>Deixar sem foto</button>}
        {!cheios.length && <Vazio titulo={`Nada com "${busca.trim()}"`}>Tente um nome mais simples, como lanche, suco ou bolo.</Vazio>}
        {cheios.map(([titulo, fotos]) => (
          <section key={titulo}>
            {titulo && <h3>{titulo}</h3>}
            <ul>
              {fotos.map((f) => (
                <li key={f.caminho}>
                  <button type="button" aria-pressed={f.caminho === atual} onClick={() => aoEscolher(f.caminho)}>
                    <span className="foto"><img src={f.mini} alt="" loading="lazy" /></span>
                    <span>{f.nome}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Janela>
  );
}

/** Embaixo da foto do item: três que combinam com o nome e o caminho para as outras. Tocar de novo tira. */
export function FotosQueCombinam({ nome, secao, atual, aoEscolher, aoAbrir }: {
  nome: string;
  secao: string;
  atual: string | null;
  aoEscolher: (caminho: string | null) => void;
  aoAbrir: () => void;
}) {
  const achadas = sugerirFotos(nome, secao).map((f) => f.caminho);
  // A escolhida continua à vista, mesmo que o nome mude.
  const lista = (ehPronta(atual) && !achadas.slice(0, 3).includes(atual!) ? [atual!, ...achadas] : achadas).slice(0, 3);
  return (
    <div className="combinam">
      <div>
        {lista.map((c) => (
          <button key={c} type="button" aria-pressed={c === atual} aria-label={GALERIA.find((f) => f.caminho === c)?.nome ?? "Foto pronta"} onClick={() => aoEscolher(c === atual ? null : c)}>
            <img src={miniDaPronta(c)} alt="" />
            {c === atual && <Check aria-hidden />}
          </button>
        ))}
        <button type="button" className="todas" onClick={aoAbrir}><Images aria-hidden /> {lista.length ? "Ver mais" : "Usar uma foto pronta da galeria"}</button>
      </div>
      {ehPronta(atual) && <small>Foto ilustrativa. O cliente vê esse aviso.</small>}
    </div>
  );
}
