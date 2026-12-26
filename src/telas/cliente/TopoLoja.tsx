import {
  ArrowLeft, Bike, CalendarClock, ChevronRight, Clock, CreditCard, Gift, MapPin, QrCode, Share2, ShoppingBag, Star, Store, Ticket,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";
import { Janela } from "../../componentes/Base";
import { Estrelas, media } from "../../componentes/Estrelas";
import { Foto } from "../../componentes/Foto";
import { enderecoDo } from "../../lib/apps";
import { reais } from "../../lib/formato";
import { ondeEntrega, taxasDe } from "../../lib/preco";
import { urlDaFoto } from "../../lib/supabase";
import type { Cardapio } from "../../lib/tipos";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** "23:00", quando a loja abre e fecha sozinha. O turno que vira a noite ainda é o do dia anterior. */
function fechaAs({ horarios }: Cardapio) {
  if (!horarios) return "";
  const agora = new Date();
  const hora = agora.toTimeString().slice(0, 5);
  const ontem = horarios[(agora.getDay() + 6) % 7];
  if (ontem && ontem.fecha < ontem.abre && hora < ontem.fecha) return ontem.fecha;
  return horarios[agora.getDay()]?.fecha ?? "";
}

/** "R$ 5,00", ou "R$ 5 a R$ 12" quando muda de um lugar para outro. */
function taxaResumida(loja: Cardapio) {
  const taxas = ondeEntrega(loja).flatMap(taxasDe);
  const [menor, maior] = [Math.min(...taxas), Math.max(...taxas)];
  if (menor === maior) return menor ? reais(menor) : "Grátis";
  const curto = (n: number) => reais(n).replace(",00", "");
  return `${menor ? curto(menor) : "Grátis"} a ${curto(maior)}`;
}

/** As fotos do cardápio se revezam na capa. No computador ficam lado a lado. Sem foto, fica a cor da loja. */
function Capa({ fotos }: { fotos: string[] }) {
  const [atual, setAtual] = useState(0);
  // Uma por vez: a próxima só é baixada quando a capa já está à vista.
  const [vistas, setVistas] = useState(() => (matchMedia("(min-width: 960px)").matches ? fotos.length : 1));
  const total = fotos.length;
  useEffect(() => {
    if (total < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const adianta = setTimeout(() => setVistas(total), 1500);
    const troca = setInterval(() => !document.hidden && setAtual((n) => (n + 1) % total), 5000);
    return () => { clearTimeout(adianta); clearInterval(troca); };
  }, [total]);
  return (
    <div className={`tl-capa ${total ? "" : "lisa"}`} aria-hidden>
      {fotos.slice(0, vistas).map((f, i) => <img key={f} src={urlDaFoto(f)} alt="" className={i === atual ? "atual" : ""} />)}
    </div>
  );
}

function Compartilhar({ loja }: { loja: Cardapio }) {
  const [copiado, setCopiado] = useState(false);
  async function mandar() {
    const url = `${enderecoDo("cliente")}/${loja.slug}`;
    try {
      if (navigator.share) return await navigator.share({ title: loja.nome, url });
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch { /* fechou a janela de compartilhar */ }
  }
  return (
    <button className="tl-redondo" onClick={() => void mandar()} aria-label="Compartilhar esta loja">
      <Share2 aria-hidden />{copiado && <span role="status">Link copiado</span>}
    </button>
  );
}

const Dado = ({ icone, valor, texto, aoAbrir }: { icone: ReactNode; valor: ReactNode; texto: string; aoAbrir: () => void }) => (
  <button className="tl-dado" onClick={aoAbrir}>{icone}<b>{valor}</b><span>{texto}</span></button>
);

export function TopoLoja({ loja, voltar }: { loja: Cardapio; voltar: string | null }) {
  const [aberto, setAberto] = useState(false);
  const abrir = () => setAberto(true);
  const { avaliacao, tempo, fidelidade } = loja;
  const fotos = [...new Set(loja.produtos.flatMap((p) => p.foto ?? []))].slice(0, 5);
  const fecha = fechaAs(loja);
  const outras = loja.cidades.length;
  return (
    <header className="topo-loja">
      <Capa fotos={fotos} />
      <div className="tl-acoes">
        {voltar && <Link to={voltar} className="tl-redondo" aria-label="Todas as lojas"><ArrowLeft aria-hidden /></Link>}
        <Compartilhar loja={loja} />
      </div>
      <div className="tl-corpo">
        <div className="tl-nome">
          {loja.logo && <Foto caminho={loja.logo} />}
          <div>
            <h1>{loja.nome}</h1>
            <p>{loja.categoria}, {loja.cidade}</p>
          </div>
        </div>
        <div className={`tl-situacao ${loja.aberta ? "aberta" : ""}`}>
          <p><b>{loja.aberta ? "Aberta agora" : loja.pausada ? "Em pausa" : "Fechada"}</b> {loja.aberta ? fecha && `até ${fecha}` : loja.abre && `${loja.pausada ? "volta" : "abre"} ${loja.abre}`}</p>
          <button className="botao texto" onClick={abrir} aria-label="Ver horários, entrega e avaliações">Ver mais <ChevronRight aria-hidden /></button>
        </div>
        {loja.descricao && <p className="tl-sobre">{loja.descricao}</p>}
        <div className="tl-dados">
          <Dado aoAbrir={abrir} icone={<Star aria-hidden className={avaliacao ? "cheia" : ""} />} valor={avaliacao ? media(avaliacao.media) : "Nova"}
            texto={avaliacao ? `${avaliacao.total} avaliações` : "ainda sem nota"} />
          {tempo && <Dado aoAbrir={abrir} icone={<Clock aria-hidden />} valor={`${tempo.de} a ${tempo.ate} min`} texto="costuma chegar" />}
          <Dado aoAbrir={abrir} icone={<Bike aria-hidden />} valor={taxaResumida(loja)} texto="entrega" />
          {!tempo && loja.minimo_centavos > 0 && <Dado aoAbrir={abrir} icone={<ShoppingBag aria-hidden />} valor={reais(loja.minimo_centavos)} texto="pedido mínimo" />}
        </div>
        <div className="tl-selos">
          {loja.tem_cupom && <span className="destaque"><Ticket aria-hidden /> Aceita cupom</span>}
          {fidelidade && <span className="destaque"><Gift aria-hidden /> {fidelidade.porcento}% de desconto a cada {fidelidade.pedidos} pedidos</span>}
          {tempo && loja.minimo_centavos > 0 && <span><ShoppingBag aria-hidden /> Mínimo {reais(loja.minimo_centavos)}</span>}
          {loja.retirada && <span><Store aria-hidden /> Dá para buscar na loja</span>}
          {loja.agenda && <span><CalendarClock aria-hidden /> Aceita hora marcada</span>}
          {outras > 0 && <span><MapPin aria-hidden /> Entrega em {outras + 1} cidades</span>}
          {loja.aceita_pix && <span><QrCode aria-hidden /> Pix</span>}
          <span><CreditCard aria-hidden /> Cartão</span>
        </div>
      </div>
      {aberto && <SobreALoja loja={loja} aoFechar={() => setAberto(false)} />}
    </header>
  );
}

function SobreALoja({ loja, aoFechar }: { loja: Cardapio; aoFechar: () => void }) {
  const { avaliacao, notas, horarios, tempo } = loja;
  const hoje = new Date().getDay();
  const pagamentos = [
    loja.aceita_pix && "Pix", loja.aceita_credito && "Cartão de crédito no app", `Cartão na entrega${loja.retirada ? " ou na loja" : ""}`, "Dinheiro",
  ].filter(Boolean);
  return (
    <Janela titulo={loja.nome} aoFechar={aoFechar}>
      <div className="tl-tudo">
        <section>
          <h2>Avaliações</h2>
          {avaliacao ? (
            <div className="tl-notas">
              <div><strong>{media(avaliacao.media)}</strong><Estrelas nota={Math.round(avaliacao.media)} /><span>{avaliacao.total} avaliações</span></div>
              {notas && (
                <ul>
                  {notas.map((n, i) => (
                    <li key={i}>
                      <span aria-label={i === 4 ? "1 estrela" : `${5 - i} estrelas`}>{5 - i}<Star aria-hidden /></span>
                      <i aria-hidden><i style={{ width: `${(n / avaliacao.total) * 100}%` }} /></i><span>{n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : <p>A nota aparece depois de 5 avaliações. Só avalia quem pediu e recebeu.</p>}
        </section>
        <section>
          <h2>Horário</h2>
          {horarios ? (
            <dl className="tl-lista">
              {DIAS.map((dia, i) => (
                <div key={dia} className={i === hoje ? "hoje" : ""}><dt>{dia}{i === hoje && " (hoje)"}</dt><dd>{horarios[i] ? `${horarios[i].abre} às ${horarios[i].fecha}` : "Fechada"}</dd></div>
              ))}
            </dl>
          ) : <p>{loja.aberta ? "Aberta agora." : "Fechada agora."} Esta loja não tem horário fixo.</p>}
        </section>
        <section>
          <h2>Entrega</h2>
          {tempo && <p>Os últimos pedidos chegaram em {tempo.de} a {tempo.ate} minutos.</p>}
          {loja.minimo_centavos > 0 && <p>Pedido mínimo de {reais(loja.minimo_centavos)}.</p>}
          {ondeEntrega(loja).map((c) => (
            <div key={c.chave} className="tl-cidade">
              <h3>{c.cidade}</h3>
              <dl className="tl-lista">
                {(c.bairros.length ? c.bairros : [{ nome: "Cidade toda", preco_centavos: c.taxa }]).map((b) => (
                  <div key={b.nome}><dt>{b.nome}</dt><dd>{b.preco_centavos ? reais(b.preco_centavos) : "Grátis"}</dd></div>
                ))}
              </dl>
            </div>
          ))}
        </section>
        {loja.retirada && loja.endereco && <section><h2>Buscar na loja</h2><p>{loja.endereco}, {loja.cidade}</p></section>}
        <section><h2>Pagamento</h2><p>{pagamentos.join(", ")}</p></section>
      </div>
    </Janela>
  );
}
