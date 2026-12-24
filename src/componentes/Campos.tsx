import { Plus, X } from "lucide-react";
import { type ComponentProps, type ReactNode, useId, useState } from "react";
import { editavel, formatarTelefone, mascararTelefone, paraCentavos } from "../lib/formato";
import type { Opcao } from "../lib/tipos";
import { Campo } from "./Base";

export function CampoTelefone(props: { rotulo?: string; nome?: string; inicial?: string | null; obrigatorio?: boolean }) {
  const [valor, setValor] = useState(props.inicial ? formatarTelefone(props.inicial) : "");
  return (
    <Campo rotulo={props.rotulo ?? "Celular com DDD"}>
      {(id) => (
        <input id={id} name={props.nome ?? "telefone"} type="tel" autoComplete="tel-national" required={props.obrigatorio ?? true}
          placeholder="(11) 99999-0000" value={valor} onChange={(e) => setValor(mascararTelefone(e.target.value))} />
      )}
    </Campo>
  );
}

export function CampoSenha({ nova }: { nova?: boolean }) {
  const [visivel, setVisivel] = useState(false);
  return (
    <Campo rotulo={nova ? "Crie uma senha" : "Senha"} dica={nova ? "No mínimo 8 caracteres." : undefined}>
      {(id) => (
        <span className="senha">
          <input id={id} name="senha" type={visivel ? "text" : "password"} autoComplete={nova ? "new-password" : "current-password"}
            autoCapitalize="none" minLength={nova ? 8 : undefined} required />
          <button type="button" onClick={() => setVisivel(!visivel)}>{visivel ? "Esconder" : "Mostrar"}</button>
        </span>
      )}
    </Campo>
  );
}

/** Aceita "7", "7,5" ou "7,50" e mostra 7,00 ao sair do campo, para a pessoa conferir o que digitou. */
export function EntradaDinheiro({ aoMudar, ...resto }: { aoMudar?: (texto: string) => void } & ComponentProps<"input">) {
  return (
    <span className="dinheiro">
      <span aria-hidden>R$</span>
      <input {...resto} inputMode="decimal" autoComplete="off" placeholder={resto.placeholder ?? "0,00"}
        onChange={(e) => aoMudar?.(e.target.value)}
        onBlur={(e) => {
          const centavos = paraCentavos(e.target.value);
          if (centavos === null) return;
          e.target.value = editavel(centavos);
          aoMudar?.(e.target.value);
        }} />
    </span>
  );
}

export function CampoDinheiro(props: { rotulo: string; nome: string; inicial?: number; dica?: string; obrigatorio?: boolean; vazio?: string; aoMudar?: (texto: string) => void }) {
  return (
    <Campo rotulo={props.rotulo} dica={props.dica}>
      {(id) => (
        <EntradaDinheiro id={id} name={props.nome} required={props.obrigatorio ?? true} placeholder={props.vazio} aoMudar={props.aoMudar}
          defaultValue={props.inicial === undefined ? "" : editavel(props.inicial)} />
      )}
    </Campo>
  );
}

/** Poucas opções à vista, em vez de esconder num menu. */
export function Escolha<T extends string>(props: {
  rotulo: string;
  valor: T;
  opcoes: readonly (readonly [T, ReactNode])[];
  aoMudar: (valor: T) => void;
  /** Cartões com desenho, para uma escolha que merece destaque. */
  cartoes?: boolean;
}) {
  const nome = useId();
  return (
    <fieldset className="campo">
      <legend>{props.rotulo}</legend>
      <div className={props.cartoes ? "pilulas cartoes-escolha" : "pilulas"}>
        {props.opcoes.map(([valor, texto]) => (
          <label key={valor}>
            <input type="radio" name={nome} checked={props.valor === valor} onChange={() => props.aoMudar(valor)} />
            <span>{texto}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export interface LinhaOpcao {
  chave: number;
  nome: string;
  preco: string;
}

let proxima = 0;
export const novaLinha = (o?: Opcao): LinhaOpcao => ({
  chave: ++proxima,
  nome: o?.nome ?? "",
  preco: o ? editavel(o.preco_centavos) : "",
});

/** Converte as linhas digitadas. Ignora linhas em branco e lança erro com o que falta. */
export function lerLinhas(linhas: LinhaOpcao[]): Opcao[] {
  const vistos = new Set<string>();
  return linhas
    .filter((l) => l.nome.trim() || l.preco.trim())
    .map((l) => {
      const nome = l.nome.trim();
      const preco = paraCentavos(l.preco);
      if (!nome) throw new Error("Falta um nome na lista.");
      if (preco === null) throw new Error(`Digite o valor de "${nome}". Se for grátis, use 0.`);
      if (vistos.has(nome.toLowerCase())) throw new Error(`"${nome}" está repetido.`);
      vistos.add(nome.toLowerCase());
      return { nome, preco_centavos: preco };
    });
}

export function EditorOpcoes(props: {
  linhas: LinhaOpcao[];
  aoMudar: (linhas: LinhaOpcao[]) => void;
  exemplo: string;
  botao: string;
}) {
  const { linhas, aoMudar } = props;
  const trocar = (chave: number, parte: Partial<LinhaOpcao>) =>
    aoMudar(linhas.map((l) => (l.chave === chave ? { ...l, ...parte } : l)));
  return (
    <div className="editor-opcoes">
      {linhas.map((l, i) => (
        <div key={l.chave}>
          <input aria-label={`Nome ${i + 1}`} placeholder={props.exemplo} value={l.nome} maxLength={60}
            onChange={(e) => trocar(l.chave, { nome: e.target.value })} />
          <EntradaDinheiro aria-label={`Valor ${i + 1}`} value={l.preco} aoMudar={(preco) => trocar(l.chave, { preco })} />
          <button type="button" className="icone" aria-label={`Remover ${l.nome || `linha ${i + 1}`}`}
            onClick={() => aoMudar(linhas.filter((x) => x.chave !== l.chave))}><X /></button>
        </div>
      ))}
      <button type="button" className="botao secundario pequeno" onClick={() => aoMudar([...linhas, novaLinha()])}>
        <Plus /> {props.botao}
      </button>
    </div>
  );
}
