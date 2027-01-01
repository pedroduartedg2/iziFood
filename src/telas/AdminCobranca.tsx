import { ChevronRight } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { BotaoAcao, Campo, Janela, Vazio } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { CampoDinheiro, Escolha } from "../componentes/Campos";
import { dataCompleta, dia, linkWhatsApp, paraCentavos, reais } from "../lib/formato";
import { chamarPix } from "../lib/mercadoPago";
import { normalizarChave, type TipoChave, tipoDaChave } from "../lib/pix";
import { chamar } from "../lib/supabase";
import type { Fatura, Precos, ResumoAnual } from "../lib/tipos";
import { contaDaFatura, descreverPrecos, nomeDaFatura, situacaoAnual, situacaoFatura, venceEm } from "./Plano";

/** cartao_em: a renovação automática cobra sozinha neste dia. */
type FaturaDaLoja = Fatura & { nome: string; telefone: string; cartao_em: string | null };

interface LojaNoAnual { id: string; nome: string; anual: ResumoAnual }

interface Dados extends Precos {
  anual_centavos: number;
  anuais: LojaNoAnual[];
  dias_gratis: number;
  dia_vencimento: number;
  tolerancia_dias: number;
  chave_pix: string | null;
  recebedor: string | null;
  cidade: string | null;
  recebido_centavos: number;
  mes_comissao_centavos: number;
  faturas: FaturaDaLoja[];
}

/** "7,5" vira 750. */
function paraBps(texto: string) {
  const valor = Number(texto.replace("%", "").replace(",", ".").trim() || "0");
  if (!(valor >= 0 && valor <= 50)) throw new Error("A comissão precisa ficar entre 0 e 50%.");
  return Math.round(valor * 100);
}

function lerPrecos(dados: FormData) {
  const mensalidade = paraCentavos(String(dados.get("mensalidade")).trim() || "0");
  if (mensalidade === null) throw new Error("Digite a mensalidade, por exemplo 49,00. Se não cobrar, use 0.");
  return { p_mensalidade_centavos: mensalidade, p_comissao_bps: paraBps(String(dados.get("comissao"))) };
}

const CamposPreco = ({ atual }: { atual: Precos }) => (
  <div className="lado-a-lado junto">
    <Campo rotulo="Comissão (%)">
      {(id) => <input id={id} name="comissao" inputMode="decimal" autoComplete="off" required
        defaultValue={String(atual.comissao_bps / 100).replace(".", ",")} />}
    </Campo>
    <CampoDinheiro rotulo="Mensalidade" nome="mensalidade" inicial={atual.mensalidade_centavos} />
  </div>
);

