import { type FormEvent, useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { paraCentavos, telefoneValido } from "../lib/formato";
import { chamar } from "../lib/supabase";
import type { Pagamento } from "../lib/tipos";

export function NovoPedido(props: { aoFechar: () => void; aoCriar: (chamou: boolean) => void }) {
  const [pagamento, setPagamento] = useState<Pagamento>("pago");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const botao = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const chamarAgora = botao?.value !== "depois";
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = telefoneValido(texto("telefone"));
    const valor = paraCentavos(texto("valor"));
    const taxa = paraCentavos(texto("taxa"));
    const troco = texto("troco") ? paraCentavos(texto("troco")) : null;
    if (!telefone) return setErro("Digite o telefone do cliente com DDD.");
    if (valor === null) return setErro("Digite o valor do pedido, por exemplo 49,90.");
    if (taxa === null) return setErro("Digite quanto o entregador recebe, por exemplo 8,00.");
    if (texto("troco") && (troco === null || troco < valor)) {
      return setErro("O troco precisa ser para um valor maior que o do pedido.");
    }
    setErro("");
    setOcupado(true);
    try {
      await chamar("criar_pedido", {
        p_cliente_nome: texto("nome"),
        p_cliente_telefone: telefone,
        p_cliente_endereco: texto("endereco"),
        p_cliente_bairro: texto("bairro"),
        p_cliente_complemento: texto("complemento"),
        p_itens: texto("itens"),
        p_valor_centavos: valor,
        p_taxa_centavos: taxa,
        p_pagamento: pagamento,
        p_troco_centavos: troco,
        p_observacao: texto("observacao"),
        p_chamar_agora: chamarAgora,
      });
      props.aoCriar(chamarAgora);
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Janela titulo="Novo pedido" aoFechar={props.aoFechar}>
      <form onSubmit={enviar}>
        <Campo rotulo="Itens do pedido">
          {(id) => <textarea id={id} name="itens" rows={3} maxLength={2000} required />}
        </Campo>
        <div className="lado-a-lado">
          <Campo rotulo="Valor do pedido">
            {(id) => <input id={id} name="valor" inputMode="decimal" placeholder="0,00" required />}
          </Campo>
          <Campo rotulo="Entregador recebe">
            {(id) => <input id={id} name="taxa" inputMode="decimal" placeholder="0,00" required />}
          </Campo>
        </div>
        <div className="lado-a-lado">
          <Campo rotulo="Pagamento">
            {(id) => (
              <select id={id} value={pagamento} onChange={(e) => setPagamento(e.target.value as Pagamento)}>
                <option value="pago">Já está pago</option>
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

        <h3>Cliente</h3>
        <div className="lado-a-lado">
          <Campo rotulo="Nome">
            {(id) => <input id={id} name="nome" minLength={2} maxLength={80} autoComplete="off" required />}
          </Campo>
          <Campo rotulo="Telefone com DDD">
            {(id) => <input id={id} name="telefone" type="tel" autoComplete="off" required />}
          </Campo>
        </div>
        <Campo rotulo="Rua e número">
          {(id) => <input id={id} name="endereco" minLength={5} maxLength={100} autoComplete="off" required />}
        </Campo>
        <div className="lado-a-lado">
          <Campo rotulo="Bairro">
            {(id) => <input id={id} name="bairro" minLength={2} maxLength={60} autoComplete="off" required />}
          </Campo>
          <Campo rotulo="Complemento">
            {(id) => <input id={id} name="complemento" maxLength={200} autoComplete="off" />}
          </Campo>
        </div>
        <Campo rotulo="Recado para o entregador">
          {(id) => <input id={id} name="observacao" maxLength={500} autoComplete="off" />}
        </Campo>

        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button className="botao principal" value="agora" disabled={ocupado}>Chamar entregador</button>
          <button className="botao secundario" value="depois" disabled={ocupado}>Salvar e chamar depois</button>
        </div>
      </form>
    </Janela>
  );
}
