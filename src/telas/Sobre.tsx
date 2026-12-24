import { ArrowRight, Check, Plus } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { LinksLegais, Marca } from "../componentes/Base";
import { reais } from "../lib/formato";
import { chamar } from "../lib/supabase";
import type { Precos } from "../lib/tipos";
import burger from "../imagens/burger.webp";
import dona from "../imagens/dona.webp";
import dono from "../imagens/dono.webp";
import familia from "../imagens/familia.webp";
import moto from "../imagens/moto.webp";
import porta from "../imagens/porta.webp";
import telaAcompanhar from "../imagens/tela-acompanhar.webp";
import telaBalcao from "../imagens/tela-balcao.webp";
import telaCatalogo from "../imagens/tela-catalogo.webp";
import telaNovo from "../imagens/tela-novo.webp";
import telaOferta from "../imagens/tela-oferta.webp";
import "./sobre.css";

const CADASTRAR = "/painel?criar=loja";

const CONVERSA = ["Tem cardápio?", "Quanto fica a entrega no Centro?", "Fiz o Pix, caiu aí?", "Já saiu?"];

const PASSOS: [titulo: string, texto: string, tela: string, alt: string][] = [
  ["O cliente pede", "Abre o link da sua loja, escolhe e envia. Não baixa nada nem cria conta.", telaCatalogo, "Cardápio da loja no celular, com fotos e preços"],
  ["A loja aceita", "O celular toca. Itens, endereço e pagamento chegam juntos, num cartão só.", telaNovo, "Pedido novo na tela da loja, com o botão Aceitar pedido"],
  ["Ficou pronto, chamou", "Só aí o entregador é avisado. Ele vê o valor e o bairro antes de aceitar.", telaOferta, "Entrega disponível na tela do entregador, com o valor que ele recebe"],
  ["O cliente acompanha", "Cada etapa aparece no celular dele. Ninguém precisa perguntar se já saiu.", telaAcompanhar, "Cliente vendo que o pedido saiu para entrega"],
];

const MAIS: [string, string][] = [
  ["Cartão fidelidade", "Depois de tantos pedidos, um desconto. Você escolhe quantos e quanto."],
  ["Cupom", "Um código com prazo para divulgar nas redes."],
  ["Retirada e hora marcada", "O cliente busca no balcão ou agenda para mais tarde."],
  ["Comanda impressa", "Letra grande para a cozinha, em bobina de 58 ou 80 mm."],
  ["Resumo de vendas", "O dia, a semana, o mês, os mais vendidos e a planilha para o contador."],
  ["Equipe e filiais", "Gerente e atendente com login próprio. Várias lojas na mesma conta."],
];

const DUVIDAS: [string, ReactNode][] = [
  ["Preciso baixar algum aplicativo?", "Não. O iziFood abre no navegador do celular, do tablet ou do computador. Dá para deixar o ícone na tela inicial e receber os avisos dos pedidos."],
  ["Trabalho sem equipe. Serve para mim?", "Serve. Um celular basta para receber, preparar e acompanhar tudo. Gerente e atendente são opcionais."],
  ["Já tenho motoboy. Preciso usar os do iziFood?", "Não. Você pode levar os pedidos, chamar só os seus entregadores ou chamar quem estiver online na cidade."],
  ["Tem entregador na minha cidade?", "Depende de quantos já se cadastraram aí. Se ainda forem poucos, comece com os seus. É só enviar um convite pelo app."],
  ["Como o dinheiro chega para mim?", "O Pix cai direto na sua chave. Cartão passa na sua maquininha, na entrega ou no balcão. O iziFood não segura o seu dinheiro. Se você ligar o Pix automático, que confirma o pagamento sozinho, o Mercado Pago cobra a taxa dele por Pix recebido."],
  ["O iziFood emite nota fiscal?", "Ainda não. Você continua emitindo por onde já emite, e baixa a planilha de vendas do mês para o contador."],
  ["E se eu quiser sair?", "Você exclui a conta pelo próprio app. Se houver fatura em aberto, ela continua valendo."],
];

type Tabela = Precos & { dias_gratis: number };
const inteiro = (centavos: number) => reais(Math.round(centavos / 100) * 100).replace(/,00$/, "");

