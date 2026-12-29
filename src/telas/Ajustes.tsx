import { type ReactNode, useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { Formulario } from "../componentes/Formulario";
import { EscolherFoto } from "../componentes/Foto";
import { CampoCor } from "../componentes/CampoCor";
import { EditorCidades, lerCidades, linhasDeCidade } from "../componentes/EditorCidades";
import { CampoDinheiro, EditorOpcoes, Escolha, lerLinhas, novaLinha } from "../componentes/Campos";
import { enderecoDo } from "../lib/apps";
import { paraCentavos, reais } from "../lib/formato";
import { enviarFoto } from "../lib/foto";
import { normalizarChave, type TipoChave, tipoDaChave } from "../lib/pix";
import { mensagemDeErro, supabase } from "../lib/supabase";
import type { Horarios, Loja } from "../lib/tipos";

export const QUEM_ENTREGA = [["app", "Entregadores do iziFood"], ["loja", "A própria loja"]] as const;
export const CATEGORIAS = [
  "Lanches", "Pizza", "Brasileira", "Japonesa", "Açaí", "Doces e bolos", "Padaria", "Saudável", "Bebidas", "Mercado",
];

export const paraSlug = (nome: string) =>
  nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)
    .replace(/-$/, "");

export const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export type Ajuste = "entrega" | "local" | "horario" | "pix" | "dados";

/** Uma linha por assunto, já mostrando como está. */
export function resumoAjustes(loja: Loja): [Ajuste, string, string][] {
  const outras = loja.cidades.length;
  const menor = Math.min(...loja.bairros.map((b) => b.preco_centavos));
  return [
    ["entrega", "Entrega e retirada", (loja.bairros.length
      ? `${loja.bairros.length} ${loja.bairros.length === 1 ? "bairro" : "bairros"}, a partir de ${reais(menor)}`
      : loja.taxa_centavos ? `${reais(loja.taxa_centavos)} em toda a cidade` : "Grátis em toda a cidade")
      + (outras ? `, e mais ${outras} ${outras === 1 ? "cidade" : "cidades"}` : "")
      + (loja.minimo_centavos ? `, mínimo ${reais(loja.minimo_centavos)}` : "")
      + (loja.retirada ? ", ou retirada na loja" : "")],
    ["local", "Comer no local", !loja.no_local ? "Quem está na loja pede pelo QR Code"
      : loja.mesas ? `Ligado, ${loja.mesas === 1 ? "1 mesa" : `${loja.mesas} mesas`}` : "Ligado, você chama pelo nome"],
    ["horario", "Horário", loja.horarios ? `Abre e fecha sozinha${loja.agenda ? ", aceita hora marcada" : ""}` : "Você abre e fecha à mão"],
    ["pix", "Pix", loja.chave_pix ? `Chave ${loja.chave_pix}` : "Não aceita ainda"],
    ["dados", "Logo, cor e link", loja.logo ? `/${loja.slug}` : "Coloque o logo da loja"],
  ];
}

interface Props {
  loja: Loja;
  /** De onde a loja é, para achar as cidades de perto. */
  local: { cidade: string; uf: string };
  aoFechar: () => void;
  aoSalvar: (loja: Loja) => void;
  /** Um atalho no fim do formulário. */
  extra?: ReactNode;
}

const TITULOS: Record<Ajuste, string> = {
  entrega: "Entrega e retirada",
  local: "Comer no local",
  horario: "Horário de funcionamento",
  pix: "Receber por Pix",
  dados: "Logo, cor e link",
};

export function JanelaAjuste({ qual, ...props }: Props & { qual: Ajuste }) {
  const Formulario = { entrega: Entrega, local: Local, horario: Horario, pix: Pix, dados: Dados }[qual];
  return <Janela titulo={TITULOS[qual]} aoFechar={props.aoFechar}><Formulario {...props} /></Janela>;
}

