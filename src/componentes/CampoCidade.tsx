import { useEffect, useRef, useState } from "react";
import { chaveCidade, ondeEstou } from "../lib/cidades";
import { Campo } from "./Base";
import { BotaoLocalizacao } from "./BotaoLocalizacao";
import { Pesquisavel } from "./Pesquisavel";

export const ESTADOS = Object.entries({
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais",
  PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
}).map(([valor, detalhe]) => ({ valor, nome: valor, detalhe }));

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
      if (!vale || !local || !ESTADOS.some((e) => e.valor === local.uf)) return;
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
            <Pesquisavel id={id} name="uf" valor={uf} opcoes={ESTADOS} vazio="UF" required aoEscolher={(novo) => {
              mexeu.current = true;
              setUf(novo);
              setCidade("");
              setOrigem(null);
            }} />
          )}
        </Campo>
        <Campo rotulo="Cidade">
          {(id) => lista === "falhou" ? (
            <input id={id} name="cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} minLength={2} maxLength={80} required />
          ) : (
            <Pesquisavel id={id} name="cidade" valor={escolhida} opcoes={cidades.map((c) => ({ valor: c, nome: c }))}
              vazio={uf ? "Digite para achar" : "Escolha o estado"} required disabled={!uf || !lista}
              aoEscolher={(nova) => {
                mexeu.current = true;
                setCidade(nova);
                setOrigem(null);
              }} />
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
