import { type FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Campo, Janela } from "../../componentes/Base";
import { Quantidade } from "../../componentes/Quantidade";
import { gravarCliente, type ItemSacola, lembrarPedido, lerCliente } from "../../lib/aparelho";
import { formatarTelefone, paraCentavos, reais, telefoneValido } from "../../lib/formato";
import { chamar } from "../../lib/supabase";
import type { Cardapio, Pagamento } from "../../lib/tipos";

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
  const [pagamento, setPagamento] = useState<Pagamento>("cartao");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  // Um token por sacola: reenviar depois de uma queda de internet não cria outro pedido.
  const token = useRef({ sacola: "", valor: "" });

  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  const subtotal = itens.reduce((soma, i) => soma + (produtos.get(i.produto_id)?.preco_centavos ?? 0) * i.quantidade, 0);
  const total = subtotal + loja.taxa_centavos;
  const falta = loja.minimo_centavos - subtotal;

  useEffect(() => {
    if (!itens.length) aoFechar();
  }, [itens.length, aoFechar]);

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = telefoneValido(texto("telefone"));
    const troco = texto("troco") ? paraCentavos(texto("troco")) : null;
    if (!telefone) return setErro("Digite seu telefone com DDD, por exemplo (11) 99999-0000.");
    if (texto("troco") && (troco === null || troco < total)) {
      return setErro(`O troco precisa ser para um valor maior que ${reais(total)}.`);
    }
    const contato = {
      nome: texto("nome"),
      telefone,
      endereco: texto("endereco"),
      bairro: texto("bairro"),
      complemento: texto("complemento"),
    };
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
        p_observacao: texto("observacao"),
      });
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
      // Preço, disponibilidade ou horário podem ter mudado: mostra os valores atuais.
      void props.recarregar();
      return;
    }
    lembrarPedido({ token: token.current.valor, loja: loja.nome, quando: new Date().toISOString() });
    props.mudarItens([]);
    void navegar(`/pedido/${token.current.valor}`);
  }

  const contas = (
    <dl className="contas">
      <div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div>
      <div><dt>Entrega</dt><dd>{loja.taxa_centavos ? reais(loja.taxa_centavos) : "Grátis"}</dd></div>
      <div><dt>Total</dt><dd>{reais(total)}</dd></div>
    </dl>
  );

  if (!finalizando) {
    return (
      <Janela titulo="Sua sacola" aoFechar={aoFechar}>
        <ul className="itens-sacola">
          {itens.map((item, indice) => {
            const p = produtos.get(item.produto_id);
            if (!p) return null;
            return (
              <li key={`${item.produto_id}-${item.observacao}`}>
                <div>
                  <b>{p.nome}</b>
                  {item.observacao && <small>{item.observacao}</small>}
                  <span>{reais(p.preco_centavos * item.quantidade)}</span>
                </div>
                <Quantidade valor={item.quantidade} minimo={0} nome={p.nome}
                  aoMudar={(n) =>
                    props.mudarItens(
                      n ? itens.map((x, i) => (i === indice ? { ...x, quantidade: n } : x)) : itens.filter((_, i) => i !== indice),
                    )
                  } />
              </li>
            );
          })}
        </ul>
        {contas}
        <div className="acoes">
          {falta > 0 && <p className="faixa">Faltam {reais(falta)} para o pedido mínimo.</p>}
          {!loja.aberta && <p className="faixa">A loja está fechada agora.</p>}
          <button className="botao principal" disabled={falta > 0 || !loja.aberta} onClick={() => setFinalizando(true)}>
            Continuar
          </button>
        </div>
      </Janela>
    );
  }

  return (
    <Janela titulo="Entrega e pagamento" aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <div className="lado-a-lado">
          <Campo rotulo="Seu nome">
            {(id) => <input id={id} name="nome" autoComplete="name" defaultValue={cliente.nome} minLength={2} maxLength={80} required />}
          </Campo>
          <Campo rotulo="Telefone com DDD">
            {(id) => (
              <input id={id} name="telefone" type="tel" autoComplete="tel-national" required
                defaultValue={cliente.telefone ? formatarTelefone(cliente.telefone) : ""} />
            )}
          </Campo>
        </div>
        <Campo rotulo="Rua e número" dica={`Esta loja entrega em ${loja.cidade} - ${loja.uf}.`}>
          {(id) => (
            <input id={id} name="endereco" autoComplete="address-line1" defaultValue={cliente.endereco} minLength={5}
              maxLength={100} required />
          )}
        </Campo>
        <div className="lado-a-lado">
          <Campo rotulo="Bairro">
            {(id) => <input id={id} name="bairro" defaultValue={cliente.bairro} minLength={2} maxLength={60} required />}
          </Campo>
          <Campo rotulo="Complemento">
            {(id) => <input id={id} name="complemento" defaultValue={cliente.complemento} maxLength={200} />}
          </Campo>
        </div>
        <Campo rotulo="Recado para a entrega">
          {(id) => <input id={id} name="observacao" maxLength={500} />}
        </Campo>
        <div className="lado-a-lado">
          <Campo rotulo="Pagar na entrega com">
            {(id) => (
              <select id={id} value={pagamento} onChange={(e) => setPagamento(e.target.value as Pagamento)}>
                <option value="cartao">Cartão</option>
                <option value="dinheiro">Dinheiro</option>
              </select>
            )}
          </Campo>
          {pagamento === "dinheiro" && (
            <Campo rotulo="Troco para">
              {(id) => <input id={id} name="troco" inputMode="decimal" placeholder="Sem troco" />}
            </Campo>
          )}
        </div>
        {contas}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button className="botao principal" disabled={ocupado || falta > 0 || !loja.aberta}>
            {ocupado ? "Enviando..." : `Fazer pedido de ${reais(total)}`}
          </button>
          <button type="button" className="botao texto" onClick={() => setFinalizando(false)}>Voltar para a sacola</button>
        </div>
      </form>
    </Janela>
  );
}
