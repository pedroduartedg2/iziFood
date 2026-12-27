import { type FormEvent, useEffect, useState } from "react";
import { Janela } from "../componentes/Base";
import { duracao, linkWhatsApp, minutosDesde, quando, reais } from "../lib/formato";
import { chamar } from "../lib/supabase";
import { MOTIVOS, type Motivo, type Pagamento, ROTULO_STATUS, type Status } from "../lib/tipos";

type Parada = "sem_resposta" | "sem_entregador" | "sem_coleta" | "na_rua";
interface Quem {
  loja_nome: string;
  loja_telefone: string;
  entregador_nome: string | null;
  entregador_telefone: string | null;
}
interface Resumo {
  pedidos: number;
  cancelados: number;
  vendas_centavos: number;
  lojas_abertas: number;
  lojas: number;
  entregadores_online: number;
  parados: (Quem & { id: string; numero: number; situacao: Parada; desde: string })[];
}
interface Achado extends Quem {
  numero: number;
  status: Status;
  retirada: boolean;
  origem: string;
  pagamento: Pagamento;
  pago_no_app: boolean;
  /** A pessoa fechou o pedido e ainda não pagou: a loja não viu. */
  a_pagar: boolean;
  valor_centavos: number;
  taxa_centavos: number;
  motivo: Motivo | null;
  fim_automatico: "sem_resposta" | "sem_pagamento" | null;
  criado_em: string;
  confirmado_em: string | null;
  atualizado_em: string;
}

const PARADO: Record<Parada, string> = {
  sem_resposta: "A loja não respondeu",
  sem_entregador: "Ninguém aceitou levar",
  sem_coleta: "O entregador não pegou",
  na_rua: "Saiu e não foi encerrado",
};
const PAGAMENTO: Record<Pagamento, string> = { pago: "já pago", pix: "Pix", credito: "cartão no app", cartao: "cartão na entrega", dinheiro: "dinheiro" };

/** Com quem falar: a loja e, quando já tem, quem está levando. */
const Falar = (p: Quem) => (
  <div className="atalhos">
    <a className="botao secundario pequeno" href={linkWhatsApp(p.loja_telefone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${p.loja_nome}`}>Falar com a loja</a>
    {p.entregador_telefone && (
      <a className="botao secundario pequeno" href={linkWhatsApp(p.entregador_telefone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${p.entregador_nome}`}>Falar com {p.entregador_nome?.split(" ")[0]}</a>
    )}
  </div>
);

/** O dia do iziFood de uma olhada, e o que precisa de ajuda agora. */
export function Hoje() {
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [numero, setNumero] = useState("");
  const [erro, setErro] = useState("");
  const [achado, setAchado] = useState<Achado | null>(null);
  useEffect(() => {
    let vale = true;
    const buscar = () => chamar<Resumo>("admin_hoje").then((r) => vale && setResumo(r), () => {});
    void buscar();
    const relogio = setInterval(buscar, 60_000);
    return () => {
      vale = false;
      clearInterval(relogio);
    };
  }, []);

  async function procurar(e: FormEvent) {
    e.preventDefault();
    setErro("");
    if (!numero) return;
    try {
      const pedido = await chamar<Achado | null>("admin_pedido", { p_numero: Number(numero) });
      if (pedido) setAchado(pedido);
      else setErro(`Não existe pedido nº ${numero}.`);
    } catch (falha) {
      setErro((falha as Error).message);
    }
  }

  return (
    <section className="grupo" aria-label="Hoje no iziFood">
      <h1>Hoje</h1>
      {resumo && (
        <div className="numeros">
          <div><b>{resumo.pedidos}</b><small>{resumo.pedidos === 1 ? "pedido" : "pedidos"}{resumo.cancelados > 0 && `, mais ${resumo.cancelados} ${resumo.cancelados === 1 ? "cancelado" : "cancelados"}`}</small></div>
          <div><b>{reais(resumo.vendas_centavos)}</b><small>em vendas</small></div>
          <div><b>{resumo.lojas_abertas} de {resumo.lojas}</b><small>lojas abertas</small></div>
          <div><b>{resumo.entregadores_online}</b><small>{resumo.entregadores_online === 1 ? "entregador online" : "entregadores online"}</small></div>
        </div>
      )}
      {resumo && resumo.parados.length > 0 && (
        <>
          <h2>Pedidos parados</h2>
          <div className="cartoes">
            {resumo.parados.map((p) => (
              <article key={p.id} className="cartao compacto">
                <header>
                  <b className="espera atrasado">{duracao(minutosDesde(p.desde))}</b>
                  <div><strong>{PARADO[p.situacao]}</strong><small>nº {p.numero}, {p.loja_nome}</small></div>
                </header>
                <Falar {...p} />
              </article>
            ))}
          </div>
        </>
      )}
      <form className="com-botao" onSubmit={(e) => void procurar(e)}>
        <input inputMode="numeric" enterKeyHint="search" autoComplete="off" aria-label="Número do pedido" placeholder="Achar pedido pelo número" maxLength={12}
          value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ""))} />
        <button className="botao secundario">Buscar</button>
      </form>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {achado && (
        <Janela espacada titulo={`Pedido nº ${achado.numero}`} aoFechar={() => setAchado(null)}>
          <p><b>{achado.status === "recebido" && !achado.confirmado_em ? "Esperando a loja responder" : ROTULO_STATUS[achado.status]}</b>, {quando(achado.atualizado_em)}</p>
          <dl className="contas">
            <div><dt>Loja</dt><dd>{achado.loja_nome}</dd></div>
            {achado.entregador_nome && <div><dt>Entregador</dt><dd>{achado.entregador_nome}</dd></div>}
            <div><dt>Feito em</dt><dd>{quando(achado.criado_em)}</dd></div>
            {achado.confirmado_em && <div><dt>Aceito em</dt><dd>{quando(achado.confirmado_em)}</dd></div>}
            <div><dt>Pagamento</dt><dd>{PAGAMENTO[achado.pagamento]}{(achado.pagamento === "pix" || achado.pagamento === "credito") && (achado.pago_no_app ? ", pago" : achado.a_pagar ? ", não pago. O pedido não foi para a loja" : ", não pago")}</dd></div>
            <div><dt>Valor</dt><dd>{reais(achado.valor_centavos)}</dd></div>
          </dl>
          {(achado.fim_automatico || achado.motivo) && (
            <p className="observacao">
              {achado.fim_automatico === "sem_resposta" ? "Cancelado sozinho: a loja não respondeu a tempo"
                : achado.fim_automatico === "sem_pagamento" ? "Cancelado sozinho: a pessoa não pagou a tempo" : `Motivo: ${MOTIVOS[achado.motivo!].loja.toLowerCase()}`}.
            </p>
          )}
          <Falar {...achado} />
        </Janela>
      )}
    </section>
  );
}
