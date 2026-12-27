import { X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { BotaoAcao, Campo, Janela } from "../../componentes/Base";
import { CampoDinheiro, Escolha } from "../../componentes/Campos";
import { Formulario } from "../../componentes/Formulario";
import { adiantarMapa } from "../../componentes/MapaDoPino";
import { ListaDeItens } from "../../componentes/ListaDeItens";
import {
  dispensarPino, type Endereco, faltaPino, gravarCliente, gravarPremio, type ItemSacola, lembrarEndereco, lembrarPedido, lerCidade, lerCliente, lerPremio, mesmaRua,
} from "../../lib/aparelho";
import { chaveCidade, permissaoDeLocalizacao, posicaoDoAparelho } from "../../lib/cidades";
import { guardarEntrega } from "../../lib/conta";
import type { PedidoDemo } from "../../lib/estadoDemo";
import { formatarTelefone, marcado, paraCentavos, reais } from "../../lib/formato";
import { type Aqui, estaLonge, type Longe } from "../../lib/longe";
import { anotarPedido } from "../../lib/origem";
import { type CupomUsado, descontoDoCupom, descreverItens, ondeEntrega, precoDoItem, taxaDeEntrega, taxasDe } from "../../lib/preco";
import { chamar } from "../../lib/supabase";
import { mesmoNome } from "../../lib/texto";
import type { Cardapio } from "../../lib/tipos";
import { ConferirPedido } from "./ConferirPedido";
import {
  bairroNaLoja, CamposContato, CamposDoEndereco, Icone, lerContato, lerEndereco, localDoEndereco, nomeDoLugar, PinoDoEndereco, SelectBairro, TrocarEndereco,
} from "./Enderecos";
import { podePedir, textoFechada } from "./PaginaLoja";
import { taxaResumida } from "./TopoLoja";

type Pagar = "pix" | "credito" | "cartao" | "dinheiro";
/** "Hoje", "Amanhã" ou "Sex, 25/12". */
const nomeDoDia = (dia: string) => {
  const nome = marcado(`${dia}T12:00`).slice(0, -", 12:00".length);
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};
/** O que a pessoa preencheu, para dar a última olhada antes de enviar. destino: null para quem vai buscar. */
type Revisao = { contato: { nome: string; telefone: string }; destino: Endereco | null; troco: number | null; longe: Longe | null };
type Vagas = { dia: string; horas: string[] }[];

export function Sacola(props: {
  loja: Cardapio;
  itens: ItemSacola[];
  mudarItens: (itens: ItemSacola[]) => void;
  recarregar: () => Promise<void>;
  /** Os itens já estão à vista, ao lado do cardápio. */
  direto: boolean;
  aoFechar: () => void;
  /** Na loja de demonstração, no lugar de enviar o pedido. */
  aoDemonstrar: (pedido: PedidoDemo) => void;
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
  // O último usado que a loja atende. Um de cidade que ela não atende não serve.
  const [escolhido, setEscolhido] = useState<Endereco | null>(() => {
    const servem = cliente.enderecos.filter((e) => localDoEndereco(e, cidades));
    return servem.find((e) => bairroNaLoja(localDoEndereco(e, cidades), e.bairro)) ?? servem[0] ?? null;
  });
  // Com mais de uma cidade, a pessoa confirma a dela: a taxa muda e o pedido não pode ir para a cidade errada.
  const [cidade, setCidade] = useState(() => {
    if (escolhido) return localDoEndereco(escolhido, cidades)!.chave;
    return cidades.length === 1 ? daLoja : cidades.find((c) => c.chave === lerCidade())?.chave ?? "";
  });
  const atual = cidades.find((c) => c.chave === cidade);
  const [bairro, setBairro] = useState(() => (escolhido ? bairroNaLoja(atual, escolhido.bairro) : ""));
  // De antes de guardarmos a cidade: aparece preenchido, mas a pessoa confere.
  const [incompleto] = useState(() => (escolhido ? undefined : cliente.enderecos.find((e) => !e.cidade)));
  const [idNovo] = useState(() => incompleto?.id ?? crypto.randomUUID());
  /** O que a pessoa marcou no mapa, enquanto o endereço não é guardado. */
  const [pino, setPino] = useState<Endereco>();
  const [marcando, setMarcando] = useState<Revisao | null>(null);
  const [trocando, setTrocando] = useState(false);
  // Quem já pediu só confere os dados.
  const [mudandoContato, setMudandoContato] = useState(false);
  const pedeContato = mudandoContato || !(cliente.nome && cliente.telefone);
  const preenche = pedeContato || (!retirada && !escolhido);
  // Na primeira compra, o endereço e o pagamento vêm um de cada vez.
  const [porEtapas] = useState(preenche);
  // Só com a localização já permitida: aqui não é hora de abrir a pergunta do navegador.
  const [aqui, setAqui] = useState<Aqui | null>(null);
  useEffect(() => {
    void permissaoDeLocalizacao().then(async (p) => p === "granted" && setAqui(await posicaoDoAparelho(true))).catch(() => {});
  }, []);
  const [revisao, setRevisao] = useState<Revisao | null>(null);
  const vaiMarcar = finalizando && !retirada && (!escolhido || faltaPino(escolhido));
  useEffect(() => void (vaiMarcar && adiantarMapa()), [vaiMarcar]);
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

  function escolher(e: Endereco) {
    const local = localDoEndereco(e, cidades);
    setEscolhido(e);
    setCidade(local?.chave ?? "");
    setBairro(bairroNaLoja(local, e.bairro));
    setPino(undefined);
    setTrocando(false);
    setRevisao(null);
  }

  const trocoCurto = (troco: number | null) => troco !== null && troco < total && `O troco precisa ser para um valor maior que ${reais(total)}.`;

  async function revisar(dados: FormData) {
    const texto = String(dados.get("troco") ?? "").trim();
    const troco = texto ? paraCentavos(texto) : null;
    const curto = trocoCurto(troco);
    if (curto) return setErro(curto);
    setErro("");
    const contato = pedeContato ? lerContato(dados) : { nome: cliente.nome!, telefone: cliente.telefone! };
    // Quem vai buscar não digita endereço, e o que já estava guardado continua.
    const escrito = retirada ? null
      : !escolhido ? lerEndereco(dados, { id: idNovo, cidade, bairro })
        : { ...escolhido, cidade, bairro: mesmoNome(escolhido.bairro, bairro) ? escolhido.bairro : bairro };
    const destino = escrito && pino && mesmaRua(pino, escrito) ? { ...escrito, ponto: pino.ponto, leva: true } : escrito;
    // Uma vez por endereço, a pessoa mostra no mapa onde fica.
    if (destino && faltaPino(destino)) return setMarcando({ contato, destino, troco, longe: null });
    await conferir({ contato, destino, troco, longe: null });
  }

  async function conferir({ contato, destino, troco }: Revisao) {
    setMarcando(null);
    const longe = destino && aqui && !marcar && !loja.demonstracao
      ? await estaLonge(aqui, destino, cliente.enderecos.filter((e) => localDoEndereco(e, cidades))).catch(() => null) : null;
    setRevisao({ contato, destino, troco, longe });
  }

  async function enviar({ contato, destino, troco }: Revisao) {
    // O preço pode ter mudado com o resumo aberto.
    const curto = trocoCurto(troco);
    if (curto) return setErro(curto);
    // Na demonstração, o pedido só vai para o painel de exemplo deste aparelho. O endereço da pessoa não muda.
    if (loja.demonstracao) {
      return props.aoDemonstrar({
        id: crypto.randomUUID(), quando: new Date().toISOString(), itens, texto: descreverItens(itens, produtos), ...contato,
        endereco: destino?.endereco ?? null, bairro: bairro.trim(), complemento: destino?.complemento ?? null,
        pagamento, troco, retirada, taxa: taxa ?? 0, total,
      });
    }
    if (destino) lembrarEndereco(destino, contato);
    else gravarCliente({ ...lerCliente(), ...contato });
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
        p_endereco: destino?.endereco ?? null,
        p_bairro: destino && bairro.trim(),
        p_cidade: destino && cidade,
        p_complemento: destino?.complemento ?? null,
        p_pagamento: pagamento,
        p_troco_centavos: troco,
        p_retirada: retirada,
        p_cupom: cupom?.codigo ?? null,
        p_agendado: marcar ? `${dia}T${hora}` : null,
        p_paga_antes: true,
      });
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
      // Preço, disponibilidade ou horário podem ter mudado: mostra os valores atuais.
      void props.recarregar();
      void verVagas();
      return;
    }
    anotarPedido(token.current.valor, loja.slug);
    if (destino?.ponto && destino.leva) void chamar("marcar_local", { p_token: token.current.valor, p_ponto: destino.ponto }).catch(() => {});
    lembrarPedido({
      token: token.current.valor, loja: loja.nome, slug: loja.slug, quando: new Date().toISOString(), itens,
    });
    void guardarEntrega();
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

  const contato = pedeContato ? <CamposContato cliente={cliente} /> : (
    <div className="endereco">
      <div><b>{cliente.nome}</b><span>{formatarTelefone(cliente.telefone!)}</span></div>
      <button type="button" className="botao secundario pequeno" onClick={() => setMudandoContato(true)}>Editar</button>
    </div>
  );
  const daqui = { nome: loja.nome, locais: cidades };

  const receber = (
    <>
      {loja.retirada && (
        <Escolha rotulo="Entrega ou retirada" valor={retirada ? "retirar" : "entregar"}
          aoMudar={(v) => setRetirada(v === "retirar")}
          opcoes={[["entregar", "Entregar para mim"], ["retirar", "Buscar na loja"]]} />
      )}
      {retirada ? (
        <div className="endereco">
          <div>
            <b>{loja.endereco}</b>
            <span>{loja.cidade} - {loja.uf}</span>
          </div>
        </div>
      ) : escolhido ? (
        <>
          <div className="endereco">
            <Icone de={escolhido} />
            <div>
              <b>{nomeDoLugar(escolhido)}</b>
              {escolhido.apelido && <span>{escolhido.endereco}{escolhido.complemento && `, ${escolhido.complemento}`}</span>}
              <span>{!escolhido.apelido && escolhido.complemento && `${escolhido.complemento}, `}{bairro || escolhido.bairro}, {atual?.cidade}</span>
            </div>
            <button type="button" className="botao secundario pequeno" onClick={() => setTrocando(true)}>Trocar</button>
          </div>
          {atual && !bairroNaLoja(atual, escolhido.bairro) && <SelectBairro bairros={atual.bairros} valor={bairro} aoMudar={setBairro} />}
        </>
      ) : (
        <>
          {cliente.enderecos.some((e) => e.cidade) && <p className="faixa">{loja.nome} não entrega nos endereços que você já salvou. Coloque outro.</p>}
          <CamposDoEndereco inicial={incompleto} outros={cliente.enderecos.filter((e) => e.id !== idNovo)} loja={daqui}
            cidade={cidade} bairro={bairro} aoMudarLugar={(c, b) => { setCidade(c); setBairro(b); }} />
        </>
      )}
      {contato}
    </>
  );
  const nomes: Record<Pagar, string> = {
    pix: "Pix", credito: "Cartão no app", cartao: retirada ? "Cartão na loja" : "Cartão na entrega", dinheiro: "Dinheiro",
  };
  // Pix automático e cartão: o pedido só vai para a loja depois do pagamento.
  const pagaAgora = total > 0 && (pagamento === "credito" || (pagamento === "pix" && loja.pix_automatico));
  const quandoPaga = pagamento === "credito" ? "Crédito, à vista. O valor fica reservado e só é cobrado se a loja aceitar."
    : pagamento !== "pix" ? ""
    : pagaAgora ? "Você paga agora, e o pedido vai para a loja. Se ela não aceitar, o Pix volta sozinho." : "Você paga quando a loja aceitar o pedido.";
  const contas = (
    <dl className="contas">
      <div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div>
      {desconto > 0 && <div><dt>Cupom {cupom!.codigo}</dt><dd>- {reais(desconto)}</dd></div>}
      <div><dt>{retirada ? "Retirada" : "Entrega"}</dt><dd>{taxa === null ? `Escolha ${atual ? "o bairro" : "a cidade"}` : taxa ? reais(taxa) : "Grátis"}</dd></div>
      <div><dt>Total</dt><dd>{reais(total)}</dd></div>
    </dl>
  );
  const naoPode = falta > 0 || !podePedir(loja) || Boolean(cupom && !desconto);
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
        ...(loja.aceita_pix ? ([["pix", nomes.pix]] as const) : []),
        ...(loja.aceita_credito ? ([["credito", nomes.credito]] as const) : []),
        ["cartao", nomes.cartao],
        ["dinheiro", nomes.dinheiro],
      ]} />
      {quandoPaga && <small>{quandoPaga}</small>}
      {pagamento === "dinheiro" && (
        <CampoDinheiro rotulo="Precisa de troco para quanto?" nome="troco" obrigatorio={false} vazio="Não preciso" />
      )}
      {(loja.tem_cupom || cupom) && <CampoCupom slug={loja.slug} cupom={cupom} subtotal={subtotal} aoMudar={setCupom} />}
      {contas}
    </>
  );
  const ondeEComo = loja.retirada ? "Como quer receber?" : escolhido ? "Entregar aqui?" : "Onde entregar?";

  return (
    <Janela titulo={porEtapas ? "Seu pedido" : ondeEComo} aoFechar={aoFechar}>
      <Formulario erro={revisao ? "" : erro} aoEnviar={revisar}
        etapas={porEtapas ? [
          { chave: "receber", titulo: ondeEComo, conteudo: receber },
          { chave: "pagar", titulo: marcar ? "Quando e como pagar?" : "Como vai pagar?", conteudo: pagar },
        ] : undefined}
        final={(
          <button className="botao principal" disabled={naoPode}>
            Revisar pedido {taxa !== null && <b>{reais(total)}</b>}
          </button>
        )}
        voltar={props.direto ? "Voltar para o cardápio" : "Voltar para a sacola"}
        aoVoltar={() => (props.direto ? aoFechar() : setFinalizando(false))}>
        {!porEtapas && <>{receber}{pagar}</>}
      </Formulario>
      {trocando && <TrocarEndereco loja={daqui} atual={escolhido?.id} aoEscolher={escolher} aoFechar={() => setTrocando(false)} />}
      {marcando?.destino && (
        <PinoDoEndereco endereco={marcando.destino} aoFechar={() => setMarcando(null)}
          aoMarcar={async (e) => { setPino(e); await conferir({ ...marcando, destino: e }); }}
          aoPular={revisao ? undefined : () => { dispensarPino(marcando.destino!); void conferir(marcando); }} />
      )}
      {revisao && (
        <ConferirPedido {...revisao} loja={loja} itens={itens} preco={preco} cidade={atual?.cidade} contas={contas} total={total}
          marcado={marcar ? marcado(`${dia}T${hora}`) : null}
          previsao={!retirada && loja.tempo ? `${loja.tempo.de} a ${loja.tempo.ate} min` : null}
          pagamento={{ forma: pagamento, nome: nomes[pagamento], detalhe: pagamento !== "dinheiro" ? quandoPaga : revisao.troco ? `Troco para ${reais(revisao.troco)}` : "Sem troco" }}
          erro={erro} ocupado={ocupado} bloqueado={naoPode} pagaAgora={pagaAgora && !loja.demonstracao}
          aoTrocarPara={escolher}
          aoTrocar={() => { setRevisao(null); if (escolhido) setTrocando(true); }}
          aoMarcar={() => setMarcando(revisao)}
          aoConfirmar={() => void enviar(revisao)}
          aoFechar={() => { setRevisao(null); setErro(""); }} />
      )}
    </Janela>
  );
}

