import { useCallback, useEffect, useRef, useState } from "react";
import { gravarCidade, jaPediuLocal, lembrarQuePediu, lerCidade } from "./aparelho";
import { chaveCidade, cidadePeloAparelho, ondeEstou, permissaoDeLocalizacao } from "./cidades";
import { chamar } from "./supabase";
import type { LojaResumo } from "./tipos";

// Fica entre uma tela e outra, para a lista não piscar ao voltar de uma loja.
let ultimas: LojaResumo[] | null = null;

/** Pela cópia que a Vercel guarda por alguns segundos. Sem ela, como no computador de quem programa, direto do banco. */
async function buscarLojas() {
  try {
    const resposta = await fetch("/api/lojas");
    if (resposta.ok && resposta.headers.get("content-type")?.includes("json")) return (await resposta.json()) as LojaResumo[];
  } catch {
    // segue para o banco
  }
  return chamar<LojaResumo[]>("listar_lojas");
}

/** Todas as lojas do catálogo e a cidade de quem está pedindo. */
export function useLojas() {
  const [lojas, setLojas] = useState(ultimas);
  const [erroLojas, setErro] = useState("");
  const [salva, setSalva] = useState(lerCidade);
  /** De onde veio a cidade, quando não foi a pessoa que escolheu. */
  const [origem, setOrigem] = useState<"acesso" | "aparelho" | null>(null);
  const escolheu = useRef(false);

  const carregarLojas = useCallback(() => {
    setErro("");
    buscarLojas().then((l) => setLojas(ultimas = l), (e: Error) => setErro(e.message));
  }, []);
  useEffect(carregarLojas, [carregarLojas]);

  // Só entram as cidades que já têm loja ou onde alguma loja entrega.
  const cidades = [...new Map((lojas ?? []).flatMap((l) => [
    [l.cidade_chave, `${l.cidade} - ${l.uf}`] as const,
    ...l.cidades.map((c) => [chaveCidade(c.cidade, c.uf), `${c.cidade} - ${c.uf}`] as const),
  ]))]
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  /** "" mostra todas. */
  const cidade = cidades.length === 1 ? cidades[0]![0] : cidades.some(([chave]) => chave === salva) ? salva! : "";

  // Enquanto a pessoa não escolhe, a cidade vem do local do acesso, que é aproximado, e depois da
  // localização do aparelho, se ela permitir. Com uma cidade só, não vale a pena perguntar.
  const comLoja = cidades.map(([chave]) => chave).join(",");
  useEffect(() => {
    const chaves = comLoja.split(",");
    const guardada = lerCidade();
    if (!comLoja || guardada === "" || (guardada && chaves.includes(guardada))) return;
    let vale = true;
    let precisa = false;
    void ondeEstou(chaves).then((local) => {
      if (!vale || precisa || escolheu.current || !local?.perto) return;
      setSalva(local.perto);
      setOrigem("acesso");
    });
    void permissaoDeLocalizacao().then(async (permissao) => {
      if (!vale || chaves.length < 2 || permissao === "denied" || (permissao === "prompt" && jaPediuLocal())) return;
      lembrarQuePediu();
      const chave = await cidadePeloAparelho(chaves);
      precisa = true;
      if (!vale || escolheu.current) return;
      setSalva(chave);
      setOrigem("aparelho");
    }).catch(() => {}); // não permitiu: fica a aproximada
    return () => { vale = false; };
  }, [comLoja]);

  function escolherCidade(chave: string) {
    escolheu.current = true;
    setSalva(chave);
    gravarCidade(chave);
    setOrigem(null);
  }

  return {
    lojas, erroLojas, carregarLojas, cidades, cidade, origem, escolherCidade,
    /** Sem o estado, para caber no alto da tela. */
    nomeCidade: cidades.find(([chave]) => chave === cidade)?.[1].slice(0, -5) ?? "Cidade",
  };
}
