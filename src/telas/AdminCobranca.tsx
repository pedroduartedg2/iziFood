import { type FormEvent, useCallback, useEffect, useState } from "react";
import { BotaoAcao, Campo, Janela, Vazio } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { CampoDinheiro, Escolha } from "../componentes/Campos";
import { linkWhatsApp, nomeDoMes, paraCentavos, reais } from "../lib/formato";
import { chamarPix } from "../lib/mercadoPago";
import { normalizarChave, type TipoChave, tipoDaChave } from "../lib/pix";
import { chamar } from "../lib/supabase";
import type { Fatura, Precos } from "../lib/tipos";
import { contaDaFatura, descreverPrecos, situacaoFatura } from "./Plano";

type FaturaDaLoja = Fatura & { nome: string; telefone: string };

interface Dados extends Precos {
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
                <div><strong>{f.nome}</strong><small>{nomeDoMes(f.mes)}</small></div>
                <div className="taxa"><b>{reais(f.total_centavos)}</b></div>
              </header>
              <p className={f.vencida || f.informada_em ? "cobranca cobrar" : "cobranca"}>
                {f.informada_em ? "A loja avisou que pagou" : situacaoFatura(f)}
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

      {pagas.length > 0 && (
        <>
          <h2>Pagas</h2>
          <ul className="linhas">
            {pagas.map((f) => (
              <li key={f.id} className="linha">
                <div><b>{f.nome}</b><small>{nomeDoMes(f.mes)}</small></div>
                <b>{reais(f.total_centavos)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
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
