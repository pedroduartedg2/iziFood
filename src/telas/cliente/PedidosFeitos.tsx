import { ChevronRight, RotateCcw } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { Foto } from "../../componentes/Foto";
import { etapas, mensagem } from "../../lib/acompanhamento";
import { gravarSacola } from "../../lib/aparelho";
import { ehHoje, quando, reais } from "../../lib/formato";
import type { MeuPedido } from "../../lib/tipos";

const resumo = (p: MeuPedido) => p.itens.map((i) => `${i.quantidade}x ${i.nome}`).join(", ");

/** Coloca os mesmos itens na sacola e abre a loja nela. O cardápio descarta o que não existe mais. */
export function useRepetir() {
  const navegar = useNavigate();
  return (p: MeuPedido) => {
    if (p.sacola?.length) gravarSacola(p.loja_slug!, p.sacola);
    void navegar(`/${p.loja_slug}`, { state: { sacola: Boolean(p.sacola?.length) } });
  };
}

/** Pedido andando: diz o que está acontecendo e quanto falta. */
export function EmAndamento({ pedidos }: { pedidos: MeuPedido[] }) {
  return (
    <ul className="andando">
      {pedidos.map((p) => {
        const { nomes, feitas } = etapas(p);
        return (
          <li key={p.token}>
            <Link to={`/pedido/${p.token}`}>
              <Foto caminho={p.loja_foto} />
              <div>
                <b>{mensagem(p).titulo}</b>
                <small>{p.loja_nome}, {quando(p.criado_em)}</small>
                <span className="andamento" aria-hidden><span>{nomes.map((n, i) => <i key={n} className={i < feitas ? "feita" : ""} />)}</span></span>
              </div>
              <ChevronRight aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const dia = (p: MeuPedido) => (ehHoje(p.criado_em) ? `Hoje, ${quando(p.criado_em)}` : quando(p.criado_em));

/** Pedido encerrado, com o atalho para repetir. */
export function CartaoFeito({ pedido: p, semLoja, aoRepetir }: { pedido: MeuPedido; semLoja?: boolean; aoRepetir: (p: MeuPedido) => void }) {
  return (
    <article className="feito">
      <Link to={`/pedido/${p.token}`}>
        {!semLoja && <Foto caminho={p.loja_foto} />}
        <div>
          <b>{semLoja ? dia(p) : p.loja_nome}</b>
          <small>{[!semLoja && dia(p), p.status !== "entregue" && mensagem(p).titulo].filter(Boolean).join(", ")}</small>
        </div>
      </Link>
      <p>{resumo(p)}</p>
      <footer>
        <b>{reais(p.total_centavos)}</b>
        {p.loja_slug && <button className="botao secundario pequeno" onClick={() => aoRepetir(p)}><RotateCcw aria-hidden /> Pedir de novo</button>}
      </footer>
    </article>
  );
}

/** Os entregues, do mais novo para o mais antigo, sem repetir pedidos iguais. */
export function paraRepetir(pedidos: MeuPedido[]) {
  const vistos = new Set<string>();
  return pedidos.filter((p) => {
    const chave = `${p.loja_slug} ${JSON.stringify(p.itens.map((i) => [i.nome, i.opcoes, i.quantidade]))}`;
    if (p.status !== "entregue" || !p.loja_slug || vistos.has(chave)) return false;
    return vistos.add(chave);
  }).slice(0, 6);
}
