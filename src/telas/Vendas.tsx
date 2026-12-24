import { Star } from "lucide-react";
import { useEffect, useState } from "react";
import { Estrelas, media } from "../componentes/Estrelas";
import { Carregando } from "../componentes/Base";
import { Escolha } from "../componentes/Campos";
import { dia, quando, reais } from "../lib/formato";
import { chamar } from "../lib/supabase";

type Periodo = "hoje" | "semana" | "mes";
interface Dia {
  dia: string;
  total: number;
  pedidos: number;
}
interface Resumo {
  total: number;
  pedidos: number;
  /** O mesmo trecho do período de antes, para comparar. */
  anterior: number;
  dias: Dia[];
  produtos: { nome: string; quantidade: number; total: number }[];
  /** Pedidos anotados à mão, que não têm produto. */
  a_mao: number;
}

const COMPARADO: Record<Periodo, string> = {
  hoje: "que no mesmo dia da semana passada, até esta hora",
  semana: "que nos 7 dias anteriores",
  mes: "que no mesmo trecho do mês passado",
};
const entregas = (n: number) => (n === 1 ? "1 pedido entregue" : `${n} pedidos entregues`);

function comparar({ total, anterior }: Resumo, periodo: Periodo) {
  if (!anterior || !total) return null;
  const mudou = Math.round((total / anterior - 1) * 100);
  return mudou ? `${Math.abs(mudou)}% ${mudou > 0 ? "a mais" : "a menos"} ${COMPARADO[periodo]}` : `O mesmo ${COMPARADO[periodo]}`;
}

const OPCOES = [["hoje", "Hoje"], ["semana", "7 dias"], ["mes", "Este mês"]] as const;

/** `versao` muda quando um pedido encerra, para o resumo acompanhar. */
function useResumo<T>(funcao: string, empresa: string | null, versao: string) {
  const [periodo, setPeriodo] = useState<Periodo>("hoje");
  const [visto, setVisto] = useState<{ empresa: string | null; periodo: Periodo; resumo: T } | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vale = true;
    chamar<T>(funcao, { p_periodo: periodo, ...(empresa && { p_empresa_id: empresa }) }).then((resumo) => {
      if (!vale) return;
      setVisto({ empresa, periodo, resumo });
      setErro("");
    }, (e: Error) => vale && setErro(e.message));
    return () => void (vale = false);
  }, [funcao, empresa, periodo, versao]);
  return { periodo, setPeriodo, erro, resumo: visto?.empresa === empresa && visto.periodo === periodo ? visto.resumo : null };
}

export function Vendas({ empresa, versao }: { empresa: string; versao: string }) {
  const { periodo, setPeriodo, erro, resumo } = useResumo<Resumo>("resumo_vendas", empresa, versao);
  const comparacao = resumo && comparar(resumo, periodo);
  return (
    <section className="vendas" aria-label="Resumo de vendas">
      <Escolha rotulo="Vendas" valor={periodo} aoMudar={setPeriodo}
        opcoes={OPCOES} />
      {erro ? <p className="erro" role="alert">{erro}</p> : !resumo ? <Carregando /> : (
        <>
          <div className="resumo" role="status">
            <b>{reais(resumo.total)}</b>
            <small>
              {entregas(resumo.pedidos)}
              {resumo.pedidos > 1 && `, média de ${reais(resumo.total / resumo.pedidos)}`}
            </small>
            {comparacao && <small>{comparacao}</small>}
          </div>
          {resumo.pedidos > 0 && resumo.dias.length > 1 && <PorDia key={periodo} dias={resumo.dias} item="pedido" />}
          {resumo.produtos.length > 0 && (
            <div className="cartao">
              <h2>Mais vendidos</h2>
              <ol className="ranking">
                {resumo.produtos.map((p, i) => (
                  <li key={i}>
                    <span>{p.nome}</span>
                    <small>{reais(p.total)}</small>
                    <b>{p.quantidade}x</b>
                    <i style={{ width: `${(p.quantidade / resumo.produtos[0]!.quantidade) * 100}%` }} />
                  </li>
                ))}
              </ol>
              {resumo.a_mao > 0 && (
                <small>{resumo.a_mao === 1 ? "1 pedido anotado à mão não entra" : `${resumo.a_mao} pedidos anotados à mão não entram`} nesta lista.</small>
              )}
            </div>
          )}
          {resumo.pedidos > 0 && <small>Os valores já incluem a taxa de entrega.</small>}
        </>
      )}
    </section>
  );
}

/** O que o entregador recebeu de taxa nas entregas concluídas. */
export function Ganhos({ versao }: { versao: string }) {
  const { periodo, setPeriodo, erro, resumo } = useResumo<Pick<Resumo, "total" | "pedidos" | "dias">>("resumo_ganhos", null, versao);
  return (
    <section className="vendas" aria-label="Seus ganhos">
      <Escolha rotulo="Seus ganhos" valor={periodo} aoMudar={setPeriodo} opcoes={OPCOES} />
      {erro ? <p className="erro" role="alert">{erro}</p> : !resumo ? <Carregando /> : (
        <>
          <div className="resumo" role="status">
            <b>{reais(resumo.total)}</b>
            <small>
              {resumo.pedidos === 1 ? "1 entrega concluída" : `${resumo.pedidos} entregas concluídas`}
              {resumo.pedidos > 1 && `, média de ${reais(resumo.total / resumo.pedidos)}`}
            </small>
          </div>
          {resumo.total > 0 && resumo.dias.length > 1 && <PorDia key={periodo} dias={resumo.dias} item="entrega" />}
          <small>Soma das taxas de entrega. Quem paga é a loja, direto para você. Entrega em dinheiro entra quando a loja confirma o acerto.</small>
        </>
      )}
      <MinhaNota versao={versao} />
    </section>
  );
}