/** Salva só os campos daquele assunto. montar lança Error com a mensagem quando algo está errado. */
function FormAjuste(props: Props & { montar: (dados: FormData) => Partial<Loja> | Promise<Partial<Loja>>; children: ReactNode }) {
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function salvar(dados: FormData) {
    setErro("");
    setOcupado(true);
    try {
      const mudancas = await props.montar(dados);
      const { data, error } = await supabase.from("lojas").update(mudancas).eq("id", props.loja.id).select().single();
      if (error) throw new Error(mensagemDeErro(error));
      props.aoSalvar(data as Loja);
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }
  return <Formulario fixo erro={erro} ocupado={ocupado} botao="Salvar" aoEnviar={salvar}>{props.children}{props.extra}</Formulario>;
}

function Entrega(props: Props) {
  const { loja, local } = props;
  const [cidades, setCidades] = useState(() => linhasDeCidade(loja.cidades));
  const [modo, setModo] = useState<"unica" | "bairro">(loja.bairros.length ? "bairro" : "unica");
  const [quem, setQuem] = useState<"app" | "loja">(loja.entrega_propria ? "loja" : "app");
  const propria = quem === "loja";
  const [bairros, setBairros] = useState(() => (loja.bairros.length ? loja.bairros.map(novaLinha) : [novaLinha()]));
  return (
    <FormAjuste {...props} montar={(dados) => {
      const minimo = String(dados.get("minimo") ?? "").trim();
      const minimoCentavos = minimo ? paraCentavos(minimo) : 0;
      if (minimoCentavos === null) throw new Error("Digite o pedido mínimo, por exemplo 20,00.");
      const comuns = { minimo_centavos: minimoCentavos, retirada: dados.has("retirada"), entrega_propria: propria, cidades: lerCidades(cidades) };
      if (modo === "bairro") {
        const lista = lerLinhas(bairros);
        if (!lista.length) throw new Error("Adicione pelo menos um bairro.");
        return { bairros: lista, ...comuns };
      }
      const taxa = paraCentavos(String(dados.get("taxa")));
      if (taxa === null) throw new Error("Digite a taxa, por exemplo 8,00. Se for grátis, use 0.");
      return { bairros: [], taxa_centavos: taxa, ...comuns };
    }}>
      <div className="campo">
        <Escolha rotulo="Quem leva os pedidos" valor={quem} aoMudar={setQuem}
          opcoes={QUEM_ENTREGA} />
        <small>{propria
          ? "Você avisa quando sair e quando entregar, e o cliente acompanha. O app não oferece entregadores do iziFood. Quem você convidou para a equipe continua podendo ser chamado."
          : "Você chama quando o pedido fica pronto. Em qualquer pedido, dá para a loja levar."}</small>
      </div>
      <Escolha rotulo={`Entrega em ${local.cidade}`} valor={modo} aoMudar={setModo}
        opcoes={[["unica", "Mesma taxa para todos"], ["bairro", "Taxa por bairro"]]} />
      {modo === "unica" ? (
        <CampoDinheiro rotulo="Taxa de entrega" nome="taxa" inicial={loja.taxa_centavos} dica={propria ? "Fica com a loja." : "Vai inteira para o entregador."} />
      ) : (
        <div className="campo">
          <span>Bairros que você atende</span>
          <EditorOpcoes linhas={bairros} aoMudar={setBairros} exemplo="Ex.: Centro" botao="Bairro" />
          <small>{propria ? "A taxa fica com a loja." : "A taxa vai inteira para o entregador."} Quem mora em outro bairro não consegue pedir.</small>
        </div>
      )}
      <div className="campo">
        <span>Entrega em outras cidades (opcional)</span>
        <EditorCidades local={local} linhas={cidades} aoMudar={setCidades} />
        <small>{cidades.length
          ? `${propria ? "A taxa" : "A taxa vai inteira para o entregador e"} precisa pagar a ida e a volta.`
          : `Atende uma cidade perto de ${local.cidade}? Coloque aqui, com a taxa dela.`}</small>
      </div>
      <CampoDinheiro rotulo="Pedido mínimo (opcional)" nome="minimo" obrigatorio={false} vazio="Sem mínimo"
        inicial={loja.minimo_centavos || undefined} />
      <div className="campo">
        <label className="marcar"><input type="checkbox" name="retirada" defaultChecked={loja.retirada} /> O cliente também pode buscar na loja</label>
        <small>Sem entregador e sem taxa. O endereço da loja aparece para quem pede.</small>
      </div>
    </FormAjuste>
  );
}

const SIM_NAO = [["sim", "Aceitar"], ["nao", "Não aceitar"]] as const;

function Local(props: Props) {
  const { loja } = props;
  const [aceita, setAceita] = useState<"sim" | "nao">(loja.no_local ? "sim" : "nao");
  const [como, setComo] = useState<"mesa" | "nome">(loja.no_local && !loja.mesas ? "nome" : "mesa");
  return (
    <FormAjuste {...props} montar={(dados) => {
      if (aceita === "nao") return { no_local: false };
      if (como === "nome") return { no_local: true, mesas: null };
      const mesas = Number(dados.get("mesas"));
      if (!Number.isInteger(mesas) || mesas < 1 || mesas > 200) throw new Error("Digite quantas mesas a loja tem, de 1 a 200.");
      return { no_local: true, mesas };
    }}>
      <p>A pessoa senta, aponta a câmera para o QR Code e pede pelo celular, sem chamar ninguém.</p>
      <Escolha rotulo="Pedidos para comer no local" valor={aceita} aoMudar={setAceita} opcoes={SIM_NAO} />
      {aceita === "sim" && (
        <>
          <Escolha rotulo="Como o pedido chega na pessoa" valor={como} aoMudar={setComo}
            opcoes={[["mesa", "Levamos na mesa"], ["nome", "Chamamos pelo nome"]]} />
          {como === "mesa" && (
            <Campo rotulo="Quantas mesas?" dica="Cada mesa ganha o seu QR Code, com o número. O pedido já chega dizendo de onde é.">
              {(id) => <input id={id} name="mesas" type="number" inputMode="numeric" min={1} max={200} defaultValue={loja.mesas ?? ""} placeholder="Ex.: 10" required />}
            </Campo>
          )}
          <small>Sem taxa e sem pedido mínimo. A opção só aparece para quem leu o QR Code.</small>
        </>
      )}
    </FormAjuste>
  );
}

const PADRAO = { abre: "18:00", fecha: "23:00" };

function Horario(props: Props) {
  const { loja } = props;
  const [modo, setModo] = useState<"mao" | "automatico">(loja.horarios ? "automatico" : "mao");
  const [dias, setDias] = useState<Horarios>(loja.horarios ?? DIAS.map(() => PADRAO));
  const mudar = (i: number, valor: Horarios[number]) => setDias(dias.map((d, n) => (n === i ? valor : d)));
  const primeiro = dias.find(Boolean);
  const diferentes = new Set(dias.filter(Boolean).map((d) => `${d!.abre}${d!.fecha}`)).size > 1;
  return (
    <FormAjuste {...props} montar={(dados) => {
      if (modo === "mao") return { horarios: null, agenda: false };
      if (!primeiro) throw new Error("Marque pelo menos um dia.");
      if (dias.some((d) => d && (!d.abre || !d.fecha))) throw new Error("Preencha o horário de todos os dias marcados.");
      return { horarios: dias, agenda: dados.has("agenda") };
    }}>
      <Escolha rotulo="Como a loja abre" valor={modo} aoMudar={setModo}
        opcoes={[["mao", "Eu abro e fecho"], ["automatico", "Sozinha, no horário"]]} />
      {modo === "automatico" && (
        <div className="horarios">
          {dias.map((d, i) => (
            <div key={DIAS[i]}>
              <label><input type="checkbox" checked={Boolean(d)} onChange={() => mudar(i, d ? null : (primeiro ?? PADRAO))} />{DIAS[i]}</label>
              {d ? (
                <span>
                  <input type="time" aria-label={`${DIAS[i]} abre`} value={d.abre} onChange={(e) => mudar(i, { ...d, abre: e.target.value })} />
                  às
                  <input type="time" aria-label={`${DIAS[i]} fecha`} value={d.fecha} onChange={(e) => mudar(i, { ...d, fecha: e.target.value })} />
                </span>
              ) : <small>Fechada</small>}
            </div>
          ))}
          {diferentes && primeiro && (
            <button type="button" className="ligacao" onClick={() => setDias(dias.map((d) => d && primeiro))}>
              Usar {primeiro.abre} às {primeiro.fecha} em todos
            </button>
          )}
          <small>Fecha depois da meia-noite? É só colocar, por exemplo, 18:00 às 02:00.</small>
        </div>
      )}
      {modo !== "mao" && (
        <div className="campo">
          <label className="marcar"><input type="checkbox" name="agenda" defaultChecked={loja.agenda} /> Aceitar pedidos com hora marcada</label>
          <small>O cliente escolhe um horário nos próximos 7 dias, mesmo com a loja fechada. O app lembra você 50 minutos antes.</small>
        </div>
      )}
    </FormAjuste>
  );
}

const EXEMPLOS: Record<TipoChave, string> = {
  documento: "Só os números",
  celular: "(11) 99999-0000",
  email: "voce@exemplo.com",
  aleatoria: "Cole a chave do app do banco",
};

function Pix(props: Props) {
  const { loja } = props;
  const [tipo, setTipo] = useState<TipoChave>(loja.chave_pix ? tipoDaChave(loja.chave_pix) : "documento");
  const [chave, setChave] = useState(loja.chave_pix ?? "");
  return (
    <FormAjuste {...props} montar={() => {
      if (!chave.trim()) return { chave_pix: null };
      const normal = normalizarChave(tipo, chave);
      if (!normal) throw new Error("Essa chave não parece certa. Confira o tipo e os números.");
      return { chave_pix: normal };
    }}>
      <p>O cliente paga direto na sua conta. Quando o dinheiro cair, você confirma aqui no pedido.</p>
      <Escolha rotulo="Tipo da chave" valor={tipo} aoMudar={(t) => { setTipo(t); setChave(""); }}
        opcoes={[["documento", "CPF ou CNPJ"], ["celular", "Celular"], ["email", "E-mail"], ["aleatoria", "Aleatória"]]} />
      <Campo rotulo="Sua chave Pix" dica={loja.chave_pix ? "Para parar de aceitar Pix, apague a chave e salve." : "Confira bem: o dinheiro vai para esta chave."}>
        {(id) => <input id={id} value={chave} onChange={(e) => setChave(e.target.value)} placeholder={EXEMPLOS[tipo]} autoComplete="off" />}
      </Campo>
    </FormAjuste>
  );
}

function Dados(props: Props) {
  const { loja } = props;
  const [logo, setLogo] = useState<File | null>(null);
  const [cor, setCor] = useState(loja.cor);
  return (
    <FormAjuste {...props} montar={async (dados) => {
      const slug = paraSlug(String(dados.get("slug")));
      if (slug.length < 3) throw new Error("O link precisa de pelo menos 3 letras ou números.");
      return {
        slug,
        categoria: String(dados.get("categoria")),
        descricao: String(dados.get("descricao")).trim() || null,
        logo: logo ? await enviarFoto(loja.id, logo) : loja.logo,
        cor,
      };
    }}>
      <EscolherFoto atual={loja.logo} arquivo={logo} aoEscolher={setLogo} nome="logo" />
      <CampoCor valor={cor} aoMudar={setCor} logo={loja.logo} novoLogo={logo} />
      <Campo rotulo="Tipo de loja">
        {(id) => (
          <select id={id} name="categoria" defaultValue={loja.categoria}>
            {CATEGORIAS.map((c) => <option key={c}>{c}</option>)}
          </select>
        )}
      </Campo>
      <Campo rotulo="Descrição curta (opcional)">
        {(id) => <input id={id} name="descricao" defaultValue={loja.descricao ?? ""} maxLength={160} placeholder="Ex.: hambúrguer na brasa" />}
      </Campo>
      <Campo rotulo="Final do link" dica={`Fica ${enderecoDo("cliente").split("//")[1]}/${loja.slug}. Se mudar, o link antigo para de funcionar.`}>
        {(id) => <input id={id} name="slug" defaultValue={loja.slug} maxLength={40} required />}
      </Campo>
    </FormAjuste>
  );
}
