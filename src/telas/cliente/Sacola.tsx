import { type FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Aceite, Campo, Janela } from "../../componentes/Base";
import { CampoDinheiro, CampoTelefone, Escolha } from "../../componentes/Campos";
import { Quantidade } from "../../componentes/Quantidade";
import { gravarCliente, type ItemSacola, lembrarPedido, lerCliente } from "../../lib/aparelho";
import { formatarTelefone, paraCentavos, reais, telefoneValido } from "../../lib/formato";
import { descreverOpcoes, precoDoItem, taxaDoBairro } from "../../lib/preco";
import { chamar } from "../../lib/supabase";
import type { Cardapio } from "../../lib/tipos";

type Pagar = "pix" | "cartao" | "dinheiro";

export function Sacola(props: {
  loja: Cardapio;
  itens: ItemSacola[];
  mudarItens: (itens: ItemSacola[]) => void;
  recarregar: () => Promise<void>;
  aoFechar: () => void;
}) {
  const { loja, itens, aoFechar } = props;
  const navegar = useNavigate();
  const [cliente] = useState(lerCliente);
  const [finalizando, setFinalizando] = useState(false);
  const [pagamento, setPagamento] = useState<Pagar>(loja.aceita_pix ? "pix" : "cartao");
  const [bairro, setBairro] = useState(
    loja.bairros.length && !loja.bairros.some((b) => b.nome === cliente.bairro) ? "" : (cliente.bairro ?? ""),
  );
  // Quem já pediu só confere o endereço.
  const [editando, setEditando] = useState(!(cliente.nome && cliente.telefone && cliente.endereco && bairro));
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  // Um token por sacola: reenviar depois de uma queda de internet não cria outro pedido.
  const token = useRef({ sacola: "", valor: "" });

  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  const preco = (i: ItemSacola) => precoDoItem(produtos.get(i.produto_id), i) ?? 0;
  const subtotal = itens.reduce((soma, i) => soma + preco(i) * i.quantidade, 0);
  const taxa = taxaDoBairro(loja, bairro);
  const total = subtotal + (taxa ?? 0);
  const falta = loja.minimo_centavos - subtotal;

  useEffect(() => {
    if (!itens.length) aoFechar();
  }, [itens.length, aoFechar]);

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = editando ? telefoneValido(texto("telefone")) : cliente.telefone;
    const troco = texto("troco") ? paraCentavos(texto("troco")) : null;
    if (!telefone) return setErro("Digite seu celular com DDD, por exemplo (11) 99999-0000.");
    if (texto("troco") && (troco === null || troco < total)) {
      return setErro(`O troco precisa ser para um valor maior que ${reais(total)}.`);
    }
    const contato = editando
      ? { nome: texto("nome"), telefone, endereco: texto("endereco"), bairro: bairro.trim(), complemento: texto("complemento") }
      : { nome: cliente.nome!, telefone, endereco: cliente.endereco!, bairro, complemento: cliente.complemento ?? "" };
    gravarCliente(contato);
    const sacola = JSON.stringify(itens);
    if (token.current.sacola !== sacola) token.current = { sacola, valor: crypto.randomUUID() };
    setErro("");
    setOcupado(true);
    try {
      await chamar("pedir", {
        p_token: token.current.valor,
        p_slug: loja.slug,
        p_itens: itens,
        p_total_centavos: total,
        p_nome: contato.nome,
        p_telefone: contato.telefone,
        p_endereco: contato.endereco,
        p_bairro: contato.bairro,
        p_complemento: contato.complemento,
        p_pagamento: pagamento,
        p_troco_centavos: troco,
      });
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
      // Preço, disponibilidade ou horário podem ter mudado: mostra os valores atuais.
      void props.recarregar();
      return;
    }
    lembrarPedido({
      token: token.current.valor, loja: loja.nome, slug: loja.slug, quando: new Date().toISOString(), itens,
    });
    props.mudarItens([]);
    void navegar(`/pedido/${token.current.valor}`);
  }

  if (!finalizando) {
    return (
      <Janela titulo="Sua sacola" aoFechar={aoFechar}>
        <ul className="itens-sacola">
          {itens.map((item, indice) => {
            const nome = produtos.get(item.produto_id)?.nome;
            if (!nome) return null;
            const detalhes = [descreverOpcoes(item), item.observacao].filter(Boolean).join(". ");
            return (
              <li key={`${item.produto_id}-${detalhes}`}>
                <div>
                  <b>{nome}</b>
                  {detalhes && <small>{detalhes}</small>}
                  <span>{reais(preco(item) * item.quantidade)}</span>
                </div>
                <Quantidade valor={item.quantidade} minimo={0} nome={nome}
                  aoMudar={(n) =>
                    props.mudarItens(
                      n ? itens.map((x, i) => (i === indice ? { ...x, quantidade: n } : x)) : itens.filter((_, i) => i !== indice),
                    )
                  } />
              </li>
            );
          })}
        </ul>
        <dl className="contas"><div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div></dl>
        <div className="acoes">
          {falta > 0 && <p className="faixa">Faltam {reais(falta)} para o pedido mínimo.</p>}
          {!loja.aberta && <p className="faixa">{loja.abre ? `Fechada agora. Abre ${loja.abre}.` : "A loja está fechada agora."}</p>}
          <button className="botao principal" disabled={falta > 0 || !loja.aberta} onClick={() => setFinalizando(true)}>
            Continuar
          </button>
          <button className="botao texto" onClick={aoFechar}>Adicionar mais itens</button>
        </div>
      </Janela>
    );
  }

  return (
    <Janela titulo={editando ? "Onde entregar?" : "Entregar aqui?"} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        {editando ? (
          <>
            <Campo rotulo="Rua e número" dica={`Entrega em ${loja.cidade} - ${loja.uf}.`}>
              {(id) => (
                <input id={id} name="endereco" autoComplete="address-line1" defaultValue={cliente.endereco} minLength={5}
                  maxLength={100} required />
              )}
            </Campo>
            <div className="lado-a-lado">
              <Campo rotulo="Bairro">
                {(id) => loja.bairros.length ? (
                  <select id={id} value={bairro} onChange={(e) => setBairro(e.target.value)} required>
                    <option value="" disabled>Escolha</option>
                    {loja.bairros.map((b) => (
                      <option key={b.nome} value={b.nome}>{b.nome} ({b.preco_centavos ? reais(b.preco_centavos) : "grátis"})</option>
                    ))}
                  </select>
                ) : (
                  <input id={id} value={bairro} onChange={(e) => setBairro(e.target.value)} minLength={2} maxLength={60} required />
                )}
              </Campo>
              <Campo rotulo="Complemento (opcional)">
                {(id) => (
                  <input id={id} name="complemento" placeholder="Apto, bloco, referência" defaultValue={cliente.complemento}
                    maxLength={200} />
                )}
              </Campo>
            </div>
            <div className="lado-a-lado">
              <Campo rotulo="Seu nome">
                {(id) => <input id={id} name="nome" autoComplete="name" defaultValue={cliente.nome} minLength={2} maxLength={80} required />}
              </Campo>
              <CampoTelefone rotulo="Seu celular" inicial={cliente.telefone} />
            </div>
          </>
        ) : (
          <div className="endereco">
            <div>
              <b>{cliente.endereco}{cliente.complemento && `, ${cliente.complemento}`}</b>
              <span>{bairro}, {loja.cidade}</span>
              <span>{cliente.nome}</span>
              <span>{formatarTelefone(cliente.telefone!)}</span>
            </div>
            <button type="button" className="botao secundario pequeno" onClick={() => setEditando(true)}>Trocar</button>
          </div>
        )}
        <Escolha rotulo="Como vai pagar?" valor={pagamento} aoMudar={setPagamento} opcoes={[
          ...(loja.aceita_pix ? ([["pix", "Pix"]] as const) : []),
          ["cartao", "Cartão na entrega"],
          ["dinheiro", "Dinheiro"],
        ]} />
        {pagamento === "pix" && <small>Você paga quando a loja aceitar o pedido.</small>}
        {pagamento === "dinheiro" && (
          <CampoDinheiro rotulo="Precisa de troco para quanto?" nome="troco" obrigatorio={false} vazio="Não preciso" />
        )}
        <dl className="contas">
          <div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div>
          <div><dt>Entrega</dt><dd>{taxa === null ? "Escolha o bairro" : taxa ? reais(taxa) : "Grátis"}</dd></div>
          <div><dt>Total</dt><dd>{reais(total)}</dd></div>
        </dl>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button className="botao principal" disabled={ocupado || falta > 0 || !loja.aberta}>
            {ocupado ? "Enviando..." : "Fazer pedido"} {!ocupado && taxa !== null && <b>{reais(total)}</b>}
          </button>
          <Aceite ao="Ao pedir" />
          <button type="button" className="botao texto" onClick={() => setFinalizando(false)}>Voltar para a sacola</button>
        </div>
      </form>
    </Janela>
  );
}
