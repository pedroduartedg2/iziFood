import { Pencil, Play, Plus, Trash2 } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { Link } from "react-router";
import { Campo, Marca } from "../componentes/Base";
import { CampoCor } from "../componentes/CampoCor";
import { Escolha } from "../componentes/Campos";
import { Formulario } from "../componentes/Formulario";
import { corDoLogo, tema } from "../lib/cores";
import { CENARIO, type Cenario, HOJE } from "../lib/simulador";
import { usePrecos } from "../lib/usePrecos";
import { guardarVisitas, lerVisitas, reduzirLogo, type Visita } from "../lib/visitas";
import { Apresentacao } from "./apresentacao/Apresentacao";
import { EXEMPLOS, type TipoDeLoja } from "./apresentacao/exemplos";
import { Logo } from "./apresentacao/Telas";
import "./apresentacao/apresentacao.css";

const ROTEIRO: [string, string][] = [
  ["Abertura", "Diga quem é e peça licença para mostrar uma coisa feita com a cara da loja. Deixe a pessoa ver o nome dela na tela antes de falar."],
  ["Como é hoje", "Aqui quem fala é a loja. Pergunte quantas mensagens até fechar um pedido, quem confere o Pix e o que o aplicativo cobra. Anote as palavras que a pessoa usar."],
  ["Sua página", "A loja também aparece na lista do iziFood da cidade, mas o link é só dela. O cardápio da tela é de exemplo."],
  ["O pedido", "Se puder, faça um pedido de verdade em uma loja de teste e deixe a pessoa ouvir o celular tocar. No iPhone, o aviso só chega com o iziFood na Tela de Início."],
  ["A entrega", "Seja claro: a oferta de entregadores depende de quantos já se cadastraram na cidade. Com poucos, comece pelos da própria loja. A loja paga o entregador direto."],
  ["O dinheiro", "O Pix que se confirma sozinho precisa de uma conta no Mercado Pago. Sem ela, a loja confere no banco e toca em Recebi o Pix. O cartão no app usa a mesma conta, tem taxa do Mercado Pago e fica desligado até o dono ligar."],
  ["Tudo junto", "Mostre só o que combina com o que a pessoa contou. Teste a impressora dela antes de prometer a comanda."],
  ["A conta", "Coloque os números que a loja falar, não os que você acha. Se der “ainda não compensa”, mostre assim mesmo: isso dá confiança. Não prometa pedido a mais."],
  ["O preço", "Diga o valor com calma e espere a reação antes de explicar mais."],
  ["Começar", "Crie a conta no celular do dono, não no seu. Cadastre um produto com foto antes de ir embora e combine o dia de voltar."],
];
const PERGUNTAS: [string, string][] = [
  ["Aceita cartão?", "Sim, na maquininha da loja, na entrega ou no balcão. Se ligar o Mercado Pago, também crédito à vista pelo app. Avise que tem taxa e que o cliente pode contestar a compra no banco."],
  ["Quem paga o entregador?", "A loja, direto para ele. O app mostra o valor antes do aceite, e o iziFood não desconta nada."],
  ["Preciso baixar na loja de apps?", "Não. Abre no navegador e pode ir para a Tela de Início do celular."],
  ["Emite nota fiscal?", "Ainda não. A loja continua emitindo por onde já emite."],
  ["E se eu quiser sair?", "A própria loja exclui a conta no app. Fatura em aberto continua valendo."],
];

const nova = (): Visita => ({ id: crypto.randomUUID(), nome: "", tipo: "pizza", cor: null, logo: null, cenario: CENARIO });

