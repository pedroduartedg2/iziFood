import { useEffect, useState } from "react";
import { Carregando } from "../componentes/Base";
import { Escolha } from "../componentes/Campos";
import { dia, reais } from "../lib/formato";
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

/** `versao` muda quando um pedido encerra, para o resumo acompanhar. */
export function Vendas({ empresa, versao }: { empresa: string; versao: string }) {
  const [periodo, setPeriodo] = useState<Periodo>("hoje");
  const [visto, setVisto] = useState<{ empresa: string; periodo: Periodo; resumo: Resumo } | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vale = true;
    chamar<Resumo>("resumo_vendas", { p_empresa_id: empresa, p_periodo: periodo }).then((resumo) => {
      if (!vale) return;
      setVisto({ empresa, periodo, resumo });
      setErro("");
    }, (e: Error) => vale && setErro(e.message));
    return () => void (vale = false);
  }, [empresa, periodo, versao]);

  const resumo = visto?.empresa === empresa && visto.periodo === periodo ? visto.resumo : null;
  const comparacao = resumo && comparar(resumo, periodo);
  return (
    <section className="vendas" aria-label="Resumo de vendas">
      <Escolha rotulo="Vendas" valor={periodo} aoMudar={setPeriodo}
        opcoes={[["hoje", "Hoje"], ["semana", "7 dias"], ["mes", "Este mês"]]} />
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
          {resumo.pedidos > 0 && resumo.dias.length > 1 && <PorDia key={periodo} dias={resumo.dias} />}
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

const semana = (data: string, tamanho: "short" | "long") =>
  new Date(`${data}T12:00:00`).toLocaleDateString("pt-BR", { weekday: tamanho }).replace(".", "");

function PorDia({ dias }: { dias: Dia[] }) {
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
          <small>{visto.pedidos === 1 ? "1 pedido" : `${visto.pedidos} pedidos`}</small>
        </div>
      </header>
      <div className="barras">
        {dias.map((d) => {
          const n = Number(d.dia.slice(8));
          return (
            <button key={d.dia} type="button" aria-pressed={d === visto}
              aria-label={`${semana(d.dia, "long")}, ${dia(d.dia)}: ${reais(d.total)}, ${d.pedidos === 1 ? "1 pedido" : `${d.pedidos} pedidos`}`}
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