/** Só informa: não muda as entregas que a pessoa recebe. */
function MinhaNota({ versao }: { versao: string }) {
  const [nota, setNota] = useState<{ total: number; media: number | null } | null>(null);
  useEffect(() => {
    let vale = true;
    chamar<{ total: number; media: number | null }>("minha_nota").then((n) => vale && setNota(n), () => {});
    return () => void (vale = false);
  }, [versao]);
  if (!nota) return null;
  return (
    <div className="cartao">
      <header>
        <div>
          <h2>Sua nota</h2>
          <small>{!nota.total ? "Ninguém avaliou ainda" : nota.total === 1 ? "1 cliente avaliou" : `${nota.total} clientes avaliaram`}</small>
        </div>
        {nota.media !== null && <div className="media"><b>{media(nota.media)}</b><Estrelas nota={Math.round(nota.media)} /></div>}
      </header>
      <small>
        {nota.media === null
          ? "A média aparece com 5 avaliações. Quem recebe o pedido pode dar de 1 a 5 estrelas para a entrega."
          : "Quem pediu e a loja veem sua média. Ela não muda as entregas que você recebe."}
      </small>
    </div>
  );
}

interface Notas {
  media: number | null;
  total: number;
  ultimas: { numero: number; nota: number; nota_entrega: number | null; comentario: string | null; avaliado_em: string }[];
}

export function Avaliacoes({ empresa, versao }: { empresa: string; versao: string }) {
  const [notas, setNotas] = useState<Notas | null>(null);
  useEffect(() => {
    let vale = true;
    setNotas(null);
    chamar<Notas>("avaliacoes_da_loja", { p_empresa_id: empresa }).then((n) => vale && setNotas(n), () => {});
    return () => void (vale = false);
  }, [empresa, versao]);
  if (!notas) return null;
  const linha = (n: Notas["ultimas"][number]) => (
    <li key={n.numero}>
      <div><Estrelas nota={n.nota} /><small>nº {n.numero}, {quando(n.avaliado_em)}</small></div>
      {n.comentario && <p>{n.comentario}</p>}
      {n.nota_entrega && <small>Entrega: <span className="nota"><Star aria-hidden /> {n.nota_entrega}</span></small>}
    </li>
  );
  return (
    <div className="cartao">
      <header>
        <div>
          <h2>Avaliações</h2>
          <small>{!notas.total ? "Ninguém avaliou ainda" : notas.total === 1 ? "1 cliente avaliou" : `${notas.total} clientes avaliaram`}</small>
        </div>
        {notas.media !== null && (
          <div className="media">
            <b>{media(notas.media)}</b>
            <Estrelas nota={Math.round(notas.media)} />
          </div>
        )}
      </header>
      {notas.total ? (
        <>
          <ul className="notas">{notas.ultimas.slice(0, 3).map(linha)}</ul>
          {notas.ultimas.length > 3 && (
            <details><summary>Ver mais</summary><ul className="notas">{notas.ultimas.slice(3).map(linha)}</ul></details>
          )}
        </>
      ) : <small>Depois de receber, quem pediu pode dar de 1 a 5 estrelas na página do pedido. Com 5 avaliações, a média aparece no seu catálogo.</small>}
    </div>
  );
}

const semana = (data: string, tamanho: "short" | "long") =>
  new Date(`${data}T12:00:00`).toLocaleDateString("pt-BR", { weekday: tamanho }).replace(".", "");

function PorDia({ dias, item }: { dias: Dia[]; item: "pedido" | "entrega" }) {
  const contar = (n: number) => `${n} ${item}${n === 1 ? "" : "s"}`;
  const [tocado, setTocado] = useState<string | null>(null);
  const melhor = dias.reduce((a, b) => (b.total > a.total ? b : a));
  const visto = dias.find((d) => d.dia === tocado) ?? melhor;
  const curto = dias.length <= 7;
  return (
    <div className="cartao">
      <header>
        <div>
          <h2>Por dia</h2>
          <small aria-live="polite">
            {visto === melhor && "Melhor dia: "}{semana(visto.dia, "long")}, {dia(visto.dia)}
          </small>
        </div>
        <div className="taxa">
          <b>{reais(visto.total)}</b>
          <small>{contar(visto.pedidos)}</small>
        </div>
      </header>
      <div className="barras">
        {dias.map((d) => {
          const n = Number(d.dia.slice(8));
          return (
            <button key={d.dia} type="button" aria-pressed={d === visto}
              aria-label={`${semana(d.dia, "long")}, ${dia(d.dia)}: ${reais(d.total)}, ${contar(d.pedidos)}`}
              onClick={() => setTocado(d.dia)} onFocus={() => setTocado(d.dia)} onPointerEnter={() => setTocado(d.dia)}>
              <span><i style={{ height: `${(d.total / melhor.total) * 100}%` }} /></span>
              <small>{curto ? semana(d.dia, "short") : n === 1 || n % 5 === 0 ? n : ""}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
