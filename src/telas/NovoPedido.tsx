import { useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { CamposEndereco } from "../componentes/CamposEndereco";
import { CampoDinheiro, CampoTelefone, Escolha } from "../componentes/Campos";
import { type Etapa, Formulario } from "../componentes/Formulario";
import { EscolherProduto } from "../componentes/EscolherProduto";
import { ListaDeItens } from "../componentes/ListaDeItens";
import { Pesquisavel } from "../componentes/Pesquisavel";
import type { ItemSacola } from "../lib/aparelho";
import { chaveCidade } from "../lib/cidades";
import { paraCentavos, reais, telefoneValido } from "../lib/formato";
import { daParaMontar, itemDireto, ondeEntrega, precoDoItem, somarItem, taxaDeEntrega } from "../lib/preco";
import { chamar } from "../lib/supabase";
import { mesmoNome } from "../lib/texto";
import type { Loja, Produto } from "../lib/tipos";
import { useLargo } from "../lib/useLargo";

type Pagar = "pago" | "cartao" | "dinheiro";

/** Pedido que chegou por telefone, balcão ou WhatsApp. */
export function NovoPedido(props: {
  empresa: string;
  local: { cidade: string; uf: string };
  loja: Loja | null;
  produtos: Produto[];
  temFixos: boolean;
  temBalcao: boolean;
  aoFechar: () => void;
  aoCriar: (chamou: boolean) => void;
}) {
  const cidades = ondeEntrega({
    ...props.local, cidades: props.loja?.cidades ?? [], bairros: props.loja?.bairros ?? [], taxa_centavos: props.loja?.taxa_centavos ?? 0,
  });
  const [cidade, setCidade] = useState(chaveCidade(props.local.cidade, props.local.uf));
  const local = cidades.find((c) => c.chave === cidade);
  const bairros = local?.bairros ?? [];
  const [como, setComo] = useState<"entrega" | "retirada">("entrega");
  const retirada = como === "retirada";
  const [pagamento, setPagamento] = useState<Pagar>("pago");
  const [quem, setQuem] = useState<"loja" | "fixos" | "todos">(props.loja?.entrega_propria ? "loja" : props.temFixos ? "fixos" : "todos");
  const lojaLeva = quem === "loja";
  const quemLeva = [
    ["loja", "Nós levamos"] as const,
    ...(props.temFixos ? [["fixos", "Meus entregadores"] as const] : []),
    ...(props.loja?.entrega_propria ? [] : [["todos", props.temFixos ? "Todos da cidade" : "Entregador do iziFood"] as const]),
  ];
  const produtos = props.produtos.filter((p) => p.disponivel && daParaMontar(p));
  const [aMao, setAMao] = useState(!produtos.length);
  const [itens, setItens] = useState<ItemSacola[]>([]);
  const [escolhido, setEscolhido] = useState<Produto | null>(null);
  const [bairro, setBairro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const largo = useLargo();
  // Sem catálogo não há taxa combinada: a loja digita.
  const taxaPadrao = props.loja ? (taxaDeEntrega(local, bairro) ?? undefined) : undefined;
  // O que a loja digitou por cima vale até mudar o endereço.
  const [taxaDigitada, setTaxaDigitada] = useState<string | null>(null);
  const taxaAtual = retirada ? 0 : taxaDigitada === null ? taxaPadrao : (paraCentavos(taxaDigitada) ?? undefined);
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const subtotal = itens.reduce((soma, i) => soma + (precoDoItem(porId.get(i.produto_id), i) ?? 0) * i.quantidade, 0);
  const total = !aMao && itens.length ? subtotal + (taxaAtual ?? 0) : undefined;

  function adicionar(item: ItemSacola) {
    setItens(somarItem(itens, item));
    setEscolhido(null);
    setErro("");
  }
  function tocar(id: string) {
    const p = porId.get(id)!;
    const pronto = itemDireto(p);
    if (!pronto) return setEscolhido(p);
    adicionar(pronto);
  }

  async function enviar(dados: FormData, botao: string) {
    const chamarAgora = !retirada && !lojaLeva && botao !== "depois";
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = telefoneValido(texto("telefone"));
    const valor = paraCentavos(texto("valor"));
    const taxa = retirada ? 0 : paraCentavos(texto("taxa"));
    const troco = texto("troco") ? paraCentavos(texto("troco")) : null;
    if (troco !== null && troco < valor!) {
      return setErro("O troco precisa ser para um valor maior que o total.");
    }
    setErro("");
    setOcupado(true);
    try {
      await chamar("criar_pedido", {
        p_empresa_id: props.empresa,
        p_retirada: retirada,
        p_so_fixos: quem === "fixos",
        p_entrega_propria: lojaLeva,
        p_cliente_nome: texto("nome"),
        p_cliente_telefone: telefone,
        p_cliente_endereco: texto("endereco"),
        p_cliente_bairro: texto("bairro"),
        p_cidade: retirada ? null : cidade,
        p_cliente_complemento: texto("complemento"),
        p_itens: texto("itens"),
        p_lista: aMao ? null : itens,
        p_observacao: texto("observacao"),
        p_valor_centavos: valor,
        p_taxa_centavos: taxa,
        p_pagamento: pagamento,
        p_troco_centavos: troco,
        p_chamar_agora: chamarAgora,
      });
      props.aoCriar(chamarAgora);
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  const etapas: Etapa[] = [
    {
      chave: "itens", titulo: "O que o cliente pediu?",
      conferir: () => (aMao || itens.length ? undefined : "Escolha pelo menos um produto."),
      conteudo: (
        <>
          {!itens.length && <p>Para quem pediu por telefone, WhatsApp ou outro app. {props.temBalcao && "Vendeu na hora, para levar ou comer aí? Use o Balcão."}</p>}
          <div className="campo">
            {aMao ? (
              <Campo rotulo="Itens">
                {(id) => <textarea id={id} name="itens" rows={2} maxLength={2000} placeholder="Ex.: 2x X-Burger, 1x Guaraná" required />}
              </Campo>
            ) : (
              <>
                <Campo rotulo="Produto">
                  {(id) => (
                    <Pesquisavel id={id} valor="" vazio={itens.length ? "Adicionar outro produto" : "Escolha ou digite"}
                      aoEscolher={tocar} opcoes={produtos.map((p) => ({
                        valor: p.id, nome: p.nome, foto: p.foto, detalhe: `${p.tamanhos.length > 1 ? "a partir de " : ""}${reais(p.preco_centavos)}`,
                      }))} />
                  )}
                </Campo>
                {itens.length > 0 && <ListaDeItens produtos={produtos} itens={itens} mudarItens={setItens} />}
              </>
            )}
            {produtos.length > 0 && (
              <button type="button" className="ligacao" onClick={() => { setAMao(!aMao); setErro(""); }}>
                {aMao ? "Escolher do catálogo" : "Não está no catálogo? Escrever"}
              </button>
            )}
          </div>
          <Campo rotulo="Observação (opcional)">
            {(id) => <input id={id} name="observacao" maxLength={300} autoComplete="off" placeholder="Ex.: sem cebola" />}
          </Campo>
        </>
      ),
    },
    {
      chave: "cliente", titulo: "Para quem é?",
      conteudo: (
        <>
          <Escolha rotulo="Entrega ou retirada" valor={como} aoMudar={setComo}
            opcoes={[["entrega", "Entregar"], ["retirada", "Cliente busca"]]} />
          <div className="lado-a-lado">
            <Campo rotulo="Nome do cliente">
              {(id) => <input id={id} name="nome" minLength={2} maxLength={80} autoComplete="off" required />}
            </Campo>
            <CampoTelefone key={como} rotulo={retirada ? "Celular (opcional)" : "Celular do cliente"} obrigatorio={!retirada} />
          </div>
          {!retirada && <>
            <CamposEndereco deOutro aoAchar={(achado) => {
              const novo = cidades.find((c) => c.chave === chaveCidade(achado.cidade, achado.uf));
              if (!novo) return `Sua loja não entrega em ${achado.cidade} - ${achado.uf}.`;
              setCidade(novo.chave);
              const naLista = novo.bairros.find((b) => mesmoNome(b.nome, achado.bairro))?.nome ?? "";
              if (achado.bairro || novo.chave !== cidade) setBairro(novo.bairros.length ? naLista : achado.bairro);
              if (novo.bairros.length || novo.chave !== cidade) setTaxaDigitada(null);
            }}>
              {cidades.length > 1 && (
                <Campo rotulo="Cidade">
                  {(id) => (
                    <select id={id} value={cidade} onChange={(e) => { setCidade(e.target.value); setBairro(""); setTaxaDigitada(null); }}>
                      {cidades.map((c) => <option key={c.chave} value={c.chave}>{c.cidade} - {c.uf}</option>)}
                    </select>
                  )}
                </Campo>
              )}
            </CamposEndereco>
            <div className="lado-a-lado">
              <Campo rotulo="Bairro">
                {(id) => bairros.length ? (
                  <select id={id} name="bairro" value={bairro} onChange={(e) => { setBairro(e.target.value); setTaxaDigitada(null); }} required>
                    <option value="" disabled>Escolha</option>
                    {bairros.map((b) => <option key={b.nome}>{b.nome}</option>)}
                  </select>
                ) : (
                  <input id={id} name="bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} minLength={2} maxLength={60} autoComplete="off" required />
                )}
              </Campo>
              <Campo rotulo="Complemento (opcional)">
                {(id) => <input id={id} name="complemento" maxLength={200} autoComplete="off" />}
              </Campo>
            </div>
          </>}
        </>
      ),
    },
    {
      chave: "fechar", titulo: retirada ? "Pagamento" : "Entrega e pagamento",
      conteudo: (
        <>
          {!retirada && quemLeva.length > 1 && <Escolha rotulo="Quem leva" valor={quem} aoMudar={setQuem} opcoes={quemLeva} />}
          <div className="lado-a-lado junto">
            {!retirada && <CampoDinheiro key={`${cidade} ${bairros.length ? bairro : ""} ${taxaPadrao}`} rotulo={lojaLeva ? "Taxa de entrega" : "Entregador recebe"} nome="taxa"
              inicial={taxaPadrao} aoMudar={setTaxaDigitada} />}
            <CampoDinheiro key={`total ${total}`} rotulo="Total do pedido" nome="valor" inicial={total}
              dica={total === undefined ? undefined : retirada ? "Somado pelos produtos." : "Produtos mais a entrega."} />
          </div>
          <Escolha rotulo="Pagamento" valor={pagamento} aoMudar={setPagamento}
            opcoes={[["pago", "Já pagou"], ["cartao", "Cartão"], ["dinheiro", "Dinheiro"]]} />
          {pagamento === "dinheiro" && <CampoDinheiro rotulo="Troco para" nome="troco" obrigatorio={false} vazio="Sem troco" />}
        </>
      ),
    },
  ];

  return (
    <Janela segura={itens.length > 0} titulo="Anotar pedido" aoFechar={props.aoFechar}>
      <Formulario fixo juntas={largo} etapas={etapas} erro={erro} ocupado={ocupado} aoEnviar={enviar}
        final={retirada || lojaLeva ? <button className="botao principal" disabled={ocupado}>Salvar pedido</button> : (
          <>
            <button className="botao principal" value="agora" disabled={ocupado}>Está pronto, chamar entregador</button>
            <button className="botao secundario" value="depois" disabled={ocupado}>Ainda não está pronto, só salvar</button>
          </>
        )} />
      {escolhido && <EscolherProduto produto={escolhido} aoFechar={() => setEscolhido(null)} aoAdicionar={adicionar} />}
    </Janela>
  );
}
