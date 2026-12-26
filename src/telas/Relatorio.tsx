import { MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Barras } from "../componentes/Barras";
import { BotaoAcao } from "../componentes/Base";
import { enderecoDo } from "../lib/apps";
import { dia, linkWhatsApp, reais } from "../lib/formato";
import { chamar } from "../lib/supabase";

export interface Sumido {
  telefone: string;
  nome: string;
  pedidos: number;
  ultimo: string;
  /** O que mais pede e ainda está à venda. */
  preferido: string | null;
}
export interface RelatorioDaLoja {
  pedidos: number;
  horas: { hora: number; pedidos: number }[];
  /** 0 é domingo. */
  dias: { dia: number; pedidos: number; total: number }[];
  parados: string[];
  parados_total: number;
  clientes: number;
  novos: number;
  slug: string;
  /** Só quem aceitou receber ofertas aparece com o contato. */
  sumidos: { total: number; aceitaram: number; lista: Sumido[] };
}

/** Com menos que isso, "melhor horário" é só coincidência. */
const MINIMO = 20;
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const pedidos = (n: number) => (n === 1 ? "1 pedido" : `${n} pedidos`);

function convite(c: Sumido, loja: string, slug: string) {
  const sugestao = c.preferido ? `Que tal pedir ${c.preferido} hoje?` : "Que tal pedir hoje?";
  return `Oi, ${c.nome.split(" ")[0]}! Aqui é ${loja}. Sentimos sua falta. ${sugestao} O cardápio está aqui: ${enderecoDo("cliente")}/${slug}\n\nSe não quiser mais receber ofertas, é só responder.`;
}

/** O que as últimas 4 semanas mostram, e quem dá para chamar de volta. */
export function Relatorio({ empresa, nome }: { empresa: string; nome: string }) {
  const [visto, setVisto] = useState<{ empresa: string; dados: RelatorioDaLoja } | null>(null);
  const buscar = useCallback(() => chamar<RelatorioDaLoja>("relatorio_da_loja", { p_empresa_id: empresa })
    .then((dados) => setVisto({ empresa, dados }), () => {}), [empresa]);
  useEffect(() => void buscar(), [buscar]);
  if (visto?.empresa !== empresa) return null;
  const { dados } = visto;

  const poucos = dados.pedidos < MINIMO;
  const cheias = new Map(dados.horas.map((h) => [h.hora, h.pedidos]));
  // Quem fecha de madrugada vê a noite inteira junta: o dia começa depois das horas paradas.
  const inicio = comecoDoDia(cheias);
  const horas = Array.from({ length: 24 }, (_, i) => (inicio + i) % 24);
  while (horas.length > 1 && !cheias.has(horas.at(-1)!)) horas.pop();

  return (
    <section className="vendas" aria-label="Relatório">
      <h2>Últimas 4 semanas</h2>
      {poucos ? (
        <p className="faixa"><span>
          <b>Seu relatório aparece com {MINIMO} pedidos entregues em 4 semanas.</b> {dados.pedidos ? `Você já tem ${dados.pedidos}. ` : ""}
          Ele mostra seus melhores horários e dias e o que não está saindo.
        </span></p>
      ) : (
        <>
          <Barras titulo="Por horário" maior="Mais movimento" barras={horas.map((h, i) => ({
            chave: String(h), valor: cheias.get(h) ?? 0, texto: pedidos(cheias.get(h) ?? 0), nome: `das ${h}h às ${(h + 1) % 24}h`,
            rotulo: horas.length <= 8 || i % 3 === 0 ? `${h}h` : "",
          }))} />
          <Barras titulo="Por dia da semana" maior="Mais vendas" barras={dados.dias.map((d) => ({
            chave: String(d.dia), valor: d.total, texto: reais(d.total), detalhe: pedidos(d.pedidos), nome: SEMANA[d.dia]!, rotulo: SEMANA[d.dia]!.slice(0, 3),
          }))} />
          {dados.clientes > 0 && (
            <div className="cartao">
              <h2>Clientes</h2>
              <p><b>{dados.novos}</b> {dados.novos === 1 ? "pediu" : "pediram"} pela primeira vez e <b>{dados.clientes - dados.novos}</b> já {dados.clientes - dados.novos === 1 ? "conhecia" : "conheciam"} a loja.</p>
            </div>
          )}
          {dados.parados.length > 0 && (
            <div className="cartao">
              <h2>Ninguém pediu</h2>
              <p>{dados.parados.join(", ")}{dados.parados_total > dados.parados.length && ` e mais ${dados.parados_total - dados.parados.length}`}.</p>
              <small>Uma foto boa ou um combo costuma ajudar. Se não vende mesmo, dá para tirar do cardápio.</small>
            </div>
          )}
        </>
      )}
      <Sumidos empresa={empresa} nome={nome} slug={dados.slug} sumidos={dados.sumidos} aoMudar={buscar} />
    </section>
  );
}