/** A entrega no endereço que a sacola vai sugerir. null: a pessoa ainda não disse onde, ou a loja cobra por bairro e não atende o dela. */
function taxaProvavel(loja: Cardapio) {
  const locais = ondeEntrega(loja);
  const taxas = locais.flatMap(taxasDe);
  for (const e of lerCliente().enderecos) {
    const local = localDoEndereco(e, locais);
    const centavos = local && taxaDeEntrega(local, bairroNaLoja(local, e.bairro));
    if (typeof centavos === "number") return { centavos, lugar: nomeDoLugar(e) };
  }
  return Math.min(...taxas) === Math.max(...taxas) && locais.length === 1 ? { centavos: taxas[0]!, lugar: "" } : null;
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
  const taxa = taxaProvavel(loja);
  return (
    <>
      <ListaDeItens produtos={loja.produtos} itens={itens} mudarItens={props.mudarItens} />
      <dl className="contas">
        {taxa ? (
          <>
            <div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div>
            <div><dt>Entrega{taxa.lugar && ` em ${taxa.lugar}`}</dt><dd>{taxa.centavos ? reais(taxa.centavos) : "Grátis"}</dd></div>
            <div><dt>Total</dt><dd>{reais(subtotal + taxa.centavos)}</dd></div>
          </>
        ) : (
          <>
            <div><dt>Entrega, conforme o endereço</dt><dd>{taxaResumida(loja)}</dd></div>
            <div><dt>Subtotal</dt><dd>{reais(subtotal)}</dd></div>
          </>
        )}
      </dl>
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