function Regua(props: { rotulo: string; valor: number; texto: string; de: number; ate: number; passo: number; aoMudar: (n: number) => void }) {
  return (
    <label className="regua">
      <span>{props.rotulo}<b aria-hidden>{props.texto}</b></span>
      <input type="range" min={props.de} max={props.ate} step={props.passo} value={props.valor} aria-valuetext={props.texto}
        style={{ "--parte": `${((props.valor - props.de) / (props.ate - props.de)) * 100}%` } as React.CSSProperties}
        onChange={(e) => props.aoMudar(Number(e.target.value))} />
    </label>
  );
}

function Conta({ precos }: { precos: Tabela }) {
  const [pedidos, setPedidos] = useState(200);
  const [valor, setValor] = useState(45);
  const [atual, setAtual] = useState(20);
  const vendas = pedidos * valor * 100;
  const aqui = precos.mensalidade_centavos + (vendas * precos.comissao_bps) / 10000;
  const la = (vendas * atual) / 100;
  const sobra = la - aqui;
  return (
    <div className="conta-sobre">
      <h3>Faça a conta da sua loja</h3>
      <Regua rotulo="Pedidos por mês" valor={pedidos} texto={String(pedidos)} de={20} ate={1000} passo={10} aoMudar={setPedidos} />
      <Regua rotulo="Valor médio, sem a entrega" valor={valor} texto={`R$ ${valor}`} de={10} ate={150} passo={5} aoMudar={setValor} />
      <Regua rotulo="Comissão que você paga hoje" valor={atual} texto={`${atual}%`} de={0} ate={35} passo={1} aoMudar={setAtual} />
      <dl>
        <div><dt>Hoje, só de comissão</dt><dd>{inteiro(la)}</dd></div>
        <div><dt>No iziFood, com a mensalidade</dt><dd>{inteiro(aqui)}</dd></div>
      </dl>
      <p className="sobra" aria-live="polite">
        {sobra > 0 ? <>Ficam <b>{inteiro(sobra)}</b> a mais por mês na sua loja.</>
          : atual === 0 ? <>Por <b>{inteiro(aqui / pedidos)}</b> por pedido, o iziFood cuida de tudo, do link à entrega.</>
          : <>Com esses números, o que você usa hoje sai mais barato.</>}
      </p>
    </div>
  );
}