/** A hora em que o dia da loja começa: logo depois do maior trecho sem pedido. */
function comecoDoDia(cheias: Map<number, number>) {
  let melhor = { tamanho: -1, fim: 0 };
  for (const h of cheias.keys()) {
    let vazias = 0;
    while (vazias < 23 && !cheias.has((h - 1 - vazias + 24) % 24)) vazias++;
    if (vazias > melhor.tamanho) melhor = { tamanho: vazias, fim: h };
  }
  return melhor.fim;
}

function Sumidos({ empresa, nome, slug, sumidos, aoMudar }: {
  empresa: string;
  nome: string;
  slug: string;
  sumidos: RelatorioDaLoja["sumidos"];
  aoMudar: () => Promise<void>;
}) {
  // Quem acabou de ser chamado continua na tela, para dar para conferir a conversa.
  const [chamados, setChamados] = useState<string[]>([]);
  if (!sumidos.total) return null;
  const sem = sumidos.total - sumidos.aceitaram;
  const anotar = (telefone: string, p_parar: boolean) => chamar("chamei_cliente", { p_empresa_id: empresa, p_telefone: telefone, p_parar });

  return (
    <div className="cartao">
      <h2>Clientes que sumiram</h2>
      <small>
        {sumidos.total === 1 ? "1 pessoa pediu" : `${sumidos.total} pessoas pediram`} 2 vezes ou mais e {sumidos.total === 1 ? "não volta" : "não voltam"} há 3 semanas.
      </small>
      {sumidos.lista.length > 0 && (
        <ul className="sumidos">
          {sumidos.lista.map((c) => (
            <li key={c.telefone}>
              <div>
                <b>{c.nome}</b>
                <small>{pedidos(c.pedidos)}, o último em {dia(c.ultimo)}{c.preferido && `. Mais pede ${c.preferido}`}</small>
              </div>
              <a className="botao secundario pequeno" href={linkWhatsApp(c.telefone, convite(c, nome, slug))} target="_blank" rel="noreferrer"
                onClick={() => { setChamados([...chamados, c.telefone]); void anotar(c.telefone, false).catch(() => {}); }}>
                <MessageCircle aria-hidden /> {chamados.includes(c.telefone) ? "Chamar de novo" : "Chamar"}
              </a>
              <BotaoAcao classe="texto" acao={async () => { await anotar(c.telefone, true); await aoMudar(); }}>Não quer mais receber</BotaoAcao>
            </li>
          ))}
        </ul>
      )}
      {sumidos.lista.length > 0 && <small>A mensagem abre pronta no seu WhatsApp, e você pode mudar antes de enviar. Quem você chama só volta para esta lista depois de 30 dias.</small>}
      {sumidos.aceitaram > 0 && !sumidos.lista.length && <small>Você já chamou neste mês quem aceita receber ofertas.</small>}
      {sem > 0 && (
        <small>
          {sem === sumidos.total ? "Ninguém aqui aceitou receber ofertas ainda" : sem === 1 ? "1 pessoa não aceitou receber ofertas" : `${sem} pessoas não aceitaram receber ofertas`}, por isso o contato não aparece.
          O cliente liga essa opção na página do pedido, depois da entrega.
        </small>
      )}
    </div>
  );
}
