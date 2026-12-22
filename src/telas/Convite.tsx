import { type FormEvent, useState } from "react";
import { BotaoAcao, Campo, TelaMarca } from "../componentes/Base";
import { type Convite, textoDoConvite } from "../lib/convite";
import { chamar } from "../lib/supabase";
import type { Perfil } from "../lib/tipos";
import { FormPerfil } from "./FormPerfil";

export function AceitarConvite(props: {
  token: string;
  convite: Convite;
  usuario: string;
  /** Perfil de entregador da pessoa, se já tiver. */
  entregador: Perfil | null;
  aoTerminar: (abrir: string | null) => void;
}) {
  const { token, convite, usuario, entregador } = props;
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const paraEntregar = convite.papel === "entregador";

  async function aceitar(nome?: string) {
    setErro("");
    try {
      const empresa = await chamar<string>("aceitar_convite", { p_token: token, p_nome: nome ?? null });
      props.aoTerminar(paraEntregar ? usuario : empresa);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function entrarNaEquipe(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const nome = String(new FormData(e.currentTarget).get("nome")).trim();
    setOcupado(true);
    await aceitar(nome);
    setOcupado(false);
  }

  return (
    <TelaMarca>
      <h1>{textoDoConvite(convite)}</h1>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {!paraEntregar ? (
        <form onSubmit={entrarNaEquipe}>
          <Campo rotulo="Seu nome">
            {(id) => <input id={id} name="nome" autoComplete="name" minLength={2} maxLength={80} required />}
          </Campo>
          <button className="botao principal" disabled={ocupado}>Entrar na equipe</button>
        </form>
      ) : entregador ? (
        <BotaoAcao classe="principal" acao={() => aceitar()}>Aceitar convite</BotaoAcao>
      ) : (
        <FormPerfil usuario={usuario} perfil={null} tipo="entregador" botao="Aceitar convite" aoSalvar={() => aceitar()} />
      )}
      <button className="botao texto" onClick={() => props.aoTerminar(null)}>Agora não</button>
    </TelaMarca>
  );
}
