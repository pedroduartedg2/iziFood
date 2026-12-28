import { Bike, Car, Footprints, Motorbike, Store } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Campo } from "../componentes/Base";
import { CampoCidade } from "../componentes/CampoCidade";
import { CamposEndereco } from "../componentes/CamposEndereco";
import { CampoDinheiro, CampoTelefone, Escolha } from "../componentes/Campos";
import { type Etapa, Formulario } from "../componentes/Formulario";
import { querCriar } from "../lib/convite";
import { paraCentavos, telefoneValido } from "../lib/formato";
import { indicacao } from "../lib/indicacao";
import { chamar, mensagemDeErro, supabase } from "../lib/supabase";
import { type Loja, type Perfil, type Precos as TabelaPrecos, ROTULO_VEICULO, type Veiculo } from "../lib/tipos";
import { CATEGORIAS, QUEM_ENTREGA } from "./Ajustes";
import { descreverPrecos } from "./Plano";

const DESENHOS: Record<Veiculo, ReactNode> = { moto: <Motorbike />, bicicleta: <Bike />, carro: <Car />, a_pe: <Footprints /> };
const VEICULOS = (Object.keys(ROTULO_VEICULO) as Veiculo[]).map((v) => [v, <>{DESENHOS[v]} {ROTULO_VEICULO[v]}</>] as const);

interface Props {
  usuario: string;
  /** null: cadastro novo. */
  perfil: Perfil | null;
  /** Já vem preenchido, mas dá para trocar. */
  sugestao?: Partial<Perfil>;
  /** Quando a tela já sabe o que a pessoa vai cadastrar. */
  tipo?: Perfil["tipo"];
  /** Loja nova já sai com o catálogo criado: as últimas etapas perguntam o que ela vende e quem entrega. */
  comCatalogo?: boolean;
  /** Campos a mais, antes do botão. */
  children?: ReactNode;
  botao?: string;
  aoSalvar: (perfil: Perfil, dados: FormData) => void | Promise<void>;
}

export function FormPerfil(props: Props) {
  const { perfil } = props;
  const inicial = perfil ?? props.sugestao;
  const [tipo, setTipo] = useState<Perfil["tipo"] | null>(perfil?.tipo ?? props.tipo ?? querCriar());
  const [veiculo, setVeiculo] = useState<Veiculo>(perfil?.veiculo ?? "moto");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  /** A cidade que veio do CEP. */
  const [achada, setAchada] = useState<{ cidade: string; uf: string } | null>(null);
  const empresa = tipo === "empresa";

  async function salvar(dados: FormData) {
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const linha = {
      nome: texto("nome"),
      telefone: telefoneValido(texto("telefone"))!,
      cidade: texto("cidade"),
      uf: texto("uf"),
      ...(empresa ? { endereco: texto("endereco") } : { veiculo, placa: texto("placa").toUpperCase() || null }),
    };
    setErro("");
    setOcupado(true);
    const tabela = supabase.from("perfis");
    const { data, error } = await (perfil
      ? tabela.update(linha).eq("id", perfil.id).select().single()
      : empresa
        ? supabase.rpc("criar_empresa", {
            p_nome: linha.nome,
            p_telefone: linha.telefone,
            p_endereco: texto("endereco"),
            p_cidade: linha.cidade,
            p_uf: linha.uf,
            ...(texto("indicacao") && { p_indicacao: texto("indicacao") }),
          })
        : tabela.insert({ ...linha, id: props.usuario, tipo }).select().single());
    if (error) setErro(mensagemDeErro(error));
    else await props.aoSalvar(data as Perfil, dados);
    setOcupado(false);
  }

  if (!tipo) {
    return (
      <>
        <h1>Como você vai usar?</h1>
        <div className="escolha">
          <button type="button" onClick={() => setTipo("empresa")}><Store /> Tenho um negócio</button>
          <button type="button" onClick={() => setTipo("entregador")}><Bike /> Faço entregas</button>
        </div>
      </>
    );
  }

  const quem = (
    <>
      <Campo rotulo={empresa ? "Nome do negócio" : "Seu nome"}>
        {(id) => (
          <input id={id} name="nome" defaultValue={inicial?.nome} minLength={2} maxLength={80} required
            autoComplete={empresa ? "organization" : "name"} placeholder={empresa ? "Como os clientes conhecem" : undefined} />
        )}
      </Campo>
      <CampoTelefone rotulo={empresa ? "Celular da loja, com DDD" : undefined} inicial={inicial?.telefone} />
    </>
  );
  const campoCidade = <CampoCidade key={achada && `${achada.cidade} ${achada.uf}`} inicial={achada ?? inicial} />;
  const onde = (
    <>
      {empresa ? (
        <CamposEndereco comBairro inicial={perfil?.endereco} dica="Onde o entregador busca os pedidos."
          aoAchar={(achado) => void setAchada(achado)}>
          {campoCidade}
        </CamposEndereco>
      ) : campoCidade}
    </>
  );
  const comoEntrega = (
    <>
      <Escolha cartoes rotulo="Você entrega de" valor={veiculo} aoMudar={setVeiculo} opcoes={VEICULOS} />
      {(veiculo === "moto" || veiculo === "carro") && (
        <Campo rotulo="Placa (opcional)" dica="Ajuda a loja a reconhecer você.">
          {(id) => (
            <input id={id} name="placa" className="codigo" autoComplete="off" autoCapitalize="characters" placeholder="ABC1D23"
              defaultValue={perfil?.placa ?? ""} maxLength={10} />
          )}
        </Campo>
      )}
    </>
  );
  const comum = { erro, ocupado, aoEnviar: salvar };

  if (perfil) return <Formulario {...comum} botao="Salvar alterações">{quem}{!empresa && comoEntrega}{onde}</Formulario>;

  const fim = <>{props.children}{empresa && <Precos />}</>;
  const etapas: Etapa[] = empresa
    ? [
        { chave: "quem", titulo: "Qual é o seu negócio?", conteudo: quem },
        { chave: "onde", titulo: "Onde ele fica?", conteudo: props.comCatalogo ? onde : <>{onde}{fim}</> },
        ...(props.comCatalogo ? [
          { chave: "vende", titulo: "O que você vende?", conteudo: <CamposVenda /> },
          { chave: "entrega", titulo: "Como são as entregas?", apoio: "Com isso, o link da sua loja já fica pronto.", conteudo: <><CamposEntrega /><QuemIndicou />{fim}</> },
        ] : []),
      ]
    : [
        { chave: "voce", titulo: "Quem é você?", conteudo: quem },
        { chave: "como", titulo: "Como você entrega?", conteudo: comoEntrega },
        { chave: "cidade", titulo: "Em qual cidade?", apoio: "Você recebe os pedidos das lojas dela.", conteudo: <>{onde}{fim}</> },
      ];
  return (
    <Formulario key={tipo} {...comum} etapas={etapas} botao={props.botao ?? (empresa ? "Criar minha loja" : "Começar")}
      aoVoltar={props.tipo ? undefined : () => setTipo(null)} />
  );
}

