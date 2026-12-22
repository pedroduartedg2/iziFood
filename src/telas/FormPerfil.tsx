import { Bike, Store } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { Campo } from "../componentes/Base";
import { CampoTelefone } from "../componentes/Campos";
import { telefoneValido } from "../lib/formato";
import { chamar, mensagemDeErro, supabase } from "../lib/supabase";
import { type Perfil, type Precos as TabelaPrecos, ROTULO_VEICULO } from "../lib/tipos";
import { descreverPrecos } from "./Plano";

const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

interface Props {
  usuario: string;
  /** null: cadastro novo. */
  perfil: Perfil | null;
  /** Já vem preenchido, mas dá para trocar. */
  sugestao?: Partial<Perfil>;
  /** Quando a tela já sabe o que a pessoa vai cadastrar. */
  tipo?: Perfil["tipo"];
  /** Campos a mais, antes do botão. */
  children?: ReactNode;
  botao?: string;
  aoSalvar: (perfil: Perfil, dados: FormData) => void | Promise<void>;
}

export function FormPerfil(props: Props) {
  const { perfil } = props;
  const inicial = perfil ?? props.sugestao;
  const [tipo, setTipo] = useState<Perfil["tipo"] | null>(perfil?.tipo ?? props.tipo ?? null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const empresa = tipo === "empresa";

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = telefoneValido(texto("telefone"));
    if (!telefone) return setErro("Digite o celular com DDD, por exemplo (11) 99999-0000.");
    const linha = {
      nome: texto("nome"),
      telefone,
      cidade: texto("cidade"),
      uf: texto("uf"),
      ...(empresa
        ? { endereco: texto("endereco") }
        : { veiculo: texto("veiculo"), placa: texto("placa").toUpperCase() || null }),
    };
    setErro("");
    setOcupado(true);
    const tabela = supabase.from("perfis");
    const { data, error } = await (perfil
      ? tabela.update(linha).eq("id", perfil.id).select().single()
      : empresa
        ? supabase.rpc("criar_empresa", {
            p_nome: linha.nome,
            p_telefone: telefone,
            p_endereco: texto("endereco"),
            p_cidade: linha.cidade,
            p_uf: linha.uf,
          })
        : tabela.insert({ ...linha, id: props.usuario, tipo }).select().single());
    if (error) setErro(mensagemDeErro(error));
    else await props.aoSalvar(data as Perfil, dados);
    setOcupado(false);
  }

  return (
    <form onSubmit={salvar}>
      {!perfil && !props.tipo && (
        <>
          <h1>Como você vai usar?</h1>
          <div className="escolha" role="radiogroup" aria-label="Tipo de conta">
            <button type="button" role="radio" aria-checked={empresa} onClick={() => setTipo("empresa")}>
              <Store /> Tenho um negócio
            </button>
            <button type="button" role="radio" aria-checked={tipo === "entregador"} onClick={() => setTipo("entregador")}>
              <Bike /> Faço entregas
            </button>
          </div>
        </>
      )}
      {tipo && (
        <>
          <Campo rotulo={empresa ? "Nome do negócio" : "Seu nome"}>
            {(id) => <input id={id} name="nome" defaultValue={inicial?.nome} minLength={2} maxLength={80} required />}
          </Campo>
          <CampoTelefone inicial={inicial?.telefone} />
          {empresa ? (
            <Campo rotulo="Endereço da coleta" dica="Rua, número e bairro. É para onde o entregador vai.">
              {(id) => (
                <input id={id} name="endereco" defaultValue={perfil?.endereco ?? ""} minLength={5} maxLength={200} required />
              )}
            </Campo>
          ) : (
            <div className="lado-a-lado">
              <Campo rotulo="Veículo">
                {(id) => (
                  <select id={id} name="veiculo" defaultValue={perfil?.veiculo ?? "moto"}>
                    {Object.entries(ROTULO_VEICULO).map(([valor, nome]) => (
                      <option key={valor} value={valor}>{nome}</option>
                    ))}
                  </select>
                )}
              </Campo>
              <Campo rotulo="Placa (se tiver)">
                {(id) => <input id={id} name="placa" defaultValue={perfil?.placa ?? ""} maxLength={10} />}
              </Campo>
            </div>
          )}
          <div className="lado-a-lado cidade">
            <Campo rotulo="Cidade">
              {(id) => <input id={id} name="cidade" defaultValue={inicial?.cidade} minLength={2} maxLength={80} required />}
            </Campo>
            <Campo rotulo="Estado">
              {(id) => (
                <select id={id} name="uf" defaultValue={inicial?.uf ?? ""} required>
                  <option value="" disabled>UF</option>
                  {UFS.map((uf) => <option key={uf}>{uf}</option>)}
                </select>
              )}
            </Campo>
          </div>
          {props.children}
          {empresa && !perfil && <Precos />}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao principal" disabled={ocupado}>{props.botao ?? (perfil ? "Salvar alterações" : "Começar")}</button>
        </>
      )}
    </form>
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
