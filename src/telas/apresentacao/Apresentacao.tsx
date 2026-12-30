import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { Marca } from "../../componentes/Base";
import { Simulador } from "../../componentes/Simulador";
import { enderecoDo } from "../../lib/apps";
import { comCodigo, meuCodigo } from "../../lib/indicacao";
import { useTema } from "../../lib/cores";
import { porcento, reais } from "../../lib/formato";
import type { Cenario, Tabela } from "../../lib/simulador";
import type { Visita } from "../../lib/visitas";
import { EXEMPLOS } from "./exemplos";
import { enderecoDa, Logo, TelaAcompanhar, TelaCardapio, TelaPedido } from "./Telas";

const MAIS: [string, string][] = [
  ["Cartão fidelidade e cupom", "Você escolhe a regra e o desconto. O cliente tem motivo para voltar."],
  ["Balcão e mesa", "Toque nos produtos, mande para a cozinha e veja o troco. Sem comissão."],
  ["Taxa por bairro e por cidade", "Entrega na cidade vizinha? Cada lugar com o seu valor."],
  ["Comanda impressa", "Letra grande para a cozinha, em bobina de 58 ou 80 mm."],
  ["Resumo de vendas", "O dia, a semana, o mês e os mais vendidos. A planilha vai para o contador."],
  ["Equipe e filiais", "Opcional. Gerente e atendente com login próprio, várias lojas na mesma conta."],
];

function QrCode({ link }: { link: string }) {
  const desenho = useMemo(() => {
    const { data, size } = encode(link, { border: 2 });
    return { size, d: data.flatMap((linha, y) => linha.map((cheio, x) => (cheio ? `M${x} ${y}h1v1h-1z` : ""))).join("") };
  }, [link]);
  return <svg className="ap-qr" viewBox={`0 0 ${desenho.size} ${desenho.size}`} role="img" aria-label="QR Code para cadastrar a loja"><path fill="#fff" d={`M0 0h${desenho.size}v${desenho.size}H0z`} /><path fill="#000" d={desenho.d} /></svg>;
}

const Certos = ({ itens }: { itens: ReactNode[] }) => <ul className="ap-certos">{itens.map((t, i) => <li key={i}><Check />{t}</li>)}</ul>;

