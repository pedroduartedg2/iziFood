import { useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { Escolha } from "../componentes/Campos";
import { EscolherItens } from "../componentes/EscolherItens";
import { Formulario } from "../componentes/Formulario";
import { secoesDaOferta } from "../lib/oferta";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Loja, Produto } from "../lib/tipos";

const MAXIMO = 6;

export function resumoOferta(loja: Loja) {
  if (loja.oferta_modo === "nenhum") return "Desligado";
  if (loja.oferta_modo === "auto") return "Automático: bebidas, porções e doces";
  return loja.oferta.length === 1 ? "Você escolheu 1 item" : `Você escolheu ${loja.oferta.length} itens`;
}

/** O que o cliente vê entre a sacola e o endereço. */
export function JanelaOferta({ loja, produtos, aoFechar, aoSalvar }: {
  loja: Loja;
  produtos: Produto[];
  aoFechar: () => void;
  aoSalvar: (loja: Loja) => void;
}) {
  const [modo, setModo] = useState(loja.oferta_modo);
  const [titulo, setTitulo] = useState(loja.oferta_titulo);
  const [escolhidos, setEscolhidos] = useState(() => loja.oferta.filter((id) => produtos.some((p) => p.id === id)));
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const secoes = secoesDaOferta(produtos.filter((p) => p.disponivel));

  async function salvar() {
    setErro("");
    setOcupado(true);
    const { data, error } = await supabase.from("lojas")
      .update({ oferta_modo: modo, oferta: escolhidos, oferta_titulo: titulo.trim() || loja.oferta_titulo }).eq("id", loja.id).select().single();
    if (!error) return aoSalvar(data as Loja);
    setErro(mensagemDeErro(error));
    setOcupado(false);
  }

  return (
    <Janela titulo="Oferecer mais ao fechar" aoFechar={aoFechar}>
      <Formulario fixo erro={erro} ocupado={ocupado} aoEnviar={salvar}
        conferir={() => (modo === "escolhidos" && !escolhidos.length ? "Marque pelo menos um item." : undefined)}
        final={<button className="botao principal" disabled={ocupado}>Salvar</button>}>
        <p>Quando o cliente fecha a sacola, o app oferece mais alguns itens. Ele adiciona com um toque ou segue sem nada.</p>
        <Escolha rotulo="O que oferecer?" valor={modo} aoMudar={setModo} opcoes={[["auto", "Automático"], ["escolhidos", "Eu escolho"], ["nenhum", "Nada"]]} />
        {modo === "auto" && (
          <p className="faixa"><span>
            {secoes.length ? (
              <>Até 3 itens do que a pessoa ainda não pegou, começando pelos que mais saem. No seu cardápio, vêm de: <b>{secoes.join(", ")}</b>.</>
            ) : <b>Seu cardápio ainda não tem seção de bebidas, porções ou sobremesas, então nada aparece. Crie uma ou escolha os itens à mão.</b>}
          </span></p>
        )}
        {modo !== "nenhum" && (
          <Campo rotulo="Título da janela" dica="Exemplo: Vai uma bebida gelada?">
            {(id) => <input id={id} value={titulo} required minLength={2} maxLength={40} onChange={(e) => setTitulo(e.target.value)} />}
          </Campo>
        )}
        {modo === "escolhidos" && (
          <>
            <EscolherItens produtos={produtos} escolhidos={escolhidos} aoMudar={setEscolhidos} maximo={MAXIMO} />
            <small>O que já estiver na sacola do cliente não aparece.</small>
          </>
        )}
      </Formulario>
    </Janela>
  );
}
