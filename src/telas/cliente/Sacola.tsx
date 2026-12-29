import { MapPin, Utensils, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { BotaoAcao, Campo, Janela } from "../../componentes/Base";
import { CampoDinheiro, Escolha } from "../../componentes/Campos";
import { type Controle, Formulario } from "../../componentes/Formulario";
import { adiantarMapa } from "../../componentes/MapaDoPino";
import { ListaDeItens } from "../../componentes/ListaDeItens";
import {
  dispensarPino, type Endereco, faltaPino, gravarCliente, gravarPremio, type ItemSacola, lembrarEndereco, lembrarPedido, lerCidade, lerCliente, lerNoLocal, lerPremio, mesmaRua,
} from "../../lib/aparelho";
import { chaveCidade, permissaoDeLocalizacao, posicaoDoAparelho } from "../../lib/cidades";
import { guardarEntrega } from "../../lib/conta";
import type { PedidoDemo } from "../../lib/estadoDemo";
import { formatarTelefone, marcado, paraCentavos, reais } from "../../lib/formato";
import { type Aqui, estaLonge, type Longe } from "../../lib/longe";
import { anotarPedido } from "../../lib/origem";
import { oferecer } from "../../lib/oferta";
import { type CupomUsado, descontoDoCupom, descreverItens, ondeEntrega, precoDoItem, taxaDeEntrega, taxasDe } from "../../lib/preco";
import { chamar } from "../../lib/supabase";
import { mesmoNome } from "../../lib/texto";
import type { Cardapio } from "../../lib/tipos";
import { ConferirPedido } from "./ConferirPedido";
import {
  bairroNaLoja, CamposContato, CamposDoEndereco, Icone, lerContato, lerEndereco, localDoEndereco, nomeDoLugar, PinoDoEndereco, SelectBairro, TrocarEndereco,
} from "./Enderecos";
import { OferecerMais } from "./OferecerMais";
import { podePedir, textoFechada } from "./PaginaLoja";
import { taxaResumida } from "./TopoLoja";

/** aqui: está na loja e vai comer lá. */
type Como = "aqui" | "entregar" | "retirar";
type Pagar = "pix" | "credito" | "cartao" | "dinheiro";
/** "Hoje", "Amanhã" ou "Sex, 25/12". */
const nomeDoDia = (dia: string) => {
  const nome = marcado(`${dia}T12:00`).slice(0, -", 12:00".length);
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};
/** O que a pessoa preencheu, para dar a última olhada antes de enviar. destino: null para quem vai buscar ou já está lá. */
type Revisao = { contato: { nome: string; telefone: string | null }; destino: Endereco | null; troco: number | null; longe: Longe | null };
/** Falta marcar no mapa para seguir. seguir: null quando a pessoa só quis acertar o local. */
type Marcando = { destino: Endereco; contato: Revisao["contato"] | null; seguir: (() => void) | null };
type Vagas = { dia: string; horas: string[] }[];
/** O que a pessoa já escolheu em cada loja. Fechar a sacola e abrir de novo não volta tudo para o começo. */
const lembradas = new Map<string, { pagamento: Pagar; como: Como; mesa: string; cupom: CupomUsado | null }>();
/** Em que lojas já oferecemos mais itens para este pedido: uma vez basta. */
const jaOfereceu = new Set<string>();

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
  // Depois de aberto, continua montado: voltar para os itens não apaga o que foi preenchido.
  const [abriu, setAbriu] = useState(props.direto);
  // O que oferecer fica como estava ao abrir: adicionar um item não troca os outros de lugar.
  const oQueOferecer = () => (jaOfereceu.has(loja.slug) ? [] : oferecer(loja, itens));
  const [oferta, setOferta] = useState<Cardapio["produtos"]>([]);
  // Só depois de montar: uma janela que já nasce aberta fica atrás desta.
  const aoAbrir = useEffectEvent(() => { if (props.direto) setOferta(oQueOferecer()); });
  useEffect(() => aoAbrir(), []);
  const [antes] = useState(() => lembradas.get(loja.slug));
  const [pagamento, setPagamento] = useState<Pagar>(() => {
    const serve = antes && (antes.pagamento === "pix" ? loja.aceita_pix : antes.pagamento !== "credito" || loja.aceita_credito);
    return serve ? antes.pagamento : loja.aceita_pix ? "pix" : "cartao";
  });
  const [presente] = useState(() => estaNaLoja(loja));
  const [como, setComo] = useState<Como>(() => {
    if (antes && (antes.como === "aqui" ? presente : antes.como === "entregar" || loja.retirada)) return antes.como;
    return presente ? "aqui" : "entregar";
  });
  const aqui = como === "aqui";
  const retirada = como !== "entregar";
  const [mesa, setMesa] = useState(() => antes?.mesa || String((presente?.mesa ?? 0) <= (loja.mesas ?? 0) && presente?.mesa || ""));
  const [cupom, setCupom] = useState<CupomUsado | null>(antes?.cupom ?? null);
  useEffect(() => void lembradas.set(loja.slug, { pagamento, como, mesa, cupom }), [loja.slug, pagamento, como, mesa, cupom]);
  const [querMarcar, setMarcar] = useState(false);
  const marcar = !aqui && loja.agenda && (querMarcar || !loja.aberta);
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
  const [marcando, setMarcando] = useState<Marcando | null>(null);
  const [trocando, setTrocando] = useState(false);
  // Quem já pediu só confere os dados.
  const [mudandoContato, setMudandoContato] = useState(false);
  const pedeContato = mudandoContato || !(cliente.nome && (cliente.telefone || aqui));
  const etapas = useRef<Controle>(null);
  const corpo = useRef<HTMLDivElement>(null);
  useEffect(() => void corpo.current?.closest("dialog")?.scrollTo(0, 0), [finalizando]);
  // Só com a localização já permitida: aqui não é hora de abrir a pergunta do navegador.
  const [posicao, setPosicao] = useState<Aqui | null>(null);
  useEffect(() => {
    void permissaoDeLocalizacao().then(async (p) => p === "granted" && setPosicao(await posicaoDoAparelho(true))).catch(() => {});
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
  // O mínimo é para a entrega valer a pena.
  const falta = aqui ? 0 : loja.minimo_centavos - subtotal;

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

  /** O que está preenchido na etapa do endereço. */
  function lerEntrega(dados: FormData) {
    const contato = pedeContato ? lerContato(dados) : { nome: cliente.nome!, telefone: cliente.telefone ?? null };
    // Quem vai buscar não digita endereço, e o que já estava guardado continua.
    const escrito = retirada ? null
      : !escolhido ? lerEndereco(dados, { id: idNovo, cidade, bairro })
        : { ...escolhido, cidade, bairro: mesmoNome(escolhido.bairro, bairro) ? escolhido.bairro : bairro };
    return { contato, destino: escrito && comPino(escrito) };
  }
  const comPino = (e: Endereco): Endereco => (pino && mesmaRua(pino, e) ? { ...e, ponto: pino.ponto, leva: true } : e);

  /** Já fica no aparelho: se a pessoa sair daqui, não precisa digitar de novo. */
  function guardar(contato: Revisao["contato"], destino: Endereco | null) {
    if (loja.demonstracao) return; // o endereço da pessoa não muda
    const { nome, telefone } = contato;
    if (destino) lembrarEndereco(destino, { nome, telefone: telefone! });
    else gravarCliente({ ...lerCliente(), nome, ...(telefone && { telefone }) });
  }

  function avancar(dados: FormData, seguir: () => void) {
    const { contato, destino } = lerEntrega(dados);
    guardar(contato, destino);
    // Uma vez por endereço, a pessoa mostra no mapa onde fica.
    if (destino && faltaPino(destino)) return setMarcando({ destino, contato, seguir });
    seguir();
  }

  async function revisar(dados: FormData) {
    const texto = String(dados.get("troco") ?? "").trim();
    const troco = texto ? paraCentavos(texto) : null;
    const curto = trocoCurto(troco);
    if (curto) return setErro(curto);
    setErro("");
    const { contato, destino } = lerEntrega(dados);
    const longe = destino && posicao && !marcar && !loja.demonstracao
      ? await estaLonge(posicao, destino, cliente.enderecos.filter((e) => localDoEndereco(e, cidades))).catch(() => null) : null;
    setRevisao({ contato, destino, troco, longe });
  }

  async function enviar({ contato, destino, troco }: Revisao) {
    // O preço pode ter mudado com o resumo aberto.
    const curto = trocoCurto(troco);
    if (curto) return setErro(curto);
    // Na demonstração, o pedido só vai para o painel de exemplo deste aparelho. O endereço da pessoa não muda.
    if (loja.demonstracao) {
      jaOfereceu.delete(slug);
      return props.aoDemonstrar({
        id: crypto.randomUUID(), quando: new Date().toISOString(), itens, texto: descreverItens(itens, produtos), ...contato,
        endereco: destino?.endereco ?? null, bairro: bairro.trim(), complemento: destino?.complemento ?? null,
        pagamento, troco, retirada, no_local: aqui, mesa: aqui && mesa ? Number(mesa) : null, taxa: taxa ?? 0, total,
      });
    }
    guardar(contato, destino);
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
        ...(aqui && { p_no_local: true, p_mesa: mesa ? Number(mesa) : null }),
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
    if (contato.telefone) void guardarEntrega();
    lembradas.delete(slug);
    jaOfereceu.delete(slug);
    if (cupom?.codigo === lerPremio(slug)) gravarPremio(slug, "");
    props.mudarItens([]);
    void navegar(`/pedido/${token.current.valor}`);
  }

  const contato = pedeContato ? <CamposContato cliente={cliente} semCelular={aqui} /> : (
    <div className="endereco">
      <div><b>{cliente.nome}</b>{cliente.telefone && <span>{formatarTelefone(cliente.telefone)}</span>}</div>
      <button type="button" className="botao secundario pequeno" onClick={() => setMudandoContato(true)}>Editar</button>
    </div>
  );
  const daqui = { nome: loja.nome, locais: cidades };

  const receber = (
    <>
      {(presente || loja.retirada) && (
        <Escolha rotulo={presente ? "Onde vai comer?" : "Entrega ou retirada"} valor={como} aoMudar={setComo}
          opcoes={[
            ...(presente ? [["aqui", "Comer aqui"]] as const : []),
            ...(presente && loja.retirada ? [["retirar", "Levar embora"]] as const : []),
            ["entregar", presente ? "Entregar em casa" : "Entregar para mim"],
            ...(!presente && loja.retirada ? [["retirar", "Buscar na loja"]] as const : []),
          ]} />
      )}
      {presente && falta > 0 && <p className="faixa">Para {como === "retirar" ? "levar" : "entrega"}, faltam {reais(falta)} para o pedido mínimo.</p>}
      {aqui ? (loja.mesas ? (
        <Campo rotulo="Sua mesa" dica="A loja leva até você.">
          {(id) => (
            <select id={id} value={mesa} onChange={(e) => setMesa(e.target.value)} required>
              <option value="" disabled>Escolha o número</option>
              {Array.from({ length: loja.mesas! }, (_, i) => <option key={i} value={i + 1}>Mesa {i + 1}</option>)}
            </select>
          )}
        </Campo>
      ) : (
        <div className="endereco"><Utensils aria-hidden /><div><b>Comer no local</b><span>A loja chama pelo seu nome</span></div></div>
      )) : retirada ? (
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
              <button type="button" className="ligacao" onClick={() => setMarcando({ destino: comPino(escolhido), contato: null, seguir: null })}>
                <MapPin aria-hidden /> {comPino(escolhido).leva ? "Ver no mapa" : "Marcar no mapa"}
              </button>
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
      {loja.agenda && loja.aberta && !aqui && (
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
      {!aqui && <div><dt>{retirada ? "Retirada" : "Entrega"}</dt><dd>{taxa === null ? `Escolha ${atual ? "o bairro" : "a cidade"}` : taxa ? reais(taxa) : "Grátis"}</dd></div>}
      <div><dt>Total</dt><dd>{reais(total)}</dd></div>
    </dl>
  );
  const naoPode = falta > 0 || !podePedir(loja) || Boolean(cupom && !desconto);
  const pagar = (
    <>
      <Escolha rotulo="Forma de pagamento" valor={pagamento} aoMudar={setPagamento} opcoes={[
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
  const troco = revisao?.troco;

  return (
    <Janela titulo={finalizando ? "Seu pedido" : "Sua sacola"} aoFechar={aoFechar}
      aoVoltar={finalizando ? () => {
        if (etapas.current?.voltar()) return true;
        if (!props.direto) setFinalizando(false);
        return !props.direto;
      } : undefined}>
      <div ref={corpo} className="parte" hidden={finalizando}>
        {!props.direto && (
          <ItensDaSacola loja={loja} itens={itens} mudarItens={props.mudarItens} aoContinuar={() => { setOferta(oQueOferecer()); setAbriu(true); setFinalizando(true); }}>
            <button className="botao texto" onClick={aoFechar}>Adicionar mais itens</button>
          </ItensDaSacola>
        )}
      </div>
      <div className="parte" hidden={!finalizando}>
        {abriu && (
          <Formulario controle={etapas} erro={revisao ? "" : erro} aoEnviar={revisar}
            etapas={[
              { chave: "receber", titulo: loja.retirada || presente ? "Como quer receber?" : escolhido ? "Entregar aqui?" : "Onde entregar?", conteudo: receber, aoAvancar: avancar },
              { chave: "pagar", titulo: "Como vai pagar?", conteudo: pagar },
            ]}
            final={(
              <button className="botao principal" disabled={naoPode}>
                Revisar pedido {taxa !== null && <b>{reais(total)}</b>}
              </button>
            )} />
        )}
      </div>
      {oferta.length > 0 && (
        <OferecerMais titulo={loja.oferta!.titulo} produtos={oferta} itens={itens} mudarItens={props.mudarItens}
          aoSeguir={() => { jaOfereceu.add(slug); setOferta([]); }} />
      )}
      {trocando && <TrocarEndereco loja={daqui} atual={escolhido?.id} aoEscolher={escolher} aoFechar={() => setTrocando(false)} />}
      {marcando && (
        <PinoDoEndereco endereco={marcando.destino} aoFechar={() => setMarcando(null)}
          aoMarcar={(e) => {
            setPino(e);
            if (marcando.contato) guardar(marcando.contato, e);
            setMarcando(null);
            marcando.seguir?.();
          }}
          aoPular={marcando.seguir ? () => { dispensarPino(marcando.destino); setMarcando(null); marcando.seguir!(); } : undefined} />
      )}
      {revisao && (
        <ConferirPedido loja={loja} noLocal={aqui ? { mesa: Number(mesa) || null } : null} destino={revisao.destino} longe={revisao.longe} quantos={itens.reduce((soma, i) => soma + i.quantidade, 0)}
          cidade={atual?.cidade} variasCidades={cidades.length > 1}
          marcado={marcar ? marcado(`${dia}T${hora}`) : null}
          previsao={loja.tempo ? `${loja.tempo.de} a ${loja.tempo.ate} min` : null}
          cupom={cupom && desconto ? { codigo: cupom.codigo, desconto } : null}
          pagamento={{
            forma: pagamento,
            texto: pagamento === "pix" ? (pagaAgora ? "Pix, agora" : "Pix, quando a loja aceitar")
              : pagamento === "credito" ? "Crédito, cobrado só se a loja aceitar"
              : pagamento === "cartao" ? "Cartão" : troco ? `Dinheiro, troco para ${reais(troco)}` : "Dinheiro, sem troco",
          }}
          total={total} erro={erro} ocupado={ocupado} bloqueado={naoPode} pagaAgora={pagaAgora && !loja.demonstracao}
          aoTrocarPara={escolher}
          aoTrocar={() => { setRevisao(null); etapas.current!.irPara("receber"); if (escolhido) setTrocando(true); }}
          aoAlterar={() => { setRevisao(null); setErro(""); etapas.current!.irPara("receber"); }}
          aoConfirmar={() => void enviar(revisao)}
          aoFechar={() => { setRevisao(null); setErro(""); }} />
      )}
    </Janela>
  );
}

/** Leu o QR Code, e a loja está aberta e aceita quem come lá. */
export const estaNaLoja = (loja: Cardapio) => (loja.no_local && loja.aberta ? lerNoLocal(loja.slug) : null);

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
  const presente = estaNaLoja(loja);
  const falta = presente ? 0 : loja.minimo_centavos - subtotal;
  const taxa = presente ? null : taxaProvavel(loja);
  return (
    <>
      <ListaDeItens produtos={loja.produtos} itens={itens} mudarItens={props.mudarItens} />
      <dl className="contas">
        {presente ? <div><dt>Total</dt><dd>{reais(subtotal)}</dd></div> : taxa ? (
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
