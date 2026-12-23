import { LocateFixed } from "lucide-react";
import { useState } from "react";
import { cidadePeloAparelho, temLocalizacao } from "../lib/cidades";
import { BotaoAcao } from "./Base";

/** Acha a cidade pela localização do aparelho, com a permissão da pessoa. */
export function BotaoLocalizacao(props: { cidades?: string[]; aoAchar: (chave: string) => void; semNada: string }) {
  const [erro, setErro] = useState("");
  if (!temLocalizacao()) return null;
  return (
    <div className="localizacao">
      <BotaoAcao classe="texto" acao={async () => {
        setErro("");
        try {
          const chave = await cidadePeloAparelho(props.cidades);
          if (chave) props.aoAchar(chave);
          else setErro(props.semNada);
        } catch (e) {
          setErro((e as Error).message);
        }
      }}>
        <LocateFixed /> Usar minha localização
      </BotaoAcao>
      {erro && <small role="status">{erro}</small>}
    </div>
  );
}
