import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { chaveDe, type Local, nomeDe } from "../lib/cidadeDemo";
import { Campo } from "./Base";
import { ESTADOS } from "./CampoCidade";
import { Pesquisavel } from "./Pesquisavel";

/** Várias cidades do Brasil: escolher uma já coloca na lista. */
export function EscolherCidades({ cidades, aoMudar }: { cidades: Local[]; aoMudar: (cidades: Local[]) => void }) {
  const [uf, setUf] = useState(cidades.at(-1)?.uf ?? "");
  const [lista, setLista] = useState<Record<string, string[]> | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    import("../lib/cidades.json").then((m) => setLista(m.default), () => setFalhou(true));
  }, []);
  const tem = new Set(cidades.map(chaveDe));
  const opcoes = (lista?.[uf] ?? []).filter((cidade) => !tem.has(chaveDe({ cidade, uf }))).map((c) => ({ valor: c, nome: c }));
  return (
    <fieldset className="campo">
      <legend>Cidades que atende</legend>
      {cidades.length > 0 && (
        <ul className="cidades-escolhidas">
          {cidades.map((l) => (
            <li key={chaveDe(l)}>
              {nomeDe(l)}
              <button type="button" aria-label={`Tirar ${nomeDe(l)}`} onClick={() => aoMudar(cidades.filter((x) => x !== l))}><X aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="lado-a-lado cidade">
        <Campo rotulo="Estado">{(id) => <Pesquisavel id={id} valor={uf} opcoes={ESTADOS} vazio="UF" aoEscolher={setUf} />}</Campo>
        <Campo rotulo={cidades.length ? "Mais uma cidade" : "Cidade"}>
          {(id) => (
            <Pesquisavel key={cidades.length} id={id} valor="" opcoes={opcoes} disabled={!uf || !lista || cidades.length >= 50}
              vazio={uf ? "Digite para achar" : "Escolha o estado"} aoEscolher={(cidade) => aoMudar([...cidades, { cidade, uf }])} />
          )}
        </Campo>
      </div>
      {falhou && <p className="erro" role="alert">A lista de cidades não carregou. Confira sua internet e abra de novo.</p>}
    </fieldset>
  );
}
