import { type ReactNode, useCallback, useEffect, useState } from "react";
import { formatarTelefone, linkWhatsApp, quando, reais } from "../lib/formato";
import { chamar } from "../lib/supabase";
import type { Pedido, Perfil } from "../lib/tipos";
import { BotaoAcao, Janela } from "./Base";
import { type Feito, Selo } from "./Movimento";

type Etapa = "aberto" | "devolvido" | "contestado";
const etapa = (p: Pedido): Etapa => (p.contestado_em ? "contestado" : p.devolvido_em ? "devolvido" : "aberto");
const QUEM_DEVOLVE: Record<Etapa, string> = { aberto: "Vai devolver", devolvido: "Já devolveu?", contestado: "Falta devolver" };
const ORDEM: Etapa[] = ["contestado", "devolvido", "aberto"];

interface Grupo {
  chave: string;
  etapa: Etapa;
  pedidos: Pedido[];
  total: number;
}

/** Uma conta por pessoa, com tudo o que falta acertar com ela. */
function agrupar(pedidos: Pedido[], empresa: boolean): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const p of pedidos) {
    const chave = `${empresa ? p.entregador_id : p.empresa_id} ${etapa(p)}`;
    const grupo = grupos.get(chave) ?? { chave, etapa: etapa(p), pedidos: [], total: 0 };
    grupo.pedidos.push(p);
    grupo.total += p.devolver_centavos ?? 0;
    grupos.set(chave, grupo);
  }
  return [...grupos.values()].sort((a, b) => ORDEM.indexOf(a.etapa) - ORDEM.indexOf(b.etapa));
}

/** De onde sai o valor, para ninguém precisar fazer conta. */
function detalhe(p: Pedido) {
  if (p.status === "nao_entregue") return "troco que não foi usado";
  const taxa = p.taxa_centavos ? `já sem a taxa de ${reais(p.taxa_centavos)}` : "sem taxa de entrega";
  return p.troco_da_loja ? `com o troco, ${taxa}` : taxa;
}

/** O dinheiro das entregas pagas na mão, até a loja dizer que recebeu. */
export function Acertos(props: {
  pedidos: Pedido[];
  tipo: Perfil["tipo"];
  feitos: Record<string, Feito>;
  executar: (funcao: string, parametros: Record<string, unknown>) => Promise<unknown>;
  confirmar: (c: { titulo: string; texto: string; botao: string; acao: () => Promise<unknown> }) => void;
}) {
  const { pedidos, executar, confirmar } = props;
  const empresa = props.tipo === "empresa";
  if (!pedidos.length) return null;

  function acoes(g: Grupo): ReactNode {
    const ids = { p_ids: g.pedidos.map((p) => p.id) };
    const valor = reais(g.total);
    const nome = g.pedidos[0]!.entregador_nome;
    if (!empresa) {
      return g.etapa === "aberto" && (
        <BotaoAcao classe="principal" acao={() => executar("devolvi_dinheiro", ids)}>Já devolvi</BotaoAcao>
      );
    }
    return (
      <>
        <button className={`botao ${g.etapa === "aberto" ? "secundario" : "principal"}`} onClick={() => confirmar({
          titulo: `Recebeu ${valor} de ${nome}?`,
          texto: "Conte o dinheiro antes. O acerto fecha e não dá para desfazer.",
          botao: "Sim, recebi",
          acao: () => executar("recebi_dinheiro", ids),
        })}>
          Recebi o dinheiro
        </button>
        {g.etapa === "devolvido" && (
          <button className="botao texto" onClick={() => confirmar({
            titulo: `Não recebeu ${valor} de ${nome}?`,
            texto: `${nome} e o iziFood ficam sabendo. Se foi engano, você ainda pode confirmar depois.`,
            botao: "Não recebi",
            acao: () => executar("nao_recebi_dinheiro", ids),
          })}>
            Não recebi
          </button>
        )}
      </>
    );
  }

  function explicacao(g: Grupo) {
    const { entregador_nome, loja_nome } = g.pedidos[0]!;
    if (empresa) {
      return {
        aberto: "Está voltando com o dinheiro da entrega.",
        devolvido: `${entregador_nome} disse que já devolveu. Confira e confirme.`,
        contestado: "Você disse que não recebeu. Confirme aqui quando resolver.",
      }[g.etapa];
    }
    return {
      aberto: "Sua taxa já está descontada. Até devolver, você só pega entregas desta loja.",
      devolvido: "Esperando a loja confirmar. Sua taxa entra nos ganhos quando ela confirmar.",
      contestado: `${loja_nome} disse que não recebeu. Fale com a loja para ela confirmar aqui no app.`,
    }[g.etapa];
  }

  return (
    <section id="acertos" className="grupo" aria-label="Acerto do dinheiro">
      {empresa && <h2>Dinheiro para receber</h2>}
      <div className="cartoes">
        {agrupar(pedidos, empresa).map((g) => {
          const p = g.pedidos[0]!;
          const telefone = empresa ? p.entregador_telefone : p.loja_telefone;
          return (
            <article key={g.chave} data-cartao={g.chave} className={empresa === (g.etapa === "devolvido") ? "cartao novo" : "cartao"}>
              <header>
                <div>
                  <strong className="estado">{empresa ? p.entregador_nome : g.etapa === "devolvido" ? "Você devolveu" : "Devolver à loja"}</strong>
                  <small>{empresa ? QUEM_DEVOLVE[g.etapa] : p.loja_nome}</small>
                </div>
                <div className="taxa"><b>{reais(g.total)}</b><small>em dinheiro</small></div>
              </header>
              <ul className="acerto">
                {g.pedidos.map((x) => (
                  <li key={x.id}><span>nº {x.numero}, {detalhe(x)}</span><b>{reais(x.devolver_centavos!)}</b></li>
                ))}
              </ul>
              <p className="cobranca">{explicacao(g)}</p>
              <div className="acoes">
                {acoes(g)}
                {g.etapa !== "aberto" && telefone && (
                  <a className="botao secundario" href={linkWhatsApp(telefone)} target="_blank" rel="noreferrer">
                    Falar com {empresa ? p.entregador_nome : "a loja"}
                  </a>
                )}
              </div>
              <Selo feito={props.feitos[p.id]} />
            </article>
          );
        })}
      </div>
    </section>
  );
}