/** O mínimo para a loja ter um link: o tipo, quem entrega e a taxa. O resto vem com um padrão e fica nos ajustes. */
export function CamposVenda() {
  const [categoria, setCategoria] = useState<string>(CATEGORIAS[0]!);
  return (
    <>
      <Escolha rotulo="Tipo de loja" valor={categoria} aoMudar={setCategoria} opcoes={CATEGORIAS.map((c) => [c, c] as const)} />
      <input type="hidden" name="categoria" value={categoria} />
    </>
  );
}

export function CamposEntrega() {
  const [quem, setQuem] = useState<"app" | "loja">("app");
  const propria = quem === "loja";
  return (
    <>
      <div className="campo">
        <Escolha cartoes rotulo="Quem leva os pedidos" valor={quem} aoMudar={setQuem}
          opcoes={[["app", <><Bike /> {QUEM_ENTREGA[0][1]}</>], ["loja", <><Store /> {QUEM_ENTREGA[1][1]}</>]]} />
        <small>{propria
          ? "Você ou o seu motoboy. O app não oferece entregadores do iziFood. Dá para mudar depois."
          : "Quando o pedido fica pronto, você chama com um toque. Dá para mudar depois."}</small>
      </div>
      <input type="hidden" name="quem_entrega" value={quem} />
      <CampoDinheiro rotulo="Taxa de entrega" nome="taxa"
        dica={`${propria ? "Fica com a loja." : "Vai inteira para o entregador."} Se for grátis, coloque 0. Dá para mudar por bairro depois.`} />
    </>
  );
}

/** O que a pessoa respondeu em CamposVenda e CamposEntrega. null quando a taxa não veio. */
export function lojaDoCadastro(dados: FormData): Partial<Loja> | null {
  const taxa = paraCentavos(String(dados.get("taxa") ?? ""));
  return taxa === null ? null
    : { categoria: String(dados.get("categoria")), taxa_centavos: taxa, entrega_propria: dados.get("quem_entrega") === "loja" };
}

/** Pelo link do representante, já vem pronto. Quem perdeu o link digita o código. */
function QuemIndicou() {
  const [codigo, setCodigo] = useState(indicacao);
  const [nome, setNome] = useState("");
  const [digitando, setDigitando] = useState(false);
  useEffect(() => {
    if (!codigo) return;
    // Um código que não existe mais não pode impedir o cadastro.
    chamar<string | null>("quem_indica", { p_codigo: codigo }).then((n) => (n ? setNome(n) : setCodigo(null)), () => {});
  }, [codigo]);
  if (codigo) {
    return (
      <>
        {nome && <p className="observacao">Quem apresentou o iziFood para você: <b>{nome}</b>.</p>}
        <input type="hidden" name="indicacao" value={codigo} />
      </>
    );
  }
  if (!digitando) return <button type="button" className="ligacao" onClick={() => setDigitando(true)}>Tenho o código de um representante</button>;
  return (
    <Campo rotulo="Código do representante (opcional)" dica="É quem apresentou o iziFood para você. Se não tiver, deixe em branco.">
      {(id) => <input id={id} name="indicacao" className="codigo" autoComplete="off" autoCapitalize="characters" placeholder="BIA482" maxLength={14} autoFocus />}
    </Campo>
  );
}

/** Ninguém se cadastra sem saber quanto custa. */
function Precos() {
  const [precos, setPrecos] = useState<(TabelaPrecos & { dias_gratis: number }) | null>(null);
  useEffect(() => void chamar<typeof precos>("precos").then(setPrecos, () => {}), []);
  if (!precos || !(precos.mensalidade_centavos || precos.comissao_bps)) return null;
  return (
    <p className="observacao">
      {precos.dias_gratis ? `Grátis por ${precos.dias_gratis} dias. Depois, ` : "Você paga "}
      {descreverPrecos(precos)}.
    </p>
  );
}
