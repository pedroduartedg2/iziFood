import { Check, MapPinned } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router";
import { BotaoAcao, Carregando, Marca, Vazio } from "../componentes/Base";
import { Cobranca, Contato, lugarDoCliente, Rota, trocoALevar } from "../componentes/CartaoPedido";
import { type Ponto, posicaoDoAparelho, temLocalizacao } from "../lib/cidades";
import { porVolta, quando, reais } from "../lib/formato";
import { temPrecisao } from "../lib/longe";
import { linksDaRota } from "../lib/rota";
import { chamar } from "../lib/supabase";
import type { Pedido } from "../lib/tipos";
import { somar } from "./BaixaEmVarios";

interface Saida {
  loja_nome: string;
  loja_telefone: string;
  quem: string | null;
  /** Só com o que quem leva precisa. Do que já foi entregue, vem só o nome e o valor. */
  paradas: Pedido[];
}


/** Onde a pessoa está, se o aparelho responder logo. Quem está na porta não espera por isso. */
const naPorta = () => temLocalizacao() ? Promise.race([
  posicaoDoAparelho(true).then((aqui) => (temPrecisao(aqui) ? aqui.ponto : null), () => null),
  new Promise<null>((pronto) => setTimeout(pronto, 5000, null)),
]) : null;

/** A página de quem leva sem usar o app: abre pelo link que a loja manda, sem conta. */
export function RotaDaSaida() {
  const { saida = "" } = useParams();
  const [rota, setRota] = useState<Saida | null>();
  const [erro, setErro] = useState("");
  const [abriu, setAbriu] = useState("");

  const atualizar = useCallback(async () => {
    try {
      setRota(/^[0-9a-f-]{36}$/i.test(saida) ? await chamar<Saida | null>("ver_rota", { p_saida: saida }) : null);
      setErro("");
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [saida]);
  useEffect(() => {
    void atualizar();
    const relogio = setInterval(atualizar, 30_000);
    const aoVoltar = () => document.visibilityState === "visible" && void atualizar();
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [atualizar]);

  if (rota === undefined) return <Carregando texto={erro} />;
  if (!rota) return <Vazio titulo="Esta rota já terminou">A loja encerrou as entregas, ou o link veio cortado. Na dúvida, fale com a loja.</Vazio>;

  async function marcar(p: Pedido, chegou: boolean) {
    const ponto: Ponto | null = chegou ? await naPorta() : null;
    try {
      await chamar("marcar_parada", { p_saida: saida, p_id: p.id, p_chegou: chegou, p_ponto: ponto });
      await atualizar();
    } catch (e) {
      await atualizar();
      setErro((e as Error).message);
    }
  }

  const { paradas } = rota;
  const faltam = paradas.filter((p) => !p.chegou_em);
  const com = (forma: string) => paradas.filter((p) => p.pagamento === forma);
  const troco = com("dinheiro").reduce((soma, p) => soma + trocoALevar(p), 0);
  const dinheiro = somar(com("dinheiro")) + troco;
  const cartao = somar(com("cartao"));
  const mapas = linksDaRota(faltam.map(lugarDoCliente));
  return (
    <div className="painel">
      <header className="topo"><span className="logo"><Marca /></span></header>
      <main className="rota-da-saida">
        <div>
          <h1>{faltam.length ? (faltam.length === 1 ? "Falta 1 entrega" : `Faltam ${faltam.length} entregas`) : "Tudo entregue"}</h1>
          <p>{faltam.length ? `${rota.quem ? `${rota.quem}, siga` : "Siga"} esta ordem e marque cada entrega. ${rota.loja_nome} e quem está esperando acompanham.` : `Agora é só voltar para ${rota.loja_nome}.`}</p>
        </div>
        {erro && <p className="faixa" role="alert">{erro}</p>}
        {faltam.length > 1 && mapas.map((mapa, i) => (
          <a key={mapa} className="botao secundario" target="_blank" rel="noreferrer" href={mapa}>
            <MapPinned aria-hidden /> {mapas.length > 1 ? `Abrir a rota no Maps, parte ${i + 1}` : "Abrir a rota inteira no Maps"}
          </a>
        ))}
        <ol className="paradas">
          {paradas.map((p, i) => {
            const { cliente } = p;
            const agora = p === faltam[0];
            if (p.chegou_em) {
              return (
                <li key={p.id} className="cartao feita">
                  <span className="numero"><Check aria-label="Entregue" /></span>
                  <span><b>{cliente?.nome}</b><small>Entregue às {quando(p.chegou_em)}</small></span>
                  <BotaoAcao classe="texto" acao={() => marcar(p, false)}>Desfazer</BotaoAcao>
                </li>
              );
            }
            return (
              <li key={p.id} className={agora ? "cartao agora" : "cartao"}>
                <span className="numero">{i + 1}</span>
                <span><b>{cliente?.nome}</b><small>nº {p.numero}</small>{porVolta(p.chega_em) && <small className="sair">{porVolta(p.chega_em)}</small>}</span>
                {cliente?.telefone && <Contato nome={cliente.nome} telefone={cliente.telefone} />}
                <p className="copiavel">{cliente?.endereco}{cliente?.complemento && ` (${cliente.complemento})`}</p>
                {cliente?.observacao && <p className="observacao copiavel">{cliente.observacao}</p>}
                <Cobranca pedido={p} />
                <div className="acoes">
                  <Rota endereco={lugarDoCliente(p)} principal={agora && abriu !== p.id} aoAbrir={() => setAbriu(p.id)} />
                  <BotaoAcao classe={agora && abriu === p.id ? "principal" : "secundario"} acao={() => marcar(p, true)}>Entreguei</BotaoAcao>
                </div>
              </li>
            );
          })}
        </ol>
        {(dinheiro > 0 || cartao > 0) && (
          <dl className="trazer">
            {dinheiro > 0 && <div><dt>Dinheiro para levar à loja{troco > 0 && <small>já com {reais(troco)} do troco que saiu com você</small>}</dt><dd>{reais(dinheiro)}</dd></div>}
            {cartao > 0 && <div><dt>Na maquininha</dt><dd>{reais(cartao)}</dd></div>}
          </dl>
        )}
        <div className="falar"><span>Não conseguiu entregar? Fale com {rota.loja_nome}.</span><Contato nome={rota.loja_nome} telefone={rota.loja_telefone} /></div>
        {temLocalizacao() && <small>Se o celular pedir a localização, permita. Ela só é usada quando você toca em Entreguei, para a loja saber onde fica este endereço da próxima vez.</small>}
      </main>
    </div>
  );
}
