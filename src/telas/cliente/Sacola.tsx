import { X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Aceite, BotaoAcao, Campo, Janela } from "../../componentes/Base";
import { CamposEndereco } from "../../componentes/CamposEndereco";
import { CampoDinheiro, CampoTelefone, Escolha } from "../../componentes/Campos";
import { Formulario } from "../../componentes/Formulario";
import { ListaDeItens } from "../../componentes/ListaDeItens";
import { gravarCliente, gravarPremio, type ItemSacola, lembrarPedido, lerCidade, lerCliente, lerPremio } from "../../lib/aparelho";
import { chaveCidade } from "../../lib/cidades";
import { guardarEntrega } from "../../lib/conta";
import { formatarTelefone, marcado, paraCentavos, reais, telefoneValido } from "../../lib/formato";
import { type CupomUsado, descontoDoCupom, ondeEntrega, precoDoItem, taxaDeEntrega } from "../../lib/preco";
import { chamar } from "../../lib/supabase";
import { mesmoNome } from "../../lib/texto";
import type { Cardapio } from "../../lib/tipos";
import { podePedir, textoFechada } from "./PaginaLoja";

type Pagar = "pix" | "credito" | "cartao" | "dinheiro";
/** "Hoje", "Amanhã" ou "Sex, 25/12". */
const nomeDoDia = (dia: string) => {
  const nome = marcado(`${dia}T12:00`).slice(0, -", 12:00".length);
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};
type Vagas = { dia: string; horas: string[] }[];