function FormVisita({ visita, aoApresentar, aoVoltar }: { visita: Visita; aoApresentar: (v: Visita) => void; aoVoltar?: () => void }) {
  const [v, setV] = useState(visita);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState("");
  const mudar = (parte: Partial<Visita>) => setV((antes) => ({ ...antes, ...parte }));

  async function escolherLogo(f: File | undefined) {
    if (!f) return;
    setErro("");
    try {
      const logo = await reduzirLogo(f);
      const cor = await corDoLogo(logo);
      setArquivo(f);
      mudar(cor ? { logo, cor } : { logo });
    } catch (x) {
      setErro((x as Error).message);
    }
  }
  const loja = (
    <>
      <Campo rotulo="Nome da loja">
        {(id) => <input id={id} value={v.nome} onChange={(e) => mudar({ nome: e.target.value })} required maxLength={40} autoComplete="off" placeholder="Easy Pizza" />}
      </Campo>
      <Campo rotulo="O que ela vende">
        {(id) => (
          <select id={id} value={v.tipo} onChange={(e) => mudar({ tipo: e.target.value as TipoDeLoja })}>
            {Object.entries(EXEMPLOS).map(([tipo, { nome }]) => <option key={tipo} value={tipo}>{nome}</option>)}
          </select>
        )}
      </Campo>
      <Escolha rotulo="Como ela vende hoje" valor={v.cenario.hoje} opcoes={HOJE}
        aoMudar={(hoje) => mudar({ cenario: { ...v.cenario, hoje } })} />
    </>
  );
  const cara = (
    <>
      <div className="campo">
        <label className="escolher-foto">
          <Logo visita={v} />
          <span>{v.logo ? "Trocar logo" : "Adicionar logo"}<small>Serve um print do Instagram da loja</small></span>
          <input type="file" accept="image/*" onChange={(e) => void escolherLogo(e.target.files?.[0])} />
        </label>
        {v.logo && <button type="button" className="ligacao" onClick={() => { mudar({ logo: null }); setArquivo(null); }}>Tirar o logo</button>}
      </div>
      <CampoCor valor={v.cor} aoMudar={(cor) => mudar({ cor })} logo={null} novoLogo={arquivo} nome={v.nome.trim() || undefined} />
    </>
  );
  return (
    <Formulario className="cartao" erro={erro} final={<button className="botao principal"><Play /> Começar apresentação</button>}
      aoVoltar={aoVoltar} aoEnviar={() => aoApresentar({ ...v, nome: v.nome.trim() })}
      etapas={[
        { chave: "loja", titulo: "Qual loja você vai visitar?", conteudo: loja },
        { chave: "cara", titulo: "Deixe com a cara dela", apoio: "Se não tiver o logo agora, pode seguir sem ele.", conteudo: cara },
      ]} />
  );
}

/** Para o representante: prepara a visita e apresenta o iziFood com o nome, o logo e a cor da loja. */
export function Apresentar() {
  const { precos } = usePrecos();
  const [visitas, setVisitas] = useState(lerVisitas);
  const [editando, setEditando] = useState<Visita | null>(() => (visitas.length ? null : nova()));
  const [aberta, setAberta] = useState<string | null>(null);
  useEffect(() => {
    const antes = document.title;
    document.title = "Apresentação do iziFood";
    return () => { document.title = antes; };
  }, []);

  const gravar = (lista: Visita[]) => { setVisitas(lista); guardarVisitas(lista); };
  const apresentando = visitas.find((v) => v.id === aberta);
  if (apresentando) {
    return <Apresentacao visita={apresentando} precos={precos} aoSair={() => setAberta(null)}
      aoSimular={(cenario: Cenario) => gravar(visitas.map((v) => (v.id === aberta ? { ...v, cenario } : v)))} />;
  }

  return (
    <div className="painel">
      <header className="topo"><Link to="/representante" aria-label="Área do representante"><Marca /></Link></header>
      <main className="estreito">
        <h1>{editando ? "Prepare a visita" : "Suas visitas"}</h1>
        <p>{editando ? "A apresentação fica com o nome, o logo e a cor da loja." : "Toque em uma loja para apresentar."} Tudo fica só neste aparelho.</p>
        {editando ? (
          <FormVisita key={editando.id} visita={editando} aoVoltar={visitas.length ? () => setEditando(null) : undefined}
            aoApresentar={(v) => {
              gravar([v, ...visitas.filter((x) => x.id !== v.id)]);
              setEditando(null);
              setAberta(v.id);
            }} />
        ) : (
          <>
            <button className="botao principal" onClick={() => setEditando(nova())}><Plus /> Nova loja</button>
            <ul className="linhas">
              {visitas.map((v) => (
                <li key={v.id} className="ap-visita" style={v.cor ? (tema(v.cor) as CSSProperties) : undefined}>
                  <button onClick={() => setAberta(v.id)}><Logo visita={v} /><span><b>{v.nome}</b><small>{EXEMPLOS[v.tipo].nome}</small></span></button>
                  <button className="icone" aria-label={`Editar ${v.nome}`} onClick={() => setEditando(v)}><Pencil /></button>
                  <button className="icone" aria-label={`Apagar ${v.nome}`} onClick={() => window.confirm(`Apagar ${v.nome} deste aparelho?`) && gravar(visitas.filter((x) => x.id !== v.id))}><Trash2 /></button>
                </li>
              ))}
            </ul>
          </>
        )}
        <section className="cartao ap-roteiro">
          <h2>Para você ler antes</h2>
          <details><summary>O que dizer em cada tela</summary><dl>{ROTEIRO.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></details>
          <details><summary>Respostas para as dúvidas</summary><dl>{PERGUNTAS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></details>
        </section>
      </main>
    </div>
  );
}