export function Cobranca() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [editando, setEditando] = useState(false);
  const [anual, setAnual] = useState<LojaNoAnual | null>(null);
  const [automatico, setAutomatico] = useState(false);
  useEffect(() => {
    chamarPix<{ faturas?: boolean }>({ acao: "estado" }).then((r) => setAutomatico(Boolean(r.faturas)), () => {});
  }, []);

  const carregar = useCallback(async () => {
    await chamar<Dados>("admin_cobranca").then(setDados, (e: Error) => setErro(e.message));
  }, []);
  useEffect(() => void carregar(), [carregar]);

  const decidir = (f: FaturaDaLoja, p_paga: boolean) => async () => {
    setErro("");
    await chamar("admin_decidir_fatura", { p_id: f.id, p_paga }).catch((e: Error) => setErro(e.message));
    await carregar();
  };

  if (!dados) return erro ? <Vazio titulo={erro} /> : <Esqueleto />;
  const abertas = dados.faturas.filter((f) => !f.paga_em);
  const pagas = dados.faturas.filter((f) => f.paga_em);
  const cobra = Boolean(dados.comissao_bps || dados.mensalidade_centavos);

  return (
    <>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {cobra && !dados.chave_pix && !automatico && (
        <p className="faixa">Coloque sua chave Pix nas regras, para as lojas conseguirem pagar.</p>
      )}
      <div className="numeros">
        <div><span>Comissão do mês</span><b>{reais(dados.mes_comissao_centavos)}</b></div>
        <div><span>A receber</span><b>{reais(abertas.reduce((s, f) => s + f.total_centavos, 0))}</b></div>
      </div>

      <section className="cartao largo">
        <h2>Regras de cobrança</h2>
        <p>
          {cobra
            ? `As lojas pagam ${descreverPrecos(dados)}. Loja nova tem ${dados.dias_gratis} dias grátis. `
              + `A fatura vence todo dia ${dados.dia_vencimento}.`
              + (dados.anual_centavos ? ` O plano anual custa ${reais(dados.anual_centavos)}.` : "")
            : "Hoje as lojas usam de graça. Defina a comissão, a mensalidade ou as duas."}
        </p>
        {cobra && automatico && <p>O Pix da fatura cai na sua conta do Mercado Pago, e ela fica paga sozinha.</p>}
        <button className={`botao ${cobra ? "secundario" : "principal"}`} onClick={() => setEditando(true)}>
          {cobra ? "Mudar regras" : "Definir preços"}
        </button>
      </section>

      <h2>Faturas abertas</h2>
      {abertas.length ? (
        <div className="cartoes">
          {abertas.map((f) => (
            <article key={f.id} className={f.informada_em ? "cartao novo" : "cartao"}>
              <header>
                <div><strong>{f.nome}</strong><small>{nomeDaFatura(f)}</small></div>
                <div className="taxa"><b>{reais(f.total_centavos)}</b></div>
              </header>
              <p className={f.vencida || f.informada_em ? "cobranca cobrar" : "cobranca"}>
                {f.informada_em ? "A loja avisou que pagou" : f.cartao_em ? `O cartão da loja paga sozinho em ${dia(f.cartao_em)}` : situacaoFatura(f)}
              </p>
              <p>{contaDaFatura(f)}</p>
              <div className="acoes">
                <BotaoAcao classe={f.informada_em ? "principal" : "secundario"} acao={decidir(f, true)}>Recebi o Pix</BotaoAcao>
                {f.informada_em && <BotaoAcao classe="texto" acao={decidir(f, false)}>Não caiu</BotaoAcao>}
                {!f.informada_em && (
                  <a className="botao texto" href={linkWhatsApp(f.telefone)} target="_blank" rel="noreferrer">Falar com a loja</a>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : <Vazio titulo="Nenhuma fatura aberta">As faturas fecham sozinhas no dia 1º, com o que a loja vendeu no mês anterior. O dono recebe aviso ao fechar, 3 dias antes e no dia do vencimento.</Vazio>}

      {dados.anuais.length > 0 && (
        <>
          <h2>Planos anuais</h2>
          <ul className="linhas">
            {dados.anuais.map((l) => (
              <li key={l.id}>
                <button className="linha" onClick={() => setAnual(l)}>
                  <div>
                    <b>{l.nome}</b>
                    <small className={l.anual.dias! <= 30 ? "erro" : undefined}>
                      {l.anual.dias! <= 30 ? `O plano ${venceEm(l.anual.dias!)}` : `Até ${dataCompleta(l.anual.ate!)}`}
                    </small>
                  </div>
                  <ChevronRight />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {pagas.length > 0 && (
        <>
          <h2>Pagas</h2>
          <ul className="linhas">
            {pagas.map((f) => (
              <li key={f.id} className="linha">
                <div><b>{f.nome}</b><small>{nomeDaFatura(f)}</small></div>
                <b>{reais(f.total_centavos)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
      {anual && <JanelaAnual loja={anual} aoFechar={() => setAnual(null)} aoSalvar={async () => {
        setAnual(null);
        await carregar();
      }} />}
      {editando && <JanelaRegras dados={dados} aoFechar={() => setEditando(false)} aoSalvar={async () => {
        setEditando(false);
        await carregar();
      }} />}
    </>
  );
}

function JanelaRegras({ dados, aoFechar, aoSalvar }: { dados: Dados; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [tipo, setTipo] = useState<TipoChave>(dados.chave_pix ? tipoDaChave(dados.chave_pix) : "documento");

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const texto = (nome: string) => String(form.get(nome) ?? "").trim();
    setErro("");
    setOcupado(true);
    try {
      const chave = texto("chave") ? normalizarChave(tipo, texto("chave")) : "";
      if (chave === null) throw new Error("Essa chave Pix não parece certa. Confira o tipo e os números.");
      await chamar("admin_salvar_cobranca", {
        ...lerPrecos(form),
        p_dias_gratis: Number(texto("gratis")),
        p_dia_vencimento: Number(texto("vencimento")),
        p_tolerancia_dias: Number(texto("tolerancia")),
        p_chave_pix: chave,
        p_recebedor: texto("recebedor"),
        p_cidade: texto("cidade"),
        p_anual_centavos: paraCentavos(texto("anual")) ?? 0,
      });
      await aoSalvar();
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }
  const numero = (rotulo: string, nome: string, valor: number, min: number, max: number, dica?: string) => (
    <Campo rotulo={rotulo} dica={dica}>
      {(id) => <input id={id} name={nome} type="number" inputMode="numeric" min={min} max={max} defaultValue={valor} required />}
    </Campo>
  );

  return (
    <Janela titulo="Regras de cobrança" aoFechar={aoFechar}>
      <form onSubmit={salvar}>
        <CamposPreco atual={dados} />
        <small>
          A comissão é sobre os produtos dos pedidos entregues que vieram da lista do iziFood. Mudança de comissão vale a partir de agora, e de
          mensalidade, a partir do próximo mês. As lojas são avisadas.
        </small>
        <CampoDinheiro rotulo="Plano anual, 12 meses de uma vez" nome="anual" inicial={dados.anual_centavos}
          dica="A loja pode escolher em Plano e faturas. Use 0 para não oferecer." />
        {numero("Dias grátis para loja nova", "gratis", dados.dias_gratis, 0, 365)}
        <div className="lado-a-lado junto">
          {numero("Dia do vencimento", "vencimento", dados.dia_vencimento, 1, 28)}
          {numero("Dias de tolerância", "tolerancia", dados.tolerancia_dias, 0, 60)}
        </div>
        <small>Depois da tolerância, o catálogo da loja fecha sozinho até ela pagar.</small>
        <Escolha rotulo="Sua chave Pix, para quando o Pix automático não estiver no ar" valor={tipo} aoMudar={setTipo}
          opcoes={[["documento", "CPF ou CNPJ"], ["celular", "Celular"], ["email", "E-mail"], ["aleatoria", "Aleatória"]]} />
        <input name="chave" aria-label="Chave Pix" autoComplete="off" defaultValue={dados.chave_pix ?? ""} />
        <div className="lado-a-lado">
          <Campo rotulo="Nome de quem recebe">
            {(id) => <input id={id} name="recebedor" maxLength={80} defaultValue={dados.recebedor ?? ""} />}
          </Campo>
          <Campo rotulo="Cidade">
            {(id) => <input id={id} name="cidade" maxLength={80} defaultValue={dados.cidade ?? ""} />}
          </Campo>
        </div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="botao principal" disabled={ocupado}>Salvar regras</button>
      </form>
    </Janela>
  );
}

export function JanelaPreco(props: {
  loja: Precos & { id: string; nome: string; preco_proprio: boolean };
  aoFechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const { loja } = props;
  const [erro, setErro] = useState("");
  const salvar = async (precos: { p_mensalidade_centavos: number | null; p_comissao_bps: number | null }) => {
    await chamar("admin_preco_loja", { p_empresa_id: loja.id, ...precos });
    await props.aoSalvar();
  };
  return (
    <Janela espacada titulo={`Preço para ${loja.nome}`} aoFechar={props.aoFechar}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        try {
          await salvar(lerPrecos(new FormData(e.currentTarget)));
        } catch (falha) {
          setErro((falha as Error).message);
        }
      }}>
        <p>Vale só para esta loja. Ela recebe um aviso.</p>
        <CamposPreco atual={loja} />
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <button className="botao principal">Salvar preço</button>
          {loja.preco_proprio && (
            <BotaoAcao classe="texto" acao={() => salvar({ p_mensalidade_centavos: null, p_comissao_bps: null })
              .catch((e: Error) => setErro(e.message))}>
              Voltar ao preço padrão
            </BotaoAcao>
          )}
        </div>
      </form>
    </Janela>
  );
}

/** Último dia dos 12 meses que começam em `de`, como o banco calcula. */
function fimDoAnual(de: string) {
  const [ano, mes, dia] = de.split("-").map(Number);
  if (!ano || !mes || !dia) return null;
  const fim = new Date(Date.UTC(ano + 1, mes - 1, dia));
  if (fim.getUTCMonth() !== mes - 1) fim.setUTCDate(0); // 29 de fevereiro
  fim.setUTCDate(fim.getUTCDate() - 1);
  return fim.toISOString().slice(0, 10);
}

/** Para quem pagou por fora do app. A loja que paga pelo app entra sozinha. */
export function JanelaAnual(props: { loja: LojaNoAnual; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const { loja } = props;
  const { anual } = loja;
  const [erro, setErro] = useState("");
  const [de, setDe] = useState(anual.comeca);
  const [ocupado, setOcupado] = useState(false);
  const [encerrando, setEncerrando] = useState(false);
  const fim = fimDoAnual(de);

  async function enviar(e: FormEvent<HTMLFormElement>, funcao: string, campos: (texto: (nome: string) => number | null) => Record<string, unknown>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setErro("");
    setOcupado(true);
    try {
      await chamar(funcao, { p_empresa_id: loja.id, ...campos((nome) => paraCentavos(String(form.get(nome) ?? ""))) });
      await props.aoSalvar();
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }
  const falhou = erro && <p className="erro" role="alert">{erro}</p>;

  if (encerrando) return (
    <Janela espacada titulo={`Encerrar o anual de ${loja.nome}?`} aoFechar={props.aoFechar}>
      <form onSubmit={(e) => void enviar(e, "admin_encerrar_anual", (valor) => ({ p_devolvido_centavos: valor("devolvido") ?? 0 }))}>
        <p>
          {anual.dias! < 0 ? "A loja volta a receber pedidos e a pagar por mês, a partir do próximo mês."
            : "O plano termina hoje, e a loja passa a pagar por mês a partir do próximo mês. Se houver uma renovação paga que ainda não começou, só ela é cancelada."}
        </p>
        <CampoDinheiro rotulo="Quanto você devolveu" nome="devolvido" inicial={0}
          dica={`A loja pagou ${reais(anual.pago_centavos ?? 0)}. O app não devolve o dinheiro: isto só acerta o total recebido.`} />
        {falhou}
        <div className="acoes">
          <button className="botao principal" disabled={ocupado}>Encerrar plano anual</button>
          <button type="button" className="botao texto" onClick={() => { setErro(""); setEncerrando(false); }}>Voltar</button>
        </div>
      </form>
    </Janela>
  );

  return (
    <Janela espacada titulo={`Plano anual de ${loja.nome}`} aoFechar={props.aoFechar}>
      <form onSubmit={(e) => void enviar(e, "admin_salvar_anual", (valor) => ({
        p_de: de, p_centavos: valor("recebido"), p_renovacao_centavos: valor("renovacao"),
      }))}>
        <p>
          {anual.ate ? `${situacaoAnual(anual)}. Se ela já pagou a renovação para você, registre aqui.`
            : "Registre aqui os 12 meses que a loja já pagou para você. Ela não paga mensalidade nesse tempo."}
        </p>
        <Campo rotulo="Começa em" dica={fim ? `Vale até ${dataCompleta(fim)}.` : undefined}>
          {(id) => <input id={id} type="date" value={de} onChange={(e) => setDe(e.target.value)} required />}
        </Campo>
        <div className="lado-a-lado junto">
          <CampoDinheiro rotulo="Valor recebido" nome="recebido" inicial={anual.valor_centavos} />
          <CampoDinheiro rotulo="Valor da renovação" nome="renovacao" inicial={anual.valor_centavos} />
        </div>
        <small>
          A loja recebe a confirmação agora e avisos por e-mail e no celular 30, 15, 7, 3 e 1 dia antes de vencer. Sem renovar, ela para de
          receber pedidos, e os avisos continuam. Ela renova com Pix em Plano e faturas, ou sozinha, se cadastrar um cartão.
        </small>
        {falhou}
        <div className="acoes">
          <button className="botao principal" disabled={ocupado}>{anual.ate ? "Registrar renovação" : "Registrar plano anual"}</button>
          {anual.ate && <button type="button" className="botao texto" onClick={() => { setErro(""); setEncerrando(true); }}>Encerrar plano</button>}
        </div>
      </form>
    </Janela>
  );
}
