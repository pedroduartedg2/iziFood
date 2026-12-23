import { useEffect, useRef, useState } from "react";
import { chaveCidade, ondeEstou } from "../lib/cidades";
import { Campo } from "./Base";

const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

type Lista = Record<string, string[]>;

/** Estado e cidade, com todas as cidades do Brasil. Em cadastro novo, já vem com a de quem acessa. */
export function CampoCidade({ inicial }: { inicial?: { cidade?: string; uf?: string } | null }) {
  const [uf, setUf] = useState(inicial?.uf ?? "");
  const [cidade, setCidade] = useState(inicial?.cidade ?? "");
  const [lista, setLista] = useState<Lista | "falhou" | null>(null);
  const [achada, setAchada] = useState(false);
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
      setAchada(true);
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
              setAchada(false);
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
              onChange={(e) => { setCidade(e.target.value); setAchada(false); }}>
              <option value="" disabled>{uf ? "Escolha a cidade" : "Escolha o estado antes"}</option>
              {cidades.map((c) => <option key={c}>{c}</option>)}
            </select>
          )}
        </Campo>
      </div>
      {achada && escolhida && <small>Preenchemos pelo local do seu acesso. Confira se está certo.</small>}
    </div>
  );
}
