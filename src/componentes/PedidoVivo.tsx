import { Bell, Bike, Check, House, MapPin, Pause, Play, Plus, Star, Store } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { reais } from "../lib/formato";
import dona from "../imagens/dona.webp";
import familia from "../imagens/familia.webp";
import miniBatata from "../imagens/mini-batata.webp";
import miniBurger from "../imagens/mini-burger.webp";
import miniRefri from "../imagens/mini-refri.webp";
import moto from "../imagens/moto.webp";
import porta from "../imagens/porta.webp";
import "./pedido-vivo.css";

/** Atraso, em segundos, dentro da cena. */
const em = (s: number) => ({ "--em": `${s}s` }) as CSSProperties;

/** O dedo que toca no botão. Vai dentro do que ele toca, para ficar sempre no lugar. */
const Toque = ({ s }: { s: number }) => <span className="pv-toque" style={em(s)} />;

/** Um texto que dá lugar a outro no mesmo espaço. */
const Troca = ({ s, de, para }: { s: number; de: ReactNode; para: ReactNode }) => (
  <span className="pv-troca" style={em(s)}><span>{de}</span><span>{para}</span></span>
);

const ITENS: [nome: string, detalhe: string, preco: number, foto: string][] = [
  ["izi Clássico", "Carne e queijo", 2490, miniBurger],
  ["Batata frita", "Porção para um", 1690, miniBatata],
  ["Refrigerante", "Lata gelada", 600, miniRefri],
];
const PEDIDO = ITENS.slice(0, 2); // o terceiro só aparece no cardápio
const ENTREGA = 800;
const PRODUTOS = PEDIDO.reduce((t, i) => t + i[2], 0);

const Topo = ({ titulo, texto, icone }: { titulo: string; texto: string; icone: ReactNode }) => (
  <div className="pv-topo"><span className="pv-logo">{icone}</span><span><b>{titulo}</b><i>{texto}</i></span></div>
);

const Pede = () => (
  <>
    <Topo titulo="izi Burger" texto="Aberta agora" icone="iB" />
    <div className="pv-corpo">
      <b className="pv-titulo">Lanches</b>
      {ITENS.map(([nome, detalhe, preco, foto], i) => (
        <div className="pv-item" key={nome}>
          <img src={foto} alt="" width="200" height="200" />
          <span><b>{nome}</b><i>{detalhe}</i><b className="pv-preco">{reais(preco)}</b></span>
          <span className="pv-mais">{i < 2 ? <><Troca s={1.15 + i * 1.05} de={<Plus />} para="1" /><Toque s={0.8 + i * 1.05} /></> : <Plus />}</span>
        </div>
      ))}
    </div>
    <div className="pv-sacola pv-sobe" style={em(1.25)}>
      <Troca s={3.75} de={<><span>Enviar pedido</span><b>{reais(PRODUTOS + ENTREGA)}</b></>} para={<><Check /><span>Pedido enviado</span></>} />
      <Toque s={3.4} />
    </div>
  </>
);

const Aceita = () => (
  <>
    <Topo titulo="Sua loja" texto="Recebendo pedidos" icone={<Store />} />
    <div className="pv-corpo">
      <b className="pv-titulo">Pedidos</b>
      <div className="pv-cartao pv-chega" style={em(0.9)}>
        <span className="pv-linha"><b className="pv-roxo">Pedido novo</b><b>{reais(PRODUTOS + ENTREGA)}</b></span>
        {PEDIDO.map(([nome]) => <span key={nome}>1x {nome}</span>)}
        <span className="pv-fina"><MapPin /> Marina, no Centro</span>
        <span className="pv-fina pv-certo"><Check /> Pix confirmado</span>
        <span className="pv-botao">
          <Troca s={2.65} de="Aceitar pedido" para={<Troca s={4.25} de="Pronto, chamar motoboy" para={<><Check /> Motoboy chamado</>} />} />
          <Toque s={2.3} /><Toque s={3.9} />
        </span>
      </div>
      <div className="pv-cartao pv-antigo"><span className="pv-linha"><b>Pedido 26</b><span>Em preparo</span></span><span className="pv-fina">2x izi Clássico</span></div>
    </div>
    <div className="pv-aviso" style={em(0.35)}><Bell /><span><b>Pedido novo</b><i>izi Burger, agora</i></span></div>
  </>
);

const Leva = () => (
  <>
    <Topo titulo="Você está online" texto="Recebendo entregas" icone={<Bike />} />
    <div className="pv-mapa">
      <div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path className="pv-rua" d="M-5 26H105M-5 58H105M-5 88H105M20 -5V205M52 -5V205M80 -5V205" />
          <path className="pv-rota" pathLength="1" d="M20 26H52V58H80V88" />
        </svg>
        <span className="pv-ponto" style={{ left: "20%", top: "26%" }}><Store /></span>
        <span className="pv-ponto" style={{ left: "80%", top: "88%" }}><House /></span>
        <span className="pv-anda"><span><Bike /></span></span>
      </div>
    </div>
    <div className="pv-cartao pv-oferta pv-chega" style={em(0.25)}>
      <span className="pv-linha"><b className="pv-roxo">Nova entrega</b></span>
      <span className="pv-linha"><span>Você recebe</span><b className="pv-valor">{reais(ENTREGA)}</b></span>
      <span className="pv-fina"><MapPin /> Da izi Burger ao Centro</span>
      <span className="pv-botao"><Troca s={1.85} de="Aceitar entrega" para={<><Check /> A caminho</>} /><Toque s={1.5} /></span>
    </div>
  </>
);

