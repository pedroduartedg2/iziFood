import {
  Camera, ChevronRight, Copy, Download, Globe, Link2, Mail, Megaphone, MessageCircle, Music2, Pencil, Play, Plus, QrCode as IconeQr, Search, Share2, ShoppingBag,
  Sparkles, ThumbsUp, Users,
} from "lucide-react";
import { type ComponentType, useCallback, useEffect, useState } from "react";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { CampoDinheiro, Escolha } from "../componentes/Campos";
import { Esqueleto } from "../componentes/Esqueleto";
import { Formulario } from "../componentes/Formulario";
import { baixarCartaz } from "../lib/cartaz";
import { dia, paraCentavos, reais } from "../lib/formato";
import { chamar } from "../lib/supabase";
import type { Loja } from "../lib/tipos";
import { linkDaLoja } from "../lib/useCatalogo";
import { QrCode } from "./cliente/PagarPix";
import type { Mostrar } from "./MeuCatalogo";
import { PorDia } from "./Vendas";

interface Soma {
  visitas: number;
  pedidos: number;
  total: number;
}
interface DaFonte extends Soma {
  fonte: string;
  pago: boolean;
}
export interface ResumoCampanhas extends Soma {
  slug: string;
  de_campanha: { total: number; pedidos: number; novos: number };
  sem_origem: number;
  origens: (DaFonte & { novos: number })[];
  campanhas: (Soma & { chave: string; nome: string; da_loja: boolean; novos: number; fontes: string[] })[];
}
export interface CampanhaInteira extends Soma {
  chave: string;
  nome: string;
  gasto: number | null;
  desde: string;
  novos: number;
  fontes: DaFonte[];
  anuncios: (Soma & { nome: string })[];
  termos: { nome: string; pedidos: number; total: number }[];
  itens: { nome: string; quantidade: number }[];
  dias: { dia: string; total: number; pedidos: number }[];
}

const FONTES: Record<string, readonly [nome: string, icone: ComponentType<{ "aria-hidden"?: boolean }>]> = {
  instagram: ["Instagram", Camera], facebook: ["Facebook", ThumbsUp], whatsapp: ["WhatsApp", MessageCircle], google: ["Google", Search],
  tiktok: ["TikTok", Music2], youtube: ["YouTube", Play], email: ["E-mail", Mail], panfleto: ["Panfleto", IconeQr], izifood: ["Lista de lojas do iziFood", ShoppingBag],
  direto: ["Link direto", Link2], mesa: ["QR Code no local", IconeQr], outros: ["Outros lugares", Globe], bing: ["Bing", Search], x: ["X", Globe], telegram: ["Telegram", MessageCircle],
  linktree: ["Linktree", Link2], link: ["Link da campanha", Link2],
};
const nomeDaFonte = (fonte: string, pago = false) => {
  const nome = FONTES[fonte]?.[0] ?? (fonte.includes(".") ? fonte : (fonte[0] ?? "").toUpperCase() + fonte.slice(1).replaceAll("-", " "));
  return pago ? `Anúncio: ${nome}` : nome;
};
function IconeDaFonte({ fonte, pago }: { fonte: string; pago?: boolean }) {
  const Icone = pago ? Megaphone : FONTES[fonte]?.[1] ?? Globe;
  return <span className="fonte" aria-hidden><Icone /></span>;
}
/** O nome que veio num link feito fora daqui: "natal-2026" vira "Natal 2026". */
const nomeBonito = (c: { nome: string; da_loja?: boolean }) => (/\s/.test(c.nome) || c.da_loja ? c.nome
  : (c.nome[0] ?? "").toUpperCase() + c.nome.slice(1).replace(/[-_+]+/g, " "));

const pedidos = (n: number) => (n === 1 ? "1 pedido" : `${n} pedidos`);
const visitas = (n: number) => (n === 1 ? "1 visita" : `${n} visitas`);
const clientesNovos = (n: number) => (n === 1 ? "1 cliente novo" : `${n} clientes novos`);
const inteiro = (parte: number, todo: number) => (todo ? Math.round((parte / todo) * 100) : 0);

const PERIODOS = [["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"]] as const;
type Periodo = (typeof PERIODOS)[number][0];

