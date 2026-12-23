import { X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Aceite, BotaoAcao, Campo, Janela } from "../../componentes/Base";
import { CampoDinheiro, CampoTelefone, Escolha } from "../../componentes/Campos";
import { Quantidade } from "../../componentes/Quantidade";
import { gravarCliente, type ItemSacola, lembrarPedido, lerCliente } from "../../lib/aparelho";
import { formatarTelefone, paraCentavos, reais, telefoneValido } from "../../lib/formato";
import { type CupomUsado, descontoDoCupom, descreverOpcoes, precoDoItem, taxaDoBairro } from "../../lib/preco";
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
  const [retirada, setRetirada] = useState(false);
  const [cupom, setCupom] = useState<CupomUsado | null>(null);
  const [conhecido] = useState(
    loja.bairros.length && !loja.bairros.some((b) => b.nome === cliente.bairro) ? "" : (cliente.bairro ?? ""),
  );
  const [bairro, setBairro] = useState(conhecido);
  // Quem já pediu só confere os dados.
  const [trocando, setTrocando] = useState(false);
  const editando = trocando || !(cliente.nome && cliente.telefone && (retirada || (cliente.endereco && conhecido)));
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  // Um token por sacola: reenviar depois de uma queda de internet não cria outro pedido.
  const token = useRef({ sacola: "", valor: "" });

  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  const preco = (i: ItemSacola) => precoDoItem(produtos.get(i.produto_id), i) ?? 0;
  const subtotal = itens.reduce((soma, i) => soma + preco(i) * i.quantidade, 0);
  const taxa = retirada ? 0 : taxaDoBairro(loja, bairro);
  const desconto = descontoDoCupom(cupom, subtotal);
  const total = subtotal - desconto + (taxa ?? 0);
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
    const nome = editando ? texto("nome") : cliente.nome!;
    // Quem vai buscar não digita endereço, e o que já estava guardado continua.
    const contato = editando && !retirada
      ? { nome, telefone, endereco: texto("endereco"), bairro: bairro.trim(), complemento: texto("complemento") }
      : { nome, telefone, endereco: cliente.endereco ?? "", bairro: cliente.bairro ?? "", complemento: cliente.complemento ?? "" };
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
        p_endereco: retirada ? null : contato.endereco,
        p_bairro: retirada ? null : contato.bairro,
        p_complemento: retirada ? null : contato.complemento,
        p_pagamento: pagamento,
        p_troco_centavos: troco,
        p_retirada: retirada,
        p_cupom: cupom?.codigo ?? null,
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

  const pessoa = (
    <div className="lado-a-lado">
      <Campo rotulo="Seu nome">
        {(id) => <input id={id} name="nome" autoComplete="name" defaultValue={cliente.nome} minLength={2} maxLength={80} required />}
      </Campo>
      <CampoTelefone rotulo="Seu celular" inicial={cliente.telefone} />
    </div>
  );
  const trocar = (
    <button type="button" className="botao secundario pequeno" onClick={() => setTrocando(true)}>Trocar</button>
  );

  return (
    <Janela titulo={loja.retirada ? "Como quer receber?" : editando ? "Onde entregar?" : "Entregar aqui?"} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        {loja.retirada && (
          <Escolha rotulo="Entrega ou retirada" valor={retirada ? "retirar" : "entregar"}
            aoMudar={(v) => setRetirada(v === "retirar")}
            opcoes={[["entregar", "Entregar para mim"], ["retirar", "Buscar na loja"]]} />
        )}
        {retirada ? (
          <>
            <div className="endereco">
              <div>
                <b>{loja.endereco}</b>
                <span>{loja.cidade} - {loja.uf}</span>
              </div>
            </div>
            {editando ? pessoa : (
              <div className="endereco">
                <div><b>{cliente.nome}</b><span>{formatarTelefone(cliente.telefone!)}</span></div>
                {trocar}
              </div>
            )}
          </>
        ) : editando ? (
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
            {pessoa}
          </>
        ) : (
          <div className="endereco">
            <div>
              <b>{cliente.endereco}{cliente.complemento && `, ${cliente.complemento}`}</b>
              <span>{bairro}, {loja.cidade}</span>
              <span>{cliente.nome}</span>
              <span>{formatarTelefone(cliente.telefone!)}</span>
            </div>
            {trocar}
          </div>
        )}
        <Escolha rotulo="Como vai pagar?" valor={pagamento} aoMudar={setPagamento} opcoes={[
          ...(loja.aceita_pix ? ([["pix", "Pix"]] as const) : []),
          ["cartao", retirada ? "Cartão na loja" : "Cartão na entrega"],
          ["dinheiro", "Dinheiro"],
        ]} />
        {pagamento === "pix" && <small>Você paga quando a loja aceitar o pedido.</small>}
        {pagamento === "dinheiro" && (
          <CampoDinheiro rotulo="Precisa de troco para quanto?" nome="troco" obrigatorio={false} vazio="Não preciso" />
        )}
        {(loja.tem_cupom || cupom) && <CampoCupom slug={loja.slug} cupom={cupom} subtotal={subtotal} aoMudar={setCupom} />}
        <dl className="contas">
          <div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div>
          {desconto > 0 && <div><dt>Cupom {cupom!.codigo}</dt><dd>- {reais(desconto)}</dd></div>}
          <div><dt>{retirada ? "Retirada" : "Entrega"}</dt><dd>{taxa === null ? "Escolha o bairro" : taxa ? reais(taxa) : "Grátis"}</dd></div>
          <div><dt>Total</dt><dd>{reais(total)}</dd></div>
        </dl>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button className="botao principal" disabled={ocupado || falta > 0 || !loja.aberta || Boolean(cupom && !desconto)}>
            {ocupado ? "Enviando..." : "Fazer pedido"} {!ocupado && taxa !== null && <b>{reais(total)}</b>}
          </button>
          <Aceite ao="Ao pedir" />
          <button type="button" className="botao texto" onClick={() => setFinalizando(false)}>Voltar para a sacola</button>
        </div>
      </form>
    </Janela>
  );
}

function CampoCupom(props: {
  slug: string;
  cupom: CupomUsado | null;
  subtotal: number;
  aoMudar: (cupom: CupomUsado | null) => void;
}) {
  const { cupom, subtotal, aoMudar } = props;
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");

  async function usar() {
    setErro("");
    if (!codigo.trim()) return;
    try {
      aoMudar(await chamar<CupomUsado>("ver_cupom", { p_slug: props.slug, p_codigo: codigo }));
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (cupom) {
    return (
      <div className="cupom" role="status">
        <span>
          <b>Cupom {cupom.codigo}</b>
          {subtotal < cupom.minimo_centavos
            ? <small className="erro">Vale a partir de {reais(cupom.minimo_centavos)} em produtos. Tire o cupom ou adicione itens.</small>
            : <small>{cupom.tipo === "valor" ? reais(cupom.valor) : `${cupom.valor}%`} de desconto nos produtos</small>}
        </span>
        <button type="button" className="icone" aria-label="Tirar cupom" onClick={() => aoMudar(null)}><X /></button>
      </div>
    );
  }
  return (
    <Campo rotulo="Cupom de desconto (opcional)">
      {(id) => (
        <>
          <span className="com-botao">
            <input id={id} value={codigo} maxLength={20} autoComplete="off" autoCapitalize="characters"
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault(); // Enter aqui confere o cupom, não envia o pedido
                void usar();
              }} />
            <BotaoAcao classe="secundario" acao={usar}>Usar</BotaoAcao>
          </span>
          {erro && <small className="erro" role="alert">{erro}</small>}
        </>
      )}
    </Campo>
  );
}
