import { type CSSProperties, useId, useState } from "react";
import { porcento, reais } from "../lib/formato";
import { type Cenario, CENARIO, HOJE, LISTA, MINUTOS_POR_CONVERSA, MOVIMENTOS, simular, type Tabela } from "../lib/simulador";
import "./simulador.css";

const inteiro = (centavos: number) => reais(Math.round(centavos / 100) * 100).replace(/,00$/, "");

function Regua(props: { rotulo: string; valor: number; texto: string; de: number; ate: number; passo: number; aoMudar: (n: number) => void }) {
  return (
    <label className="regua">
      <span>{props.rotulo}<b aria-hidden>{props.texto}</b></span>
      <input type="range" min={props.de} max={props.ate} step={props.passo} value={props.valor} aria-valuetext={props.texto}
        style={{ "--parte": `${((props.valor - props.de) / (props.ate - props.de)) * 100}%` } as CSSProperties}
        onChange={(e) => props.aoMudar(Number(e.target.value))} />
    </label>
  );
}

function Barra({ nome, valor, maior, nossa }: { nome: string; valor: number; maior: number; nossa?: boolean }) {
  return (
    <div className={nossa ? "nossa" : undefined}>
      <dt>{nome}</dt><dd>{inteiro(valor)}</dd>
      <i style={{ width: `${Math.max(1.5, (valor / maior) * 100)}%` }} aria-hidden />
    </div>
  );
}

/** A loja mexe nos números dela e vê quanto fica a mais, ou a menos, por mês. */
export function Simulador({ precos, inicial = CENARIO, aoMudar }: { precos: Tabela; inicial?: Cenario; aoMudar?: (c: Cenario) => void }) {
  const [c, setC] = useState(inicial);
  const grupo = useId();
  const mudar = (parte: Partial<Cenario>) => {
    const novo = { ...c, ...parte };
    setC(novo);
    aoMudar?.(novo);
  };
  const r = simular(c, precos);
  const app = c.hoje === "app";
  const nada = c.hoje === "nada";
  const comissao = porcento(precos.comissao_bps);
  const depois = r.noApp + precos.mensalidade_centavos;
  const horas = Math.round(r.minutos / 60);
  const ganha = r.ganho >= 100;

  return (
    <div className="simulador">
      <p className="ganho" aria-live="polite">
        {ganha ? (
          <><span>Ficam a mais na sua loja</span><b>{inteiro(r.ganho)}</b><span>por mês, ou <strong>{inteiro(r.ganho * 12)}</strong> em um ano</span></>
        ) : (
          <><span>Com esses números</span><b className="menor">Ainda não compensa</b>
            <span>{r.ganho > -100 ? "Entra e sai o mesmo valor." : `Sairia ${inteiro(-r.ganho)} por mês a mais do que hoje.`}</span></>
        )}
      </p>
      <div className="mexer">
        <fieldset className="pilulas">
          <legend>Como você vende hoje?</legend>
          {HOJE.map(([v, t]) => (
            <label key={v}><input type="radio" name={grupo} checked={c.hoje === v} onChange={() => mudar({ hoje: v })} /><span>{t}</span></label>
          ))}
        </fieldset>
        {!nada && <div className="movimentos" role="group" aria-label="Movimento da loja">
          {MOVIMENTOS.map(([nome, n]) => (
            <button key={n} type="button" aria-pressed={c.pedidos === n} onClick={() => mudar({ pedidos: n })}>{nome}</button>
          ))}
        </div>}
        {!nada && <Regua rotulo={app ? "Pedidos por mês no aplicativo" : "Pedidos por mês hoje"} valor={c.pedidos} texto={String(c.pedidos)} de={20} ate={1500} passo={10} aoMudar={(pedidos) => mudar({ pedidos })} />}
        <Regua rotulo="Valor médio, sem a entrega" valor={c.valor} texto={`R$ ${c.valor}`} de={10} ate={150} passo={5} aoMudar={(valor) => mudar({ valor })} />
        {app && <Regua rotulo="Comissão e taxas do aplicativo" valor={c.taxa} texto={`${c.taxa}%`} de={5} ate={35} passo={1} aoMudar={(taxa) => mudar({ taxa })} />}
        {!nada && <Regua rotulo="Desses, quantos passam para o seu link" valor={c.passam} texto={`${r.movidos} de ${c.pedidos}`} de={0} ate={100} passo={5} aoMudar={(passam) => mudar({ passam })} />}
        {!app && (
          <>
            <Regua rotulo={nada ? "Pedidos por mês que podem entrar" : "Pedidos a mais que podem entrar"} valor={c.novos} texto={`${c.novos} por mês`} de={0} ate={300} passo={5} aoMudar={(novos) => mudar({ novos })} />
            {precos.comissao_bps > 0 && c.novos > 0 && <Regua rotulo="Desses, quantos vêm da lista do iziFood" valor={c.lista ?? LISTA} texto={`${r.daLista} de ${c.novos}`} de={0} ate={100} passo={5} aoMudar={(lista) => mudar({ lista })} />}
            <Regua rotulo="Ingrediente e embalagem, a cada R$ 100" valor={c.custo} texto={`R$ ${c.custo}`} de={20} ate={70} passo={5} aoMudar={(custo) => mudar({ custo })} />
          </>
        )}
      </div>

      <div className="resultado">
        {app ? (
          <dl className="barras-taxas" aria-label="O que você paga de taxas por mês">
            <Barra nome="Taxas que você paga hoje" valor={r.antes} maior={Math.max(r.antes, depois)} />
            <Barra nome="Taxas com o iziFood" valor={depois} maior={Math.max(r.antes, depois)} nossa />
          </dl>
        ) : (
          <dl className="linhas-conta">
            <div><dt>Sobra dos {c.novos} pedidos{!nada && " a mais"}</dt><dd>{inteiro(r.entra)}</dd></div>
            <div><dt>{comissao} dos {r.daLista} que vêm da lista</dt><dd>− {inteiro(r.comissao)}</dd></div>
            <div><dt>Mensalidade</dt><dd>− {reais(precos.mensalidade_centavos)}</dd></div>
          </dl>
        )}
        <ul>
          {r.empata !== null && (
            <li>{app
              ? <>O iziFood se paga com <b>{r.empata} pedidos</b> por mês no seu link.</>
              : <>O iziFood se paga com <b>{r.empata} pedidos{!nada && " a mais"}</b> por mês{r.empata >= 4 && <>, uns {Math.ceil(r.empata / 4.3)} por semana</>}.</>}</li>
          )}
          {!app && horas > 0 && <li>Você deixa de responder {r.movidos} conversas. São umas <b>{horas} {horas === 1 ? "hora" : "horas"}</b> por mês, a {MINUTOS_POR_CONVERSA} minutos cada.</li>}
          {precos.dias_gratis > 0 && <li>Nos primeiros <b>{precos.dias_gratis} dias</b>, você não paga mensalidade nem comissão.</li>}
        </ul>
        <small>
          {app
            ? `Já desconta a mensalidade de ${reais(precos.mensalidade_centavos)}. Pelo seu link não tem comissão. A taxa do aplicativo está no seu extrato, confira lá.`
            : nada ? "Sobra é o que fica depois do ingrediente e da embalagem. Gás, luz e equipe não entram na conta."
            : "Pelo seu link não tem comissão, só nos pedidos de quem achou sua loja na lista do iziFood."}
          {" "}É uma simulação com os números que você colocou, não uma promessa de venda.
        </small>
      </div>
    </div>
  );
}
