import { Bike, Store } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Campo } from "../componentes/Base";
import { formatarTelefone, telefoneValido } from "../lib/formato";
import { mensagemDeErro, supabase } from "../lib/supabase";
import { type Perfil, ROTULO_VEICULO } from "../lib/tipos";

const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

export function FormPerfil(props: { usuario: string; perfil: Perfil | null; aoSalvar: (p: Perfil) => void }) {
  const { perfil } = props;
  const [tipo, setTipo] = useState<Perfil["tipo"] | null>(perfil?.tipo ?? null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const empresa = tipo === "empresa";

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = telefoneValido(texto("telefone"));
    if (!telefone) return setErro("Digite o telefone com DDD, por exemplo (11) 99999-0000.");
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
      ? tabela.update(linha).eq("id", props.usuario)
      : tabela.insert({ ...linha, id: props.usuario, tipo })
    )
      .select()
      .single();
    setOcupado(false);
    if (error) setErro(mensagemDeErro(error));
    else props.aoSalvar(data as Perfil);
  }

  return (
    <form onSubmit={salvar}>
      {!perfil && (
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
            {(id) => <input id={id} name="nome" defaultValue={perfil?.nome} minLength={2} maxLength={80} required />}
          </Campo>
          <Campo rotulo="Telefone com DDD">
            {(id) => (
              <input id={id} name="telefone" type="tel" autoComplete="tel-national" required
                defaultValue={perfil ? formatarTelefone(perfil.telefone) : ""} />
            )}
          </Campo>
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
              {(id) => <input id={id} name="cidade" defaultValue={perfil?.cidade} minLength={2} maxLength={80} required />}
            </Campo>
            <Campo rotulo="Estado">
              {(id) => (
                <select id={id} name="uf" defaultValue={perfil?.uf ?? ""} required>
                  <option value="" disabled>UF</option>
                  {UFS.map((uf) => <option key={uf}>{uf}</option>)}
                </select>
              )}
            </Campo>
          </div>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao principal" disabled={ocupado}>{perfil ? "Salvar alterações" : "Começar"}</button>
        </>
      )}
    </form>
  );
}