interface Pendente {
  id: string;
  numero: number;
  loja_nome: string;
  loja_telefone: string;
  entregador_nome: string;
  entregador_telefone: string;
  devolver_centavos: number;
  entregue_em: string;
  devolvido_em: string | null;
  contestado_em: string | null;
}

/** Para quem opera o iziFood: o que a loja contestou e o que ficou esquecido. */
export function AcertosPendentes() {
  const [lista, setLista] = useState<Pendente[]>([]);
  const [erro, setErro] = useState("");
  const [encerrando, setEncerrando] = useState<Pendente | null>(null);
  const carregar = useCallback(() => chamar<Pendente[]>("admin_acertos").then(setLista, (e: Error) => setErro(e.message)), []);
  useEffect(() => void carregar(), [carregar]);
  if (erro) return <p className="erro" role="alert">{erro}</p>;
  if (!lista.length) return null;
  return (
    <section className="grupo">
      <div>
        <h2>Dinheiro sem acerto</h2>
        <small>O que a loja diz que não recebeu ou está parado há mais de 3 horas.</small>
      </div>
      <div className="cartoes">
        {lista.map((a) => (
          <article key={a.id} className={a.contestado_em ? "cartao novo" : "cartao"}>
            <header>
              <div>
                <strong>{a.entregador_nome}</strong>
                <small>Devolver à loja {a.loja_nome}</small>
              </div>
              <div className="taxa"><b>{reais(a.devolver_centavos)}</b><small>nº {a.numero}</small></div>
            </header>
            <p className={a.contestado_em ? "cobranca cobrar" : "cobranca"}>
              {a.contestado_em ? "A loja diz que não recebeu"
                : a.devolvido_em ? "Quem entregou diz que devolveu, e a loja não respondeu" : "Ninguém respondeu ainda"}. Entrega: {quando(a.entregue_em)}.
            </p>
            <div className="atalhos">
              <a className="botao secundario pequeno" href={linkWhatsApp(a.entregador_telefone)} target="_blank" rel="noreferrer">
                Entregador {formatarTelefone(a.entregador_telefone)}
              </a>
              <a className="botao secundario pequeno" href={linkWhatsApp(a.loja_telefone)} target="_blank" rel="noreferrer">
                Loja {formatarTelefone(a.loja_telefone)}
              </a>
            </div>
            <button className="botao texto" onClick={() => setEncerrando(a)}>Encerrar acerto</button>
          </article>
        ))}
      </div>
      {encerrando && (
        <Janela titulo={`Encerrar o acerto de ${reais(encerrando.devolver_centavos)}?`} aoFechar={() => setEncerrando(null)}>
          <p>Faça isso só depois de falar com os dois. {encerrando.entregador_nome} volta a pegar entregas de outras lojas, e os dois são avisados. Não dá para desfazer.</p>
          <div className="acoes">
            <BotaoAcao classe="perigo" acao={async () => {
              await chamar("admin_encerrar_acerto", { p_id: encerrando.id }).catch((e: Error) => setErro(e.message));
              setEncerrando(null);
              await carregar();
            }}>Encerrar acerto</BotaoAcao>
            <button className="botao texto" onClick={() => setEncerrando(null)}>Voltar</button>
          </div>
        </Janela>
      )}
    </section>
  );
}