/** Página para divulgar: explica o iziFood para a loja, para quem entrega e para quem pede. */
export function Sobre() {
  const [precos, setPrecos] = useState<Tabela | null>(null);
  const [barra, setBarra] = useState(false);
  const topo = useRef<HTMLElement>(null);
  const fim = useRef<HTMLElement>(null);

  const [carregou, setCarregou] = useState(false);
  useEffect(() => void chamar<Tabela>("precos").then(setPrecos, () => {}).finally(() => setCarregou(true)), []);
  // Links como /sobre#entregar. A página chega depois do endereço, então o navegador não acha a seção
  // sozinho, e o preço muda a altura do que vem antes dela.
  useEffect(() => {
    const secao = window.location.hash.slice(1);
    if (secao) document.getElementById(secao)?.scrollIntoView({ behavior: "instant" });
  }, [carregou]);
  useEffect(() => {
    const antes = document.title;
    document.title = "iziFood: seu delivery, com o seu nome";
    // Sem isto, a rolagem suave da página faria a subida aparecer.
    const subir = () => window.scrollTo({ top: 0, behavior: "instant" });
    if (!window.location.hash) subir();
    return () => {
      document.title = antes;
      subir();
    };
  }, []);
  // O botão fixo do celular só aparece quando nenhum dos outros está à vista.
  useEffect(() => {
    const vistos = new Set<Element>();
    const olho = new IntersectionObserver((entradas) => {
      for (const e of entradas) e.isIntersecting ? vistos.add(e.target) : vistos.delete(e.target);
      setBarra(!vistos.size);
    }, { rootMargin: "-80px 0px 0px" }); // o que está atrás do cabeçalho não conta
    for (const parte of [topo.current!, fim.current!]) olho.observe(parte);
    return () => olho.disconnect();
  }, []);

  const gratis = precos?.dias_gratis ? `${precos.dias_gratis} dias grátis. Não pedimos cartão.` : "Você se cadastra em poucos minutos.";
  const comissao = precos ? `${(precos.comissao_bps / 100).toLocaleString("pt-BR")}%` : "";

  return (
    <div className="sobre">
      <header className="sobre-topo">
        <Link to="/" aria-label="Página inicial"><Marca /></Link>
        <nav aria-label="Nesta página">
          <a href="#como-funciona">Como funciona</a>
          <a href="#preco">Preço</a>
          <a href="#entregar">Quero entregar</a>
          <a href="#duvidas">Dúvidas</a>
        </nav>
        <Link className="botao secundario pequeno" to="/painel">Entrar</Link>
      </header>

      <main>
        <section className="abertura" ref={topo}>
          <div>
            <h1>Seu delivery, com o seu nome</h1>
            <p>O cliente pede pelo link da sua loja. A cozinha recebe na hora, e o motoboy só é chamado quando o pedido está pronto.</p>
            <div className="chamadas">
              <Link className="botao principal" to={CADASTRAR}>Cadastrar minha loja</Link>
              <a className="botao claro" href="#como-funciona">Ver como funciona</a>
            </div>
            <small>{gratis}</small>
          </div>
          <div className="cena">
            <img className="gente" src={dona} alt="Ilustração de uma dona de lanchonete sorrindo, de avental roxo" width="900" height="1350" fetchPriority="high" />
            <img className="fone" src={telaNovo} alt="Pedido novo de R$ 49,80 na tela da loja" width="600" height="1230" />
          </div>
        </section>

        <section className="aperto">
          <img src={dono} alt="Ilustração de um dono de lanchonete anotando pedido com o telefone preso no ombro" width="800" height="1200" loading="lazy" />
          <div>
            <h2>Sexta à noite, a chapa cheia e o celular não para</h2>
            <ul aria-label="Mensagens que a loja recebe">{CONVERSA.map((m) => <li key={m}>{m}</li>)}</ul>
            <p>No iziFood, o cliente vê o cardápio, a taxa do bairro dele, o Pix com o valor certo e onde o pedido está. Você só cozinha.</p>
          </div>
        </section>

        <section className="caminho" id="como-funciona">
          <header>
            <h2>Siga um pedido, do link até a porta</h2>
            <p>É o mesmo pedido em quatro celulares diferentes.</p>
          </header>
          <ol tabIndex={0} aria-label="Etapas do pedido">
            {PASSOS.map(([titulo, texto, tela, alt], i) => (
              <li key={titulo}>
                <h3><span aria-hidden>{i + 1}</span>{titulo}</h3>
                <p>{texto}</p>
                <div><img src={tela} alt={alt} width="600" height="1230" loading="lazy" /></div>
              </li>
            ))}
          </ol>
          <small>Telas do app com dados de exemplo.</small>
        </section>

        <section className="link-seu">
          <div>
            <h2>Um link só da sua loja</h2>
            <p className="endereco-grande"><span>izifood.app/</span><b>sua-loja</b></p>
            <p>Quem abre vê o seu logo, a sua cor e o seu cardápio. Nenhum concorrente ao lado.</p>
            <ul className="certos">
              <li><Check />Coloque no Instagram, no WhatsApp e no Google</li>
              <li><Check />Imprima o QR Code para o balcão e a embalagem</li>
              <li><Check />Apareça também na busca de lojas da sua cidade</li>
            </ul>
          </div>
          <img src={burger} alt="Hambúrguer duplo com queijo derretido e cebola caramelizada" width="800" height="800" loading="lazy" />
        </section>

        <section className="quem-entrega">
          <img src={porta} alt="Ilustração de um entregador deixando a sacola na porta de um cliente" width="800" height="1200" loading="lazy" />
          <div>
            <h2>Quem leva, você escolhe em cada pedido</h2>
            <dl>
              <div><dt>Você mesmo</dt><dd>Toque em “Nós vamos levar”. O cliente acompanha do mesmo jeito.</dd></div>
              <div><dt>Seus motoboys</dt><dd>Convide quem já entrega para você, e só eles recebem o chamado.</dd></div>
              <div><dt>Entregadores da cidade</dt><dd>Quem estiver online recebe o aviso. O primeiro que aceitar vai buscar.</dd></div>
            </dl>
          </div>
        </section>

        <section className="no-balcao">
          <div>
            <h2>O balcão entra na mesma conta</h2>
            <p>Toque nos produtos, diga a mesa ou o nome e mande para a cozinha. O troco sai calculado, e a venda do balcão não paga comissão.</p>
          </div>
          <img src={telaBalcao} alt="Modo Balcão no computador, com os produtos em botões e o pedido da mesa 5 ao lado" width="1400" height="942" loading="lazy" />
          <dl>{MAIS.map(([titulo, texto]) => <div key={titulo}><dt>{titulo}</dt><dd>{texto}</dd></div>)}</dl>
        </section>

        <section className="preco-sobre" id="preco">
          <div>
            <h2>{precos?.dias_gratis ? `Comece com ${precos.dias_gratis} dias grátis` : "Quanto custa"}</h2>
            {precos ? (
              <>
                <p>Eles contam a partir da aprovação da loja. Depois:</p>
                <p className="valores">
                  {precos.mensalidade_centavos > 0 && <span><b>{reais(precos.mensalidade_centavos)}</b>por mês</span>}
                  {precos.comissao_bps > 0 && <span><b>{comissao}</b>dos produtos vendidos pelo link</span>}
                </p>
              </>
            ) : <p>O preço aparece no cadastro, antes de você confirmar.</p>}
            <p className="sem-comissao">Não pagam comissão:</p>
            <ul className="certos">
              <li><Check />A taxa de entrega</li>
              <li><Check />As vendas do balcão</li>
              <li><Check />Os pedidos que você registra à mão</li>
            </ul>
            <Link className="botao principal" to={CADASTRAR}>Cadastrar minha loja</Link>
          </div>
          {precos && <Conta precos={precos} />}
        </section>

        <section className="entregar" id="entregar">
          <div>
            <h2>Faz entrega? Veja o valor antes de aceitar</h2>
            <p>De moto, carro, bicicleta ou a pé. Você fica online quando quer e recusa sem punição.</p>
            <ul className="certos">
              <li><Check />O valor da entrega é todo seu, o iziFood não desconta nada</li>
              <li><Check />Quando a loja chama, o pedido já está pronto</li>
              <li><Check />Rota, contato do cliente e troco na mesma tela</li>
            </ul>
            <Link className="botao escuro" to="/painel?criar=entregador">Quero entregar</Link>
            <small>Para maiores de 18 anos. De moto ou carro, com CNH em dia.</small>
          </div>
          <img src={moto} alt="Ilustração de uma entregadora de capacete na moto, olhando o celular no guidão" width="900" height="1350" loading="lazy" />
        </section>

        <section className="so-pedir">
          <img src={familia} alt="Ilustração de uma família rindo e comendo na mesa da cozinha" width="900" height="1350" loading="lazy" />
          <div>
            <h2>Só bateu a fome?</h2>
            <p>Escolha uma loja da sua cidade e peça. Não precisa criar conta.</p>
            <Link className="botao secundario" to="/">Ver as lojas <ArrowRight /></Link>
          </div>
        </section>

        <section className="duvidas" id="duvidas">
          <h2>Dúvidas de quem está começando</h2>
          <div>
            {DUVIDAS.map(([pergunta, resposta]) => (
              <details key={pergunta}>
                <summary>{pergunta}<Plus aria-hidden /></summary>
                <p>{resposta}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="fecho" ref={fim}>
          <h2>O próximo pedido pode vir pelo seu link</h2>
          <p>Crie a conta, monte o cardápio e envie para aprovação. Quando liberar, é só divulgar.</p>
          <Link className="botao principal" to={CADASTRAR}>Cadastrar minha loja</Link>
          <small>{gratis}</small>
        </section>
      </main>

      <footer><Marca /><LinksLegais /></footer>
      <div className={barra ? "barra-fixa visivel" : "barra-fixa"} inert={!barra}>
        <Link className="botao principal" to={CADASTRAR}>Cadastrar minha loja</Link>
      </div>
    </div>
  );
}
