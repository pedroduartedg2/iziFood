import { Images } from "lucide-react";
import { useState } from "react";
import { Janela } from "../componentes/Base";
import { Galeria } from "../componentes/Galeria";
import { miniDaPronta, sugerirFotos } from "../lib/galeria";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Produto } from "../lib/tipos";

const JUNTAS = 6;

/** Todos os itens sem foto de uma vez, já com a sugestão da galeria. A pessoa só confere. */
export function SemFoto({ produtos, aoFechar, aoSalvar }: { produtos: Produto[]; aoFechar: () => void; aoSalvar: (quantas: number) => void }) {
  const [itens] = useState(() => produtos.filter((p) => !p.foto));
  const [fotos, setFotos] = useState<Record<string, string>>(() =>
    Object.fromEntries(itens.flatMap((p) => sugerirFotos(p.nome, p.categoria, true).slice(0, 1).map((f) => [p.id, f.caminho]))));
  const [fora, setFora] = useState<string[]>([]);
  const [trocando, setTrocando] = useState<Produto | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const entram = itens.filter((p) => fotos[p.id] && !fora.includes(p.id));

  async function salvar() {
    setErro("");
    setOcupado(true);
    for (let i = 0; i < entram.length; i += JUNTAS) {
      const respostas = await Promise.all(entram.slice(i, i + JUNTAS).map((p) => supabase.from("produtos").update({ foto: fotos[p.id] }).eq("id", p.id)));
      const falha = respostas.find((r) => r.error)?.error;
      if (falha) {
        setErro(mensagemDeErro(falha));
        return setOcupado(false);
      }
    }
    aoSalvar(entram.length);
  }

  return (
    <Janela titulo="Fotos prontas" aoFechar={aoFechar}>
      <div className="sem-foto">
        <p>{entram.length ? "Escolhi pelo nome de cada item. Confira e troque o que não combinar." : "Escolha uma foto da galeria para cada item."} O cliente vê o aviso de imagem ilustrativa.</p>
        <ul>
          {itens.map((p) => {
            const foto = fotos[p.id];
            const entra = Boolean(foto) && !fora.includes(p.id);
            return (
              <li key={p.id} className={entra ? undefined : "fora"}>
                <button type="button" aria-label={`${foto ? "Trocar" : "Escolher"} a foto de ${p.nome}`} disabled={ocupado} onClick={() => setTrocando(p)}>
                  <span className="foto">{foto ? <img src={miniDaPronta(foto)} alt="" /> : <Images aria-hidden />}</span>
                  <span><b>{p.nome}</b><small>{foto ? "Trocar foto" : "Escolher foto"}</small></span>
                </button>
                {foto && (
                  <input type="checkbox" aria-label={`Usar esta foto em ${p.nome}`} checked={entra} disabled={ocupado}
                    onChange={(e) => setFora(e.target.checked ? fora.filter((x) => x !== p.id) : [...fora, p.id])} />
                )}
              </li>
            );
          })}
        </ul>
        <div className="adicionar">
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao principal" disabled={!entram.length || ocupado} onClick={salvar}>
            {ocupado ? "Salvando..." : !entram.length ? "Escolha pelo menos uma foto" : entram.length === 1 ? "Colocar 1 foto" : `Colocar ${entram.length} fotos`}
          </button>
        </div>
      </div>
      {trocando && (
        <Galeria nome={trocando.nome} secao={trocando.categoria} atual={fotos[trocando.id] ?? null} aoFechar={() => setTrocando(null)} aoEscolher={(caminho) => {
          setFotos({ ...fotos, [trocando.id]: caminho });
          setFora(fora.filter((x) => x !== trocando.id));
          setTrocando(null);
        }} />
      )}
    </Janela>
  );
}
