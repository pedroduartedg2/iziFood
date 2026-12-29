import { useEffect, useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { Escolha } from "../componentes/Campos";
import { EscolherItens } from "../componentes/EscolherItens";
import { Formulario } from "../componentes/Formulario";
import { chamar, mensagemDeErro, supabase } from "../lib/supabase";
import type { Loja, Produto } from "../lib/tipos";

const MAXIMO = 12;

export function resumoDestaques(loja: Loja) {
  if (loja.destaques_modo === "auto") return "Automático: os itens que mais saem";
  if (loja.destaques_modo === "nenhum") return "Desligado";
  return `Você escolheu: "${loja.destaques_nome}"`;
}

/** A seção que fica no topo do cardápio: automática, com os itens que a loja escolher, ou nenhuma. */
export function JanelaDestaques({ loja, produtos, aoFechar, aoSalvar }: {
  loja: Loja;
  produtos: Produto[];
  aoFechar: () => void;
  aoSalvar: (loja: Loja) => void;
}) {
  const [modo, setModo] = useState(loja.destaques_modo);
  const [nome, setNome] = useState(loja.destaques_nome);
  const [escolhidos, setEscolhidos] = useState(() => loja.destaques.filter((id) => produtos.some((p) => p.id === id)));
  /** O que o automático mostra hoje. */
  const [vendidos, setVendidos] = useState<string[] | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    chamar<string[]>("mais_pedidos_da_loja", { p_empresa_id: loja.id }).then(setVendidos, () => {});
  }, [loja.id]);

  const nomes = (ids: string[]) => ids.flatMap((id) => produtos.find((p) => p.id === id)?.nome ?? []);
  const secoes = [...new Set(produtos.map((p) => p.categoria))];

  async function salvar() {
    setErro("");
    setOcupado(true);
    const { data, error } = await supabase.from("lojas")
      .update({ destaques_modo: modo, destaques: escolhidos, destaques_nome: nome.trim() || "Destaques" }).eq("id", loja.id).select().single();
    if (!error) return aoSalvar(data as Loja);
    setErro(mensagemDeErro(error));
    setOcupado(false);
  }

  function conferir() {
    if (modo !== "escolhidos") return;
    if (!escolhidos.length) return "Marque pelo menos um item.";
    if (secoes.some((s) => s.toLowerCase() === nome.trim().toLowerCase())) return "Seu cardápio já tem uma seção com esse nome. Use outro.";
  }

  return (
    <Janela titulo="Topo do cardápio" aoFechar={aoFechar}>
      <Formulario fixo erro={erro} ocupado={ocupado} aoEnviar={salvar} conferir={conferir} final={<button className="botao principal" disabled={ocupado}>Salvar</button>}>
        <p>Uma seção antes de todas as outras. Ajuda o cliente a decidir mais rápido.</p>
        <Escolha rotulo="O que aparece?" valor={modo} aoMudar={setModo} opcoes={[["auto", "Mais pedidos"], ["escolhidos", "Eu escolho"], ["nenhum", "Nada"]]} />
        {modo === "auto" && (
          <p className="faixa"><span>
            O app conta os pedidos entregues nos últimos 60 dias e mostra até 6 itens. Atualiza sozinho.{" "}
            {vendidos && (vendidos.length
              ? <>Hoje aparecem: <b>{nomes(vendidos).join(", ")}</b>.</>
              : <b>Ainda não aparece: precisa de 3 itens com pelo menos 3 pedidos cada. Até lá, você pode escolher à mão.</b>)}
          </span></p>
        )}
        {modo === "escolhidos" && (
          <>
            <Campo rotulo="Nome da seção" dica={/mais pedid|mais vendid/i.test(nome) ? "Use este nome só se forem mesmo os que mais saem." : "Exemplo: Queridinhos da casa"}>
              {(id) => <input id={id} value={nome} required minLength={2} maxLength={30} onChange={(e) => setNome(e.target.value)} />}
            </Campo>
            <EscolherItens produtos={produtos} escolhidos={escolhidos} aoMudar={setEscolhidos} maximo={MAXIMO}>
              {!escolhidos.length && vendidos && vendidos.length > 0 && (
                <button type="button" className="botao secundario pequeno" onClick={() => setEscolhidos(vendidos)}>Começar pelos mais pedidos</button>
              )}
            </EscolherItens>
          </>
        )}
      </Formulario>
    </Janela>
  );
}