const Recebe = () => (
  <>
    <Topo titulo="izi Burger" texto="Seu pedido" icone="iB" />
    <div className="pv-corpo">
      <b className="pv-titulo">Acompanhe aqui</b>
      <div className="pv-cartao pv-resumo"><span className="pv-linha"><span>2 itens, no Pix</span><b>{reais(PRODUTOS + ENTREGA)}</b></span></div>
      <div className="pv-etapas">
        {["Pedido aceito", "Em preparo", "Saiu para entrega", "Entregue"].map((e, i) => (
          <span key={e} style={em(0.35 + i * 0.6)}><i><Check /></i>{e}</span>
        ))}
      </div>
      <div className="pv-cartao pv-chega" style={em(2.7)}>
        <b>Como foi o pedido?</b>
        <span className="pv-estrelas">{[0, 1, 2, 3, 4].map((n) => <Star key={n} style={em(3.35 + n * 0.09)} />)}<Toque s={3} /></span>
      </div>
    </div>
  </>
);

const CENAS: { nome: string; foto: string; foco: string; segundos: number; tela: () => ReactNode }[] = [
  { nome: "O cliente pede", foto: familia, foco: "42% 0", segundos: 5.2, tela: Pede },
  { nome: "A loja aceita", foto: dona, foco: "50% 12%", segundos: 5.4, tela: Aceita },
  { nome: "O motoboy leva", foto: moto, foco: "70% 0", segundos: 5.8, tela: Leva },
  { nome: "O pedido chega", foto: porta, foco: "60% 0", segundos: 5.2, tela: Recebe },
];

/**
 * Um pedido inteiro passando no celular, do cardápio até a porta. A barrinha de cada cena é o relógio:
 * quando ela enche, vem a próxima. Assim, pausar a animação pausa tudo junto.
 */
export function PedidoVivo() {
  const [atual, setAtual] = useState(0);
  const [volta, setVolta] = useState(0); // tocar na cena que já está passando recomeça a cena
  const [parado, setParado] = useState(false);
  const [fora, setFora] = useState(false);
  const [fotos, setFotos] = useState(false);
  // Quem pediu menos movimento no aparelho vê as cenas prontas e troca com o dedo.
  const [calmo] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const olho = new IntersectionObserver(([e]) => setFora(!e!.isIntersecting));
    olho.observe(raiz.current!);
    // As outras fotos só vêm depois da primeira, para a página abrir rápido.
    const depois = window.setTimeout(() => setFotos(true), 1200);
    return () => {
      olho.disconnect();
      window.clearTimeout(depois);
    };
  }, []);

  const ir = (i: number) => {
    setAtual(i);
    setVolta((v) => v + 1);
    setFotos(true);
  };
  const { nome, tela: Tela } = CENAS[atual]!;

  return (
    <div className={`cena vivo${parado || fora ? " parado" : ""}`} ref={raiz} role="group" aria-label="Como um pedido acontece no iziFood">
      <div className="pv-fotos" aria-hidden>
        {CENAS.map((c, i) => (i === 0 || fotos) && (
          <img key={c.nome} src={c.foto} alt="" className={i === atual ? "vendo" : undefined} style={{ objectPosition: c.foco }} width="900" height="1350" fetchPriority={i ? "low" : "high"} />
        ))}
      </div>
      <div className="pv-fone" role="img" aria-label={`Exemplo de tela: ${nome.toLowerCase()}`}>
        <div className="pv-tela" key={`${atual}-${volta}`} aria-hidden><Tela /></div>
      </div>
      <div className="pv-legenda">
        <b key={atual}>{nome}</b>
        <div>
          {CENAS.map((c, i) => (
            <button key={c.nome} type="button" aria-label={`Etapa ${i + 1}: ${c.nome}`} aria-current={i === atual ? "step" : undefined} className={i < atual ? "passou" : undefined} onClick={() => ir(i)}>
              <span>{i === atual && <span key={volta} style={{ animationDuration: `${c.segundos}s` }} onAnimationEnd={() => !calmo && ir((i + 1) % CENAS.length)} />}</span>
            </button>
          ))}
        </div>
      </div>
      {!calmo && (
        <button type="button" className="pv-pausa" aria-label={parado ? "Continuar a animação" : "Pausar a animação"} onClick={() => setParado(!parado)}>
          {parado ? <Play /> : <Pause />}
        </button>
      )}
    </div>
  );
}
