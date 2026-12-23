import { useEffect, useRef, useState } from "react";
import { chaveCidade, ondeEstou } from "../lib/cidades";
import { Campo } from "./Base";
import { BotaoLocalizacao } from "./BotaoLocalizacao";

const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

type Lista = Record<string, string[]>;

/** Estado e cidade, com todas as cidades do Brasil. Em cadastro novo, já vem com a de quem acessa. */
export function CampoCidade({ inicial }: { inicial?: { cidade?: string; uf?: string } | null }) {
  const [uf, setUf] = useState(inicial?.uf ?? "");
  const [cidade, setCidade] = useState(inicial?.cidade ?? "");
  const [lista, setLista] = useState<Lista | "falhou" | null>(null);
  /** De onde veio a cidade, quando não foi a pessoa que escolheu. */
  const [origem, setOrigem] = useState<"acesso" | "aparelho" | null>(null);
  const mexeu = useRef(false);

  useEffect(() => {
    import("../lib/cidades.json").then((m) => setLista(m.default as Lista), () => setLista("falhou"));
  }, []);
  const semInicio = !inicial?.uf;
  useEffect(() => {
    if (!semInicio) return;
    let vale = true;
    void ondeEstou().then((local) => {
      if (!vale || !local || !UFS.includes(local.uf)) return;
      if (mexeu.current) return; // quem já começou a escolher não perde a escolha
      setUf(local.uf);
      setCidade(local.cidade);
      setOrigem("acesso");
    });
    return () => { vale = false; };
  }, [semInicio]);

  const cidades = (lista && lista !== "falhou" && lista[uf]) || [];
  // O cadastro antigo pode estar sem acento ou em maiúsculas.
  const escolhida = cidades.find((c) => chaveCidade(c, uf) === chaveCidade(cidade, uf)) ?? "";

  return (
    <div className="campo">
      <div className="lado-a-lado cidade">
        <Campo rotulo="Estado">
          {(id) => (
            <select id={id} name="uf" value={uf} required onChange={(e) => {
              mexeu.current = true;
              setUf(e.target.value);
              setCidade("");
              setOrigem(null);
            }}>
              <option value="" disabled>UF</option>
              {UFS.map((u) => <option key={u}>{u}</option>)}
            </select>
          )}
        </Campo>
        <Campo rotulo="Cidade">
          {(id) => lista === "falhou" ? (
            <input id={id} name="cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} minLength={2} maxLength={80} required />
          ) : (
            <select id={id} name="cidade" value={escolhida} required disabled={!uf || !lista}
              onChange={(e) => {
                mexeu.current = true;
                setCidade(e.target.value);
                setOrigem(null);
              }}>
              <option value="" disabled>{uf ? "Escolha a cidade" : "Escolha o estado antes"}</option>
              {cidades.map((c) => <option key={c}>{c}</option>)}
            </select>
          )}
        </Campo>
      </div>
      {origem && escolhida && <small>Preenchemos pela sua localização. Confira se está certo.</small>}
      {semInicio && lista !== "falhou" && (origem === "acesso" || !escolhida) && (
        <BotaoLocalizacao semNada="Não achamos sua cidade. Escolha na lista."
          aoAchar={(chave) => {
            mexeu.current = true;
            setUf(chave.slice(-2).toUpperCase());
            setCidade(chave.slice(0, -3));
            setOrigem("aparelho");
          }} />
      )}
    </div>
  );
}