export function Sacola(props: {
  loja: Cardapio;
  itens: ItemSacola[];
  mudarItens: (itens: ItemSacola[]) => void;
  recarregar: () => Promise<void>;
  /** Os itens já estão à vista, ao lado do cardápio. */
  direto: boolean;
  aoFechar: () => void;
}) {
  const { loja, itens, aoFechar } = props;
  const navegar = useNavigate();
  const [cliente] = useState(lerCliente);
  const [finalizando, setFinalizando] = useState(props.direto);
  const [pagamento, setPagamento] = useState<Pagar>(loja.aceita_pix ? "pix" : "cartao");
  const [retirada, setRetirada] = useState(false);
  const [cupom, setCupom] = useState<CupomUsado | null>(null);
  const [querMarcar, setMarcar] = useState(false);
  const marcar = loja.agenda && (querMarcar || !loja.aberta);
  const [vagas, setVagas] = useState<Vagas | null>(null);
  const [dia, setDia] = useState("");
  const [hora, setHora] = useState("");
  const horas = vagas?.find((v) => v.dia === dia)?.horas ?? [];
  const cidades = ondeEntrega(loja);
  const daLoja = chaveCidade(loja.cidade, loja.uf);
  // Com mais de uma cidade, a pessoa confirma a dela: a taxa muda e o pedido não pode ir para a cidade errada.
  const [cidade, setCidade] = useState(() => {
    if (cidades.length === 1) return daLoja;
    return [cliente.cidade, lerCidade()].find((chave) => cidades.some((c) => c.chave === chave)) ?? "";
  });
  const atual = cidades.find((c) => c.chave === cidade);
  const bairros = atual?.bairros ?? [];
  // Sem a cidade guardada, o endereço aparece preenchido, mas a pessoa confere.
  const aproveita = !cliente.cidade || cliente.cidade === cidade;
  const mesmaCidade = cliente.cidade ? cliente.cidade === cidade : cidades.length === 1;
  const [conhecido] = useState(
    !mesmaCidade || (bairros.length && !bairros.some((b) => b.nome === cliente.bairro)) ? "" : (cliente.bairro ?? ""),
  );
  const [bairro, setBairro] = useState(conhecido);
  // Quem já pediu só confere os dados.
  const [trocando, setTrocando] = useState(false);
  const editando = trocando || !(cliente.nome && cliente.telefone && (retirada || (cliente.endereco && conhecido)));
  // Na primeira compra, o endereço e o pagamento vêm um de cada vez.
  const [porEtapas] = useState(editando);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  // Um token por sacola: reenviar depois de uma queda de internet não cria outro pedido.
  const token = useRef({ sacola: "", valor: "" });

  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  const preco = (i: ItemSacola) => precoDoItem(produtos.get(i.produto_id), i) ?? 0;
  const subtotal = itens.reduce((soma, i) => soma + preco(i) * i.quantidade, 0);
  const taxa = retirada ? 0 : taxaDeEntrega(atual, bairro);
  const desconto = descontoDoCupom(cupom, subtotal);
  const total = subtotal - desconto + (taxa ?? 0);
  const falta = loja.minimo_centavos - subtotal;

  useEffect(() => {
    if (!itens.length) aoFechar();
  }, [itens.length, aoFechar]);

  const { slug, agenda } = loja;
  const verVagas = useCallback(async () => {
    if (!agenda) return;
    const novas = await chamar<Vagas>("horarios_para_marcar", { p_slug: slug }).catch(() => null);
    if (!novas) return;
    setVagas(novas);
    setDia((d) => (novas.some((v) => v.dia === d) ? d : (novas[0]?.dia ?? "")));
  }, [slug, agenda]);
  useEffect(() => void verVagas(), [verVagas]);

  // O prêmio do cartão fidelidade entra sozinho.
  useEffect(() => {
    const premio = lerPremio(slug);
    if (!premio) return;
    chamar<CupomUsado>("ver_cupom", { p_slug: slug, p_codigo: premio }).then(setCupom, () => {});
  }, [slug]);

  async function enviar(dados: FormData) {
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = editando ? telefoneValido(texto("telefone"))! : cliente.telefone!;
    const troco = texto("troco") ? paraCentavos(texto("troco")) : null;
    if (troco !== null && troco < total) {
      return setErro(`O troco precisa ser para um valor maior que ${reais(total)}.`);
    }
    const nome = editando ? texto("nome") : cliente.nome!;
    // Quem vai buscar não digita endereço, e o que já estava guardado continua.
    const contato = editando && !retirada
      ? { nome, telefone, endereco: texto("endereco"), bairro: bairro.trim(), cidade, complemento: texto("complemento") }
      : { nome, telefone, cidade: retirada ? cliente.cidade : cidade, endereco: cliente.endereco ?? "", bairro: cliente.bairro ?? "", complemento: cliente.complemento ?? "" };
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
        p_cidade: retirada ? null : cidade,
        p_complemento: retirada ? null : contato.complemento,
        p_pagamento: pagamento,
        p_troco_centavos: troco,
        p_retirada: retirada,
        p_cupom: cupom?.codigo ?? null,
        p_agendado: marcar ? `${dia}T${hora}` : null,
      });
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
      // Preço, disponibilidade ou horário podem ter mudado: mostra os valores atuais.
      void props.recarregar();
      void verVagas();
      return;
    }
    lembrarPedido({
      token: token.current.valor, loja: loja.nome, slug: loja.slug, quando: new Date().toISOString(), itens,
    });
    void guardarEntrega(contato);
    if (cupom?.codigo === lerPremio(slug)) gravarPremio(slug, "");
    props.mudarItens([]);
    void navegar(`/pedido/${token.current.valor}`);
  }

  if (!finalizando) {
    return (
      <Janela titulo="Sua sacola" aoFechar={aoFechar}>
        <ItensDaSacola loja={loja} itens={itens} mudarItens={props.mudarItens} aoContinuar={() => setFinalizando(true)}>
          <button className="botao texto" onClick={aoFechar}>Adicionar mais itens</button>
        </ItensDaSacola>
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

  const receber = (
    <>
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
          <CamposEndereco inicial={aproveita ? cliente.endereco : ""} dica={cidades.length > 1 ? undefined : `Entrega em ${loja.cidade} - ${loja.uf}.`}
            aoAchar={(achado) => {
              const local = cidades.find((c) => c.chave === chaveCidade(achado.cidade, achado.uf));
              if (!local) return `${loja.nome} não entrega em ${achado.cidade} - ${achado.uf}.`;
              setCidade(local.chave);
              // Com lista de bairros, só vale um dela: a taxa depende disso.
              const naLista = local.bairros.find((b) => mesmoNome(b.nome, achado.bairro))?.nome ?? "";
              if (achado.bairro || local.chave !== cidade) setBairro(local.bairros.length ? naLista : achado.bairro);
            }}>
            {cidades.length > 1 && (
              <Campo rotulo="Cidade">
                {(id) => (
                  <select id={id} value={cidade} onChange={(e) => { setCidade(e.target.value); setBairro(""); }} required>
                    <option value="" disabled>Escolha</option>
                    {cidades.map((c) => (
                      <option key={c.chave} value={c.chave}>
                        {c.cidade} - {c.uf}{!c.bairros.length && ` (${c.taxa ? reais(c.taxa) : "grátis"})`}
                      </option>
                    ))}
                  </select>
                )}
              </Campo>
            )}
          </CamposEndereco>
          <div className="lado-a-lado">
            <Campo rotulo="Bairro">
              {(id) => bairros.length ? (
                <select id={id} value={bairro} onChange={(e) => setBairro(e.target.value)} required>
                  <option value="" disabled>Escolha</option>
                  {bairros.map((b) => (
                    <option key={b.nome} value={b.nome}>{b.nome} ({b.preco_centavos ? reais(b.preco_centavos) : "grátis"})</option>
                  ))}
                </select>
              ) : (
                <input id={id} value={bairro} onChange={(e) => setBairro(e.target.value)} minLength={2} maxLength={60} required />
              )}
            </Campo>
            <Campo rotulo="Complemento (opcional)">
              {(id) => (
                <input id={id} name="complemento" placeholder="Apto, bloco, referência" defaultValue={aproveita ? cliente.complemento : ""}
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
            <span>{bairro}, {atual?.cidade}</span>
            <span>{cliente.nome}</span>
            <span>{formatarTelefone(cliente.telefone!)}</span>
          </div>
          {trocar}
        </div>
      )}
    </>
  );
  const pagar = (
    <>
      {loja.agenda && loja.aberta && (
        <Escolha rotulo="Para quando?" valor={marcar ? "marcar" : "agora"} aoMudar={(v) => setMarcar(v === "marcar")}
          opcoes={[["agora", "O quanto antes"], ["marcar", "Marcar horário"]]} />
      )}
      {marcar && (
        <div className="lado-a-lado junto">
          <Campo rotulo={loja.aberta ? "Dia" : "Para que dia?"}>
            {(id) => (
              <select id={id} value={dia} onChange={(e) => { setDia(e.target.value); setHora(""); }} required>
                {vagas?.map((v) => <option key={v.dia} value={v.dia}>{nomeDoDia(v.dia)}</option>)}
              </select>
            )}
          </Campo>
          <Campo rotulo="Horário">
            {(id) => (
              <select id={id} value={horas.includes(hora) ? hora : ""} onChange={(e) => setHora(e.target.value)} required>
                <option value="" disabled>Escolha</option>
                {horas.map((h) => <option key={h}>{h}</option>)}
              </select>
            )}
          </Campo>
        </div>
      )}
      <Escolha rotulo={porEtapas ? "Forma de pagamento" : "Como vai pagar?"} valor={pagamento} aoMudar={setPagamento} opcoes={[
        ...(loja.aceita_pix ? ([["pix", "Pix"]] as const) : []),
        ...(loja.aceita_credito ? ([["credito", "Cartão no app"]] as const) : []),
        ["cartao", retirada ? "Cartão na loja" : "Cartão na entrega"],
        ["dinheiro", "Dinheiro"],
      ]} />
      {pagamento === "pix" && <small>Você paga quando a loja aceitar o pedido.</small>}
      {pagamento === "credito" && <small>Crédito, à vista. Você coloca o cartão quando a loja aceitar o pedido.</small>}
      {pagamento === "dinheiro" && (
        <CampoDinheiro rotulo="Precisa de troco para quanto?" nome="troco" obrigatorio={false} vazio="Não preciso" />
      )}
      {(loja.tem_cupom || cupom) && <CampoCupom slug={loja.slug} cupom={cupom} subtotal={subtotal} aoMudar={setCupom} />}
      <dl className="contas">
        <div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div>
        {desconto > 0 && <div><dt>Cupom {cupom!.codigo}</dt><dd>- {reais(desconto)}</dd></div>}
        <div><dt>{retirada ? "Retirada" : "Entrega"}</dt><dd>{taxa === null ? `Escolha ${atual ? "o bairro" : "a cidade"}` : taxa ? reais(taxa) : "Grátis"}</dd></div>
        <div><dt>Total</dt><dd>{reais(total)}</dd></div>
      </dl>
    </>
  );
  const ondeEComo = loja.retirada ? "Como quer receber?" : editando ? "Onde entregar?" : "Entregar aqui?";

  return (
    <Janela titulo={porEtapas ? "Seu pedido" : ondeEComo} aoFechar={aoFechar}>
      <Formulario erro={erro} ocupado={ocupado} aoEnviar={enviar}
        etapas={porEtapas ? [
          { chave: "receber", titulo: ondeEComo, conteudo: receber },
          { chave: "pagar", titulo: marcar ? "Quando e como pagar?" : "Como vai pagar?", conteudo: pagar },
        ] : undefined}
        final={(
          <>
            <button className="botao principal" disabled={ocupado || falta > 0 || !podePedir(loja) || Boolean(cupom && !desconto)}>
              {ocupado ? "Enviando..." : "Fazer pedido"} {!ocupado && taxa !== null && <b>{reais(total)}</b>}
            </button>
            <Aceite ao="Ao pedir" />
          </>
        )}
        voltar={props.direto ? "Voltar para o cardápio" : "Voltar para a sacola"}
        aoVoltar={() => (props.direto ? aoFechar() : setFinalizando(false))}>
        {!porEtapas && <>{receber}{pagar}</>}
      </Formulario>
    </Janela>
  );
}

/** O que já foi escolhido. Vai na janela do celular e ao lado do cardápio no computador. */
export function ItensDaSacola(props: {
  loja: Cardapio;
  itens: ItemSacola[];
  mudarItens: (itens: ItemSacola[]) => void;
  aoContinuar: () => void;
  children?: ReactNode;
}) {
  const { loja, itens } = props;
  const produtos = new Map(loja.produtos.map((p) => [p.id, p]));
  const preco = (i: ItemSacola) => precoDoItem(produtos.get(i.produto_id), i) ?? 0;
  const subtotal = itens.reduce((soma, i) => soma + preco(i) * i.quantidade, 0);
  const falta = loja.minimo_centavos - subtotal;
  return (
    <>
      <ListaDeItens produtos={loja.produtos} itens={itens} mudarItens={props.mudarItens} />
      <dl className="contas"><div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div></dl>
      <div className="acoes">
        {falta > 0 && <p className="faixa">Faltam {reais(falta)} para o pedido mínimo.</p>}
        {!loja.aberta && <p className="faixa">{textoFechada(loja)}</p>}
        <button className="botao principal" disabled={falta > 0 || !podePedir(loja)} onClick={props.aoContinuar}>
          Continuar
        </button>
        {props.children}
      </div>
    </>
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