/** A apresentação que o representante abre na frente do dono, com a cara da loja dele. */
export function Apresentacao(props: { visita: Visita; precos: Tabela | null; aoSair: () => void; aoSimular: (c: Cenario) => void }) {
  const { visita: v, precos, aoSair } = props;
  useTema(v.cor);
  const trilho = useRef<HTMLDivElement>(null);
  const [atual, setAtual] = useState(0);
  const { hoje, taxa } = v.cenario;
  const e = EXEMPLOS[v.tipo];
  const cadastro = comCodigo(`${enderecoDo("loja")}/painel?criar=loja`, meuCodigo());
  const recado = `Oi! Aqui está o iziFood que mostrei para ${v.nome}. Para criar a loja: ${cadastro} E para refazer a conta: ${comCodigo(`${enderecoDo("cliente")}/sobre#simular`, meuCodigo())}`;

  const telas: [string, string, ReactNode][] = [
    ["Abertura", "capa", (
      <>
        <div>
          <Logo visita={v} />
          <h1>{v.nome}: vender por delivery ficou izi</h1>
          <p>O cliente pede pelo link. Você aceita com um toque, prepara e chama o motoboy.</p>
          <span className="ap-por">Feito com <Marca /></span>
        </div>
        <img className="ap-foto" src={e.foto} alt="" />
      </>
    )],
    ["Como é hoje", "clara", hoje === "app" ? (
      <>
        <div>
          <h2>De cada R$ 100 vendidos no aplicativo, quanto chega na sua loja?</h2>
          <p>Tem a comissão, a taxa do pagamento e a mensalidade. E o cliente que pediu é do aplicativo, não seu.</p>
        </div>
        <div className="ap-cem">
          <b>R$ {100 - taxa}</b><span>chegam para você, se o aplicativo ficar com {taxa}%</span>
          <i><i style={{ width: `${100 - taxa}%` }} /></i>
        </div>
      </>
    ) : hoje === "nada" ? (
      <>
        <div>
          <h2>Quem está em casa com fome não chega até o balcão</h2>
          <p>Com a entrega, a loja vende também para quem não vai sair hoje. E dá para começar com a equipe que você já tem.</p>
        </div>
        <Certos itens={["O cardápio vira um link para mandar aos clientes", "O entregador é chamado só quando tem pedido", "Dá para fazer a entrega só no horário que você quiser"]} />
      </>
    ) : (
      <>
        <div>
          <h2>Sexta à noite, e o celular da loja não para</h2>
          <p>Enquanto alguém responde, a cozinha espera. E quem não teve resposta pede em outro lugar.</p>
        </div>
        <ul className="ap-conversa" aria-label="Mensagens que a loja recebe">
          {["Tem cardápio?", "Quanto fica a entrega no Centro?", "Fiz o Pix, caiu aí?", "Já saiu?"].map((m) => <li key={m}>{m}</li>)}
        </ul>
      </>
    )],
    ["Sua página", "forte", (
      <>
        <div>
          <h2>Esta é a página de {v.nome}</h2>
          <p className="ap-endereco">izifood.app/<b>{enderecoDa(v)}</b></p>
          <Certos itens={["Seu logo, sua cor e seu cardápio, sem concorrente ao lado", "O cliente pede sem baixar nada e sem criar conta", "Para o Instagram, o WhatsApp e o QR Code da embalagem", "A loja também aparece para quem procura na cidade"]} />
        </div>
        <TelaCardapio visita={v} />
      </>
    )],
    ["O pedido", "clara", (
      <>
        <div>
          <h2>O pedido chega pronto para a cozinha</h2>
          <Certos itens={["O celular toca, mesmo com o app fechado", "Itens, observação, endereço e pagamento no mesmo cartão", "O cliente que paga em dinheiro diz para quanto quer o troco", "Um toque para aceitar, outro para avisar que ficou pronto"]} />
        </div>
        <TelaPedido visita={v} />
      </>
    )],
    ["A entrega", "lilas", (
      <>
        <div>
          <h2>Quem leva, você escolhe em cada pedido</h2>
          <dl className="ap-lista">
            <div><dt>Você mesmo</dt><dd>Toque em “Nós vamos levar”.</dd></div>
            <div><dt>Os seus motoboys</dt><dd>Só eles recebem o chamado.</dd></div>
            <div><dt>Entregadores da cidade</dt><dd>O primeiro que aceitar vai buscar.</dd></div>
          </dl>
          <p>O entregador só é chamado com o pedido pronto. O cliente vê cada etapa e para de perguntar se já saiu.</p>
        </div>
        <TelaAcompanhar visita={v} />
      </>
    )],
    ["O dinheiro", "forte", (
      <>
        <div>
          <h2>O dinheiro cai direto na conta da loja</h2>
          <p>O iziFood não segura o valor da venda nem marca dia para repassar.</p>
        </div>
        <dl className="ap-lista">
          <div><dt>Pix na sua chave</dt><dd>O cliente recebe o código com o valor certo. Você confere e confirma.</dd></div>
          <div><dt>Pix que se confirma sozinho</dt><dd>Ligue a sua conta do Mercado Pago. Ele cobra a taxa dele por Pix recebido.</dd></div>
          <div><dt>Cartão e dinheiro</dt><dd>Na sua maquininha ou na mão, na entrega ou no balcão.</dd></div>
          <div><dt>Cartão de crédito no app</dt><dd>Se você quiser, com a mesma conta do Mercado Pago, que cobra a taxa dele por venda.</dd></div>
        </dl>
      </>
    )],
    ["Tudo junto", "clara larga", (
      <>
        <h2>E o que mais vem junto, sem pagar à parte</h2>
        <dl className="ap-grade">{MAIS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
      </>
    )],
    ...(precos ? [
      ["A conta", "lilas larga", (
        <>
          <h2>A conta de {v.nome}</h2>
          <Simulador precos={precos} inicial={v.cenario} aoMudar={props.aoSimular} />
        </>
      )] as [string, string, ReactNode],
      ["O preço", "forte", (
        <>
          <div>
            <h2>{precos.dias_gratis ? `${precos.dias_gratis} dias grátis para testar` : "Quanto custa"}</h2>
            <p>Contam a partir da aprovação da loja, sem pedir cartão. Depois:</p>
            <p className="ap-valores"><span><b>{reais(precos.mensalidade_centavos)}</b>por mês</span><span><b>{porcento(precos.comissao_bps)}</b>só nos pedidos que vêm da lista do iziFood</span></p>
          </div>
          <div>
            <h3>Não pagam comissão</h3>
            <Certos itens={["Os pedidos pelo seu link e pelas suas redes", "As vendas do balcão e das mesas", "Os pedidos que você registra à mão", "A taxa de entrega"]} />
            <p>Uma fatura por mês, paga por Pix no próprio app. Se não servir, você mesmo exclui a conta.</p>
          </div>
        </>
      )] as [string, string, ReactNode],
    ] : []),
    ["Começar", "capa", (
      <>
        <div>
          <h2>{v.nome} no ar em quatro passos</h2>
          <ol className="ap-passos">
            <li><b>Crie a conta</b> com nome, telefone e endereço</li>
            <li><b>Monte o cardápio</b> com fotos, preços e taxa de entrega</li>
            <li><b>Aguarde a aprovação</b>, o iziFood confere e avisa</li>
            <li><b>Divulgue o link</b> e receba o primeiro pedido</li>
          </ol>
        </div>
        <div className="ap-cadastro">
          <QrCode link={cadastro} />
          <p>Aponte a câmera do seu celular para criar a loja agora.</p>
          <a className="botao principal" href={`https://wa.me/?text=${encodeURIComponent(recado)}`} target="_blank" rel="noreferrer">Enviar o link no WhatsApp</a>
        </div>
      </>
    )],
  ];
  const total = telas.length;

  const ir = (n: number) => trilho.current?.children[Math.max(0, Math.min(total - 1, n))]?.scrollIntoView({ inline: "start", block: "nearest" });
  // Qual tela está à vista: vale para o dedo, para as setas e para o teclado.
  useEffect(() => {
    const olho = new IntersectionObserver((vistas) => {
      for (const x of vistas) {
        x.target.toggleAttribute("inert", !x.isIntersecting);
        if (x.isIntersecting) {
          x.target.classList.add("vista");
          setAtual([...trilho.current!.children].indexOf(x.target));
        }
      }
    }, { root: trilho.current, threshold: 0.55 });
    for (const t of trilho.current!.children) olho.observe(t);
    return () => olho.disconnect();
  }, [total]);
  useEffect(() => {
    const tecla = (x: KeyboardEvent) => {
      if ((x.target as HTMLElement).matches?.("input")) return;
      if (["ArrowRight", "PageDown"].includes(x.key)) ir(atual + 1);
      else if (["ArrowLeft", "PageUp"].includes(x.key)) ir(atual - 1);
      else if (x.key === "Escape") aoSair();
      else return;
      x.preventDefault();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  return (
    <div className="apresentacao" style={v.cor ? ({ "--destaque": "#fff" } as CSSProperties) : undefined}>
      <div className="ap-trilho" ref={trilho}>
        {telas.map(([nome, classe, conteudo]) => (
          <section key={nome} className={`ap-tela ${classe}`} aria-label={nome}><div>{conteudo}</div></section>
        ))}
      </div>
      <nav className="ap-controle" aria-label="Telas da apresentação">
        <button className="icone" onClick={aoSair} aria-label="Sair da apresentação"><X /></button>
        <span><b>{telas[atual]![0]}</b><small>{atual + 1} de {total}</small></span>
        <button className="icone" onClick={() => ir(atual - 1)} disabled={atual === 0} aria-label="Tela anterior"><ArrowLeft /></button>
        <button className="botao principal pequeno" onClick={() => (atual === total - 1 ? aoSair() : ir(atual + 1))}>
          {atual === total - 1 ? "Terminar" : <>Próxima <ArrowRight /></>}
        </button>
        <i style={{ scale: `${(atual + 1) / total} 1` }} aria-hidden />
      </nav>
    </div>
  );
}