/** Uma frase só, a que mais ajuda a decidir agora. */
function conselho({ campanhas, origens, pedidos: todos }: ResumoCampanhas): string | null {
  const parada = campanhas.filter((c) => c.visitas >= 30 && !c.pedidos).sort((a, b) => b.visitas - a.visitas)[0];
  if (parada) return `${visitas(parada.visitas)} em ${nomeBonito(parada)} e nenhum pedido. Confira se o link abre na oferta certa e se a loja estava aberta.`;
  const boas = campanhas.filter((c) => c.pedidos >= 3 && c.visitas >= c.pedidos);
  const melhor = boas.sort((a, b) => b.pedidos / b.visitas - a.pedidos / a.visitas)[0];
  if (melhor && boas.length > 1) return `${nomeBonito(melhor)} é a que mais vira pedido: ${inteiro(melhor.pedidos, melhor.visitas)} a cada 100 visitas. Vale repetir.`;
  const fonte = origens[0];
  if (fonte && todos >= 5 && fonte.pedidos * 2 > todos && fonte.fonte !== "direto") return `Mais da metade dos pedidos vem de um lugar só: ${nomeDaFonte(fonte.fonte, fonte.pago)}.`;
  return null;
}

/** De onde vêm os pedidos feitos pelo cardápio, e quanto cada campanha vendeu. */
export function Campanhas({ empresa, loja, nome, versao, mostrar }: { empresa: string; loja: Loja | null | undefined; nome: string; versao: string; mostrar: Mostrar }) {
  const [periodo, setPeriodo] = useState<Periodo>("30");
  const [visto, setVisto] = useState<{ de: string; dados: ResumoCampanhas } | null>(null);
  const [erro, setErro] = useState("");
  const [aberta, setAberta] = useState<{ chave: string; nome: string } | null>(null);
  /** null: fechada. Sem chave: vai criar a campanha antes. */
  const [link, setLink] = useState<{ chave?: string; nome?: string } | null>(null);
  const de = `${empresa} ${periodo}`;

  const buscar = useCallback(() => chamar<ResumoCampanhas>("campanhas_da_loja", { p_empresa_id: empresa, p_dias: Number(periodo) })
    .then((dados) => { setVisto({ de: `${empresa} ${periodo}`, dados }); setErro(""); }, (e: Error) => setErro(e.message)), [empresa, periodo]);
  useEffect(() => void buscar(), [buscar, versao]);

  const dados = visto?.de === de ? visto.dados : null;
  const dica = dados && conselho(dados);
  const maior = dados ? Math.max(1, ...dados.origens.map((o) => o.total)) : 1;
  const criar = <button className="botao principal" disabled={!loja} onClick={() => setLink({})}><Plus aria-hidden /> Criar campanha</button>;

  return (
    <section className="vendas campanhas" aria-label="Campanhas">
      <Escolha rotulo="De onde vêm os pedidos" valor={periodo} aoMudar={setPeriodo} opcoes={PERIODOS} />
      {loja === null && <p className="faixa"><span>Crie o catálogo da loja para divulgar o link e acompanhar as campanhas.</span></p>}
      {erro ? <p className="erro" role="alert">{erro}</p> : !dados ? <Esqueleto como="resumo" /> : (
        <div className="duas">
          <div className="grupo">
            <div className="resumo" role="status">
              <span>Vendido com campanhas</span>
              <b>{reais(dados.de_campanha.total)}</b>
              <small>
                {dados.de_campanha.pedidos
                  ? `${pedidos(dados.de_campanha.pedidos)}, ${inteiro(dados.de_campanha.total, dados.total)}% do que saiu pelo cardápio`
                  : "Nenhum pedido de campanha neste período"}
              </small>
              {dados.de_campanha.novos > 0 && <small>{dados.de_campanha.novos === 1 ? "Trouxe" : "Trouxeram"} {clientesNovos(dados.de_campanha.novos)}</small>}
            </div>
            {criar}
            {dica && <p className="faixa dica-campanha"><Sparkles aria-hidden /><span>{dica}</span></p>}
            {dados.campanhas.length > 0 ? (
              <>
                <h2>Suas campanhas</h2>
                <ul className="lista-campanhas">
                  {dados.campanhas.map((c) => (
                    <li key={c.chave}>
                      <button onClick={() => setAberta({ chave: c.chave, nome: nomeBonito(c) })}>
                        <span className="nome">
                          <b>{nomeBonito(c)}</b>
                          <small>{c.visitas || c.pedidos ? `${visitas(c.visitas)}, ${pedidos(c.pedidos)}` : "Esperando a primeira visita"}</small>
                          {c.fontes.length > 0 && <small>{c.fontes.slice(0, 3).map((f) => nomeDaFonte(f)).join(", ")}{c.fontes.length > 3 && ` e mais ${c.fontes.length - 3}`}</small>}
                        </span>
                        <span className="valor"><b>{reais(c.total)}</b>{c.novos > 0 && <small>{clientesNovos(c.novos)}</small>}</span>
                        <ChevronRight aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="cartao">
                <h2>Como funciona</h2>
                <ol className="passos-campanha">
                  <li>Crie uma campanha, por exemplo Terça em dobro.</li>
                  <li>Pegue um link para cada lugar: Instagram, WhatsApp, anúncio ou panfleto.</li>
                  <li>Veja aqui quantas pessoas abriram, quantas pediram e quanto você vendeu.</li>
                </ol>
              </div>
            )}
          </div>
          <div className="grupo">
            {dados.origens.length > 0 && (
              <div className="cartao">
                <h2>De onde vieram</h2>
                <ul className="ranking origens">
                  {dados.origens.map((o) => (
                    <li key={o.fonte + String(o.pago)}>
                      <IconeDaFonte fonte={o.fonte} pago={o.pago} />
                      <span>{nomeDaFonte(o.fonte, o.pago)}<small>{visitas(o.visitas)}, {pedidos(o.pedidos)}</small></span>
                      <b>{reais(o.total)}</b>
                      {o.total > 0 && <i style={{ width: `${(o.total / maior) * 100}%` }} />}
                    </li>
                  ))}
                </ul>
                {dados.sem_origem > 0 && <small>{dados.sem_origem === 1 ? "1 pedido não tem" : `${dados.sem_origem} pedidos não têm`} a origem anotada.</small>}
              </div>
            )}
            <small>
              Conta o que foi pedido pelo cardápio e entregue. Quem clica numa campanha e pede em até 7 dias, no mesmo aparelho, ainda conta para ela.
              Link direto é quem abriu o endereço sem passar por nenhum link marcado. O WhatsApp quase sempre cai aí, a não ser que você use um link de campanha.
            </small>
          </div>
        </div>
      )}
      {aberta && loja && (
        <JanelaCampanha key={aberta.chave} empresa={empresa} chave={aberta.chave} nome={aberta.nome} mostrar={mostrar} aoFechar={() => setAberta(null)} aoMudar={buscar}
          aoPegarLink={(c) => { setAberta(null); setLink(c); }} />
      )}
      {link && loja && <JanelaLink empresa={empresa} loja={loja} nomeDaLoja={nome} campanha={link} mostrar={mostrar} aoFechar={() => setLink(null)} aoCriar={buscar} />}
    </section>
  );
}

function JanelaCampanha({ empresa, chave, nome, mostrar, aoFechar, aoMudar, aoPegarLink }: {
  empresa: string;
  chave: string;
  nome: string;
  mostrar: Mostrar;
  aoFechar: () => void;
  aoMudar: () => Promise<void>;
  aoPegarLink: (campanha: { chave: string; nome: string }) => void;
}) {
  const [c, setC] = useState<CampanhaInteira | null>(null);
  const [erro, setErro] = useState("");
  const [parte, setParte] = useState<"ver" | "editar" | "tirar">("ver");
  const [ocupado, setOcupado] = useState(false);
  const buscar = useCallback(() => chamar<CampanhaInteira>("ver_campanha", { p_empresa_id: empresa, p_chave: chave }).then(setC, (e: Error) => setErro(e.message)), [empresa, chave]);
  useEffect(() => void buscar(), [buscar]);
  const titulo = c ? nomeBonito(c) : nome;

  async function salvar(dados: FormData) {
    const texto = String(dados.get("gasto") ?? "").trim();
    setOcupado(true);
    setErro("");
    try {
      await chamar("ajustar_campanha", { p_empresa_id: empresa, p_chave: chave, p_nome: String(dados.get("nome")), p_gasto_centavos: texto ? paraCentavos(texto) : null });
      await Promise.all([buscar(), aoMudar()]);
      setParte("ver");
    } catch (e) {
      setErro((e as Error).message);
    }
    setOcupado(false);
  }

  if (parte === "tirar") {
    return (
      <Janela espacada titulo={`Tirar ${titulo}?`} aoFechar={aoFechar}>
        <p>Ela sai da sua lista de campanhas. Os links já espalhados continuam abrindo a loja, e o que já vendeu continua na soma.</p>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <BotaoAcao classe="perigo" acao={async () => {
            try {
              await chamar("tirar_campanha", { p_empresa_id: empresa, p_chave: chave });
              await aoMudar();
              mostrar({ titulo: "Campanha fora da lista" });
              aoFechar();
            } catch (e) {
              setErro((e as Error).message);
            }
          }}>Tirar da lista</BotaoAcao>
          <button className="botao texto" onClick={() => setParte("ver")}>Voltar</button>
        </div>
      </Janela>
    );
  }
  if (parte === "editar" && c) {
    return (
      <Janela titulo="Editar campanha" aoFechar={aoFechar}>
        <Formulario erro={erro} ocupado={ocupado} botao="Salvar" aoVoltar={() => setParte("ver")} aoEnviar={salvar}>
          <Campo rotulo="Nome" dica="Muda só aqui. Os links já espalhados continuam valendo.">
            {(id) => <input id={id} name="nome" defaultValue={titulo} minLength={2} maxLength={60} required autoComplete="off" />}
          </Campo>
          <CampoDinheiro rotulo="Quanto você gastou nela? (opcional)" nome="gasto" obrigatorio={false} inicial={c.gasto ?? undefined}
            dica="Some anúncio, impressão e o que pagou para divulgar." />
        </Formulario>
      </Janela>
    );
  }
  const conta = c && c.visitas >= c.pedidos ? inteiro(c.pedidos, c.visitas) : 0;
  return (
    <Janela espacada titulo={titulo} aoFechar={aoFechar}>
      {erro ? <p className="erro" role="alert">{erro}</p> : !c ? <Esqueleto como="resumo" /> : (
        <div className="vendas campanha">
          <div className="resumo">
            <span>Vendido desde {dia(c.desde)}</span>
            <b>{reais(c.total)}</b>
            {c.gasto !== null && c.gasto > 0 && <small>{c.total ? `Cada R$ 1 gasto trouxe ${reais(Math.round((c.total / c.gasto) * 100))} em vendas` : `${reais(c.gasto)} gastos, sem venda ainda`}</small>}
          </div>
          <dl className="numeros-campanha">
            <div><dt>Visitas</dt><dd>{c.visitas}</dd></div>
            <div><dt>Pedidos</dt><dd>{c.pedidos}</dd></div>
            <div><dt>Clientes novos</dt><dd>{c.novos}</dd></div>
            <div><dt>Média por pedido</dt><dd>{c.pedidos ? reais(Math.round(c.total / c.pedidos)) : "–"}</dd></div>
          </dl>
          {conta > 0 && <p className="faixa"><Users aria-hidden /><span>A cada 100 visitas, <b>{conta} {conta === 1 ? "vira" : "viram"} pedido</b>.</span></p>}
          {c.gasto !== null && c.gasto > 0 && c.pedidos > 0
            ? <p className="faixa"><Megaphone aria-hidden /><span>Cada pedido custou <b>{reais(Math.round(c.gasto / c.pedidos))}</b> em divulgação.</span></p>
            : c.gasto === null && <button className="linha convite-gasto" onClick={() => setParte("editar")}>
              <Megaphone aria-hidden /><div><b>Gastou para divulgar?</b><small>Diga quanto e veja se valeu a pena</small></div><ChevronRight aria-hidden />
            </button>}
          {c.pedidos > 0 && <PorDia dias={c.dias} item="pedido" titulo="Últimos 14 dias" />}
          <Tabela titulo="Por lugar" linhas={c.fontes.map((f) => ({ ...f, nome: nomeDaFonte(f.fonte, f.pago) }))} />
          <Tabela titulo="Por post ou anúncio" linhas={c.anuncios} />
          <Tabela titulo="O que buscaram no Google" linhas={c.termos} />
          {c.itens.length > 0 && <div><h3>O que mais pediram</h3><p>{c.itens.map((i) => `${i.nome} (${i.quantidade})`).join(", ")}</p></div>}
          <div className="acoes">
            <button className="botao principal" onClick={() => aoPegarLink({ chave, nome: titulo })}><Link2 aria-hidden /> Pegar um link</button>
            <button className="botao secundario" onClick={() => setParte("editar")}><Pencil aria-hidden /> Editar nome e gasto</button>
            <button className="botao texto" onClick={() => setParte("tirar")}>Tirar da lista</button>
          </div>
        </div>
      )}
    </Janela>
  );
}

function Tabela({ titulo, linhas }: { titulo: string; linhas: { nome: string; visitas?: number; pedidos: number; total: number }[] }) {
  if (!linhas.length) return null;
  return (
    <div>
      <h3>{titulo}</h3>
      <ul className="por-lugar">
        {linhas.map((l) => (
          <li key={l.nome}>
            <span>{l.nome}<small>{l.visitas !== undefined && `${visitas(l.visitas)}, `}{pedidos(l.pedidos)}</small></span>
            <b>{reais(l.total)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

const LUGARES = {
  instagram: { nome: "Instagram", fonte: "instagram", meio: "social", dica: "Cole na bio ou no adesivo de link do story.", icone: Camera },
  whatsapp: { nome: "WhatsApp", fonte: "whatsapp", meio: "social", dica: "Mande nos grupos, no status ou na lista de transmissão.", icone: MessageCircle },
  anuncio: { nome: "Anúncio", fonte: "", meio: "anuncio", dica: "", icone: Megaphone },
  facebook: { nome: "Facebook", fonte: "facebook", meio: "social", dica: "Cole no post, no story ou no botão da página.", icone: ThumbsUp },
  google: { nome: "Google", fonte: "google", meio: "perfil", dica: "Coloque como link de pedido no Perfil da Empresa no Google.", icone: Search },
  tiktok: { nome: "TikTok", fonte: "tiktok", meio: "social", dica: "Cole na bio do perfil.", icone: Music2 },
  panfleto: { nome: "Panfleto", fonte: "panfleto", meio: "qr", dica: "Imprima o QR Code no panfleto, na mesa ou na embalagem.", icone: IconeQr },
  outro: { nome: "Outro", fonte: "", meio: "outro", dica: "", icone: Globe },
} as const;
type Lugar = keyof typeof LUGARES;

/** Os campos entre chaves são preenchidos pela Meta com o lugar e o nome de cada anúncio. */
const daMeta = (chave: string) => `utm_source={{site_source_name}}&utm_medium=anuncio&utm_campaign=${chave}&utm_content={{ad.name}}`;

function JanelaLink({ empresa, loja, nomeDaLoja, campanha, mostrar, aoFechar, aoCriar }: {
  empresa: string;
  loja: Loja;
  nomeDaLoja: string;
  campanha: { chave?: string; nome?: string };
  mostrar: Mostrar;
  aoFechar: () => void;
  aoCriar: () => Promise<void>;
}) {
  const [feita, setFeita] = useState(campanha.chave ? { chave: campanha.chave, nome: campanha.nome! } : null);
  const [lugar, setLugar] = useState<Lugar>("instagram");
  const [outro, setOutro] = useState("");
  const [detalhe, setDetalhe] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  if (!feita) {
    return (
      <Janela titulo="Nova campanha" aoFechar={aoFechar}>
        <Formulario erro={erro} ocupado={ocupado} botao="Continuar" aoEnviar={async (dados) => {
          const nome = String(dados.get("nome")).trim();
          setErro("");
          setOcupado(true);
          try {
            const chave = await chamar<string>("criar_campanha", { p_empresa_id: empresa, p_nome: nome });
            setFeita({ chave, nome });
            void aoCriar();
          } catch (e) {
            setErro((e as Error).message);
          }
          setOcupado(false);
        }}>
          <Campo rotulo="Como ela se chama?" dica="Use um nome por promoção ou ação. Depois você pega um link para cada lugar.">
            {(id) => <input id={id} name="nome" minLength={2} maxLength={60} required autoComplete="off" placeholder="Ex.: Terça em dobro" />}
          </Campo>
        </Formulario>
      </Janela>
    );
  }

  const l = LUGARES[lugar];
  const base = linkDaLoja(loja);
  const fonte = l.fonte || outro.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const partes = new URLSearchParams({ utm_source: fonte, utm_medium: l.meio, utm_campaign: feita.chave, ...(detalhe.trim() && { utm_content: detalhe.trim() }) });
  const link = `${base}?${partes}`;
  const copiar = async (texto: string, titulo: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      mostrar({ titulo });
    } catch {
      mostrar({ titulo: "Segure o dedo no texto para copiar" });
    }
  };
  const compartilhar = async () => {
    try {
      await navigator.share({ title: nomeDaLoja, url: link });
    } catch (e) {
      if ((e as Error).name !== "AbortError") await copiar(link, "Link copiado");
    }
  };

  return (
    <Janela titulo={feita.nome} aoFechar={aoFechar}>
      <div className="pegar-link">
        <Escolha rotulo="Onde você vai divulgar?" cartoes valor={lugar} aoMudar={(x) => { setLugar(x); setDetalhe(""); }}
          opcoes={(Object.keys(LUGARES) as Lugar[]).map((k) => { const { nome, icone: Icone } = LUGARES[k]; return [k, <><Icone aria-hidden />{nome}</>] as const; })} />
        {lugar === "anuncio" ? (
          <>
            <p>No gerenciador de anúncios da Meta, use o link da loja como site do anúncio e cole o código em <b>Parâmetros de URL</b>. Cada anúncio aparece separado aqui, com o nome dele.</p>
            <div className="para-copiar"><small>Site do anúncio</small><span className="copiavel">{base}</span>
              <button type="button" className="botao secundario pequeno" onClick={() => void copiar(base, "Link copiado")}><Copy aria-hidden /> Copiar</button></div>
            <div className="para-copiar"><small>Parâmetros de URL</small><span className="copiavel">{daMeta(feita.chave)}</span>
              <button type="button" className="botao secundario pequeno" onClick={() => void copiar(daMeta(feita.chave), "Código copiado")}><Copy aria-hidden /> Copiar</button></div>
          </>
        ) : (
          <>
            {lugar === "outro" && (
              <Campo rotulo="Qual lugar?">
                {(id) => <input id={id} value={outro} onChange={(e) => setOutro(e.target.value)} maxLength={40} autoComplete="off" placeholder="Ex.: Rádio, Influenciadora Ana" />}
              </Campo>
            )}
            <Campo rotulo="Qual post ou local? (opcional)" dica="Para comparar um com o outro dentro da campanha.">
              {(id) => <input id={id} value={detalhe} onChange={(e) => setDetalhe(e.target.value)} maxLength={60} autoComplete="off"
                placeholder={lugar === "panfleto" ? "Ex.: Centro" : "Ex.: Story de sexta"} />}
            </Campo>
            {fonte ? (
              <>
                {lugar === "panfleto" && <QrCode texto={link} />}
                <div className="para-copiar"><small>{l.dica || "Seu link"}</small><span className="copiavel">{link}</span></div>
                <div className="acoes">
                  {lugar === "panfleto" && <button type="button" className="botao principal" onClick={() => baixarCartaz(link, nomeDaLoja, loja.cor, feita.chave)}><Download aria-hidden /> Baixar para imprimir</button>}
                  <button type="button" className={`botao ${lugar === "panfleto" ? "secundario" : "principal"}`} onClick={() => void copiar(link, "Link copiado")}><Copy aria-hidden /> Copiar link</button>
                  {"share" in navigator && <button type="button" className="botao texto" onClick={() => void compartilhar()}><Share2 aria-hidden /> Enviar</button>}
                </div>
              </>
            ) : <p className="observacao">Escreva o lugar para o link aparecer.</p>}
          </>
        )}
      </div>
    </Janela>
  );
}
