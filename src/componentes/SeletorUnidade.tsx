import { Check, ChevronDown, Store } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { supabase, urlDaFoto } from "../lib/supabase";
import type { Acesso, Conta } from "../lib/tipos";
import { Avatar } from "./Avatar";

/** Troca de loja no topo do painel, com o logo de cada uma. */
export function SeletorUnidade(props: {
  acessos: Acesso[];
  atual: string;
  /** Muda na hora quando a loja aberta troca o próprio logo. */
  logoAtual: string | null | undefined;
  conta: Conta | null;
  /** Pedidos esperando resposta em cada loja. */
  novos: Record<string, number>;
  abrir: (id: string) => void;
}) {
  const { acessos, atual, logoAtual } = props;
  const [aberta, setAberta] = useState(false);
  const [marcada, setMarcada] = useState(0);
  const [logos, setLogos] = useState<Record<string, string | null>>({});
  const idLista = useId();
  const lista = useRef<HTMLUListElement>(null);

  const lojas = acessos.filter((a) => a.papel !== "entregador").map((a) => a.perfil.id).join();
  useEffect(() => {
    if (!lojas) return;
    let vivo = true;
    // Sem os logos, a lista continua útil com os nomes.
    void supabase.from("lojas").select("id, logo").in("id", lojas.split(",")).then(({ data }) => {
      if (vivo && data) setLogos(Object.fromEntries(data.map((l) => [l.id, l.logo])));
    });
    return () => {
      vivo = false;
    };
  }, [lojas, logoAtual]);
  useEffect(() => {
    if (aberta) lista.current?.children[marcada]?.scrollIntoView({ block: "nearest" });
  }, [aberta, marcada]);

  const abrirLista = () => {
    setMarcada(Math.max(0, acessos.findIndex((a) => a.perfil.id === atual)));
    setAberta(true);
  };
  const escolher = (a: Acesso | undefined) => {
    setAberta(false);
    if (a && a.perfil.id !== atual) props.abrir(a.perfil.id);
  };
  function tecla(e: KeyboardEvent) {
    const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (passo || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!aberta) abrirLista();
      else if (passo) setMarcada(Math.min(acessos.length - 1, Math.max(0, marcada + passo)));
      else escolher(acessos[marcada]);
    } else if (e.key === "Escape") setAberta(false);
  }

  function rosto({ perfil, papel }: Acesso) {
    if (papel === "entregador") return <Avatar nome={props.conta?.nome ?? perfil.nome} foto={props.conta?.foto} />;
    const logo = perfil.id === atual && logoAtual !== undefined ? logoAtual : logos[perfil.id];
    return <span className="foto">{logo ? <img src={urlDaFoto(logo)} alt="" /> : <Store aria-hidden />}</span>;
  }
  const nome = (a: Acesso) => (a.papel === "entregador" ? "Minhas entregas" : a.perfil.nome);
  const escolhido = acessos.find((a) => a.perfil.id === atual)!;

  return (
    <div className="unidade pesquisavel">
      <button type="button" role="combobox" aria-label={`Unidade: ${nome(escolhido)}`} aria-haspopup="listbox" aria-expanded={aberta} aria-controls={idLista}
        aria-activedescendant={aberta ? `${idLista}-${marcada}` : undefined}
        onClick={() => (aberta ? setAberta(false) : abrirLista())} onKeyDown={tecla} onBlur={() => setAberta(false)}>
        {rosto(escolhido)}<b>{nome(escolhido)}</b><ChevronDown aria-hidden />
      </button>
      {aberta && (
        <ul ref={lista} id={idLista} role="listbox" aria-label="Unidades" onMouseDown={(e) => e.preventDefault()}>
          {acessos.map((a, i) => (
            <li key={a.perfil.id} id={`${idLista}-${i}`} role="option" aria-selected={a === escolhido} className={i === marcada ? "marcada" : undefined}
              onClick={() => escolher(a)}>
              {rosto(a)}
              <b>{nome(a)}</b>
              {a === escolhido ? <Check aria-hidden /> : props.novos[a.perfil.id] ? <em>{props.novos[a.perfil.id]}<span className="so-leitor"> novos</span></em> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
