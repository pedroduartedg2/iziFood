import { useState } from "react";
import { Janela } from "../componentes/Base";
import { Escolha } from "../componentes/Campos";
import { Formulario } from "../componentes/Formulario";
import { reais } from "../lib/formato";
import { comPartes, precoDoItem } from "../lib/preco";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Loja, Produto } from "../lib/tipos";

const ePizza = (texto: string) => /pizza/i.test(texto);
export const vendePizza = (loja: Loja, produtos: Produto[]) =>
  produtos.filter((p) => !p.combo.length && (ePizza(p.categoria) || ePizza(loja.categoria))).length > 1;
export const resumoMeio = (loja: Loja) =>
  loja.meio_secoes.length ? `Ligado em ${loja.meio_secoes.join(", ")}` : "Deixe o cliente juntar dois sabores";

/** Em quais seções dá para juntar dois sabores, e como fica o preço. */
export function JanelaMeio(props: { loja: Loja; produtos: Produto[]; aoFechar: () => void; aoSalvar: (loja: Loja) => void }) {
  const { loja, produtos } = props;
  const secoes = [...new Set(produtos.filter((p) => !p.combo.length).map((p) => p.categoria))];
  const [marcadas, setMarcadas] = useState(() => {
    const antes = loja.meio_secoes.filter((s) => secoes.includes(s));
    return antes.length ? antes : secoes.filter(ePizza);
  });
  const [preco, setPreco] = useState(loja.meio_preco);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  // O que o cliente vai ver com o que está marcado agora.
  const cardapio = comPartes(produtos, { meio_secoes: marcadas, meio_preco: preco }).filter((p) => p.disponivel);
  const sabores = cardapio.filter((p) => p.metades);
  const combos = cardapio.filter((p) => p.partes?.some((parte) => parte.meio));
  const sozinhos = sabores.filter((p) => !p.metades!.sabores.length);
  const exemplo = sabores.flatMap((p) => p.metades!.sabores.flatMap((outro) =>
    (p.tamanhos.length ? p.tamanhos.map((t) => t.nome) : [null]).flatMap((tamanho) => {
      const [um, dois, junto] = [precoDoItem(p, { tamanho, adicionais: [] }), precoDoItem({ ...outro, adicionais: [] }, { tamanho, adicionais: [] }),
        precoDoItem(p, { tamanho, adicionais: [], metade: outro.id })];
      return um === null || dois === null || junto === null ? [] : [{ nomes: [p.nome, outro.nome], tamanho, um, dois, junto }];
    }))).sort((a, b) => Math.abs(b.um - b.dois) - Math.abs(a.um - a.dois))[0];

  async function salvar(meio_secoes: string[]) {
    setErro("");
    setOcupado(true);
    const { data, error } = await supabase.from("lojas").update({ meio_secoes, meio_preco: preco }).eq("id", loja.id).select().single();
    if (!error) return props.aoSalvar(data as Loja);
    setErro(mensagemDeErro(error));
    setOcupado(false);
  }

  return (
    <Janela titulo="Pizza meio a meio" aoFechar={props.aoFechar}>
      <Formulario fixo erro={erro} ocupado={ocupado} aoEnviar={() => salvar(marcadas)}
        final={<button className="botao principal" disabled={ocupado || (!marcadas.length && !loja.meio_secoes.length)}>
          {loja.meio_secoes.length ? "Salvar" : "Ligar meio a meio"}</button>}>
        <p>O cliente abre um sabor e escolhe a outra metade. Os dois precisam ter um tamanho com o mesmo nome.</p>
        <fieldset className="campo">
          <legend>Em quais seções?</legend>
          {secoes.map((s) => (
            <label key={s} className="marcar">
              <input type="checkbox" checked={marcadas.includes(s)}
                onChange={(e) => setMarcadas(e.target.checked ? [...marcadas, s] : marcadas.filter((x) => x !== s))} /> {s}
            </label>
          ))}
          {marcadas.length > 1 && <small>Dá para misturar sabores das seções marcadas.</small>}
        </fieldset>
        <Escolha rotulo="Como fica o preço?" valor={preco} aoMudar={setPreco} opcoes={[["media", "Metade de cada sabor"], ["maior", "O do mais caro"]]} />
        {preco === "maior" && <p className="faixa">Vários Procons consideram abusivo cobrar pelo sabor mais caro. Metade de cada um é o jeito seguro.</p>}
        {exemplo && (
          <p className="faixa"><span>{[exemplo.nomes.join(" + "), exemplo.tamanho].filter(Boolean).join(", ")}: {reais(exemplo.um)} e {reais(exemplo.dois)}.
            O cliente paga <b>{reais(exemplo.junto)}</b>.</span></p>
        )}
        {marcadas.length > 0 && !exemplo && <p className="erro">Nenhum sabor destas seções combina com outro. Confira se os tamanhos têm o mesmo nome.</p>}
        {combos.length > 0 && <small>Vale também em: {combos.map((p) => p.nome).join(", ")}.</small>}
        {exemplo && sozinhos.length > 0 && <small>Sem outro sabor do mesmo tamanho, só sai inteira: {sozinhos.map((p) => p.nome).join(", ")}.</small>}
      </Formulario>
    </Janela>
  );
}
