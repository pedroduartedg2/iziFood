import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { Avatar } from "../componentes/Avatar";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { apagarFoto, enviarFoto } from "../lib/foto";
import { desligarAparelho } from "../lib/notificacoes";
import { chamar, supabase } from "../lib/supabase";
import type { Conta } from "../lib/tipos";
import { traduzir } from "./Entrar";
import { ExcluirConta } from "./ExcluirConta";

/** Fica no topo de todas as telas com login: mostra quem entrou e abre a conta. */
export function BotaoConta(props: {
  usuario: string;
  /** O que a pessoa faz no iziFood. */
  papeis: string[];
  /** Muda quando o nome pode ter mudado em outra tela. */
  versao?: string;
  aoMudar?: () => Promise<unknown>;
  aoCarregar?: (conta: Conta) => void;
  /** Para abrir de outro lugar da tela. */
  aberta: boolean;
  setAberta: (aberta: boolean) => void;
  children?: ReactNode;
}) {
  const { usuario, versao, aberta, setAberta, aoCarregar } = props;
  const [conta, setConta] = useState<Conta | null>(null);
  const carregar = useCallback(() => chamar<Conta>("minha_conta").then((c) => {
    setConta(c);
    aoCarregar?.(c);
  }, () => {}), [aoCarregar]);
  useEffect(() => void carregar(), [carregar, usuario, versao]);

  return (
    <>
      <button className="conta" onClick={() => {
        setAberta(true);
        if (!conta) void carregar();
      }}>
        <Avatar nome={conta?.nome ?? null} foto={conta?.foto} />
        <span className="so-leitor">Sua conta</span>
        {conta?.nome && <b>{conta.nome.split(" ")[0]}</b>}
      </button>
      {aberta && (
        <JanelaConta usuario={usuario} conta={conta} papeis={props.papeis} aoFechar={() => setAberta(false)} aoMudar={async () => {
          await Promise.all([carregar(), props.aoMudar?.()]);
        }}>
          {props.children}
        </JanelaConta>
      )}
    </>
  );
}

function JanelaConta(props: {
  usuario: string;
  conta: Conta | null;
  papeis: string[];
  aoMudar: () => Promise<void>;
  aoFechar: () => void;
  children?: ReactNode;
}) {
  const { usuario, conta } = props;
  const [ocupado, setOcupado] = useState(false);
  const [recado, setRecado] = useState("");
  const [erro, setErro] = useState("");
  const [mudandoSenha, setMudandoSenha] = useState(false);

  async function agir(acao: () => Promise<string>) {
    setErro("");
    setRecado("");
    setOcupado(true);
    await acao().then(setRecado, (e: Error) => setErro(e.message));
    setOcupado(false);
  }

  const trocarFoto = (arquivo: File | null) => agir(async () => {
    const nova = arquivo && await enviarFoto(usuario, arquivo, "pessoas");
    try {
      await chamar("salvar_conta", { p_nome: null, p_foto: nova });
    } catch (e) {
      if (nova) void apagarFoto(nova, "pessoas");
      throw e;
    }
    if (conta?.foto) void apagarFoto(conta.foto, "pessoas");
    await props.aoMudar();
    return nova ? "Foto salva" : "Foto removida";
  });

  function salvarNome(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const nome = String(new FormData(e.currentTarget).get("nome"));
    void agir(async () => {
      await chamar("salvar_conta", { p_nome: nome, p_foto: conta?.foto ?? null });
      await props.aoMudar();
      return "Nome salvo";
    });
  }

  function salvarSenha(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("senha"));
    void agir(async () => {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(traduzir(error.code));
      setMudandoSenha(false);
      return "Senha trocada";
    });
  }

  async function sair() {
    // Offline, o entregador para de ser chamado depois de sair.
    await supabase.from("perfis").update({ online: false }).eq("id", usuario).eq("online", true);
    await desligarAparelho().catch((e) => console.error("push", e));
    await supabase.auth.signOut();
  }

  return (
    <Janela espacada titulo="Sua conta" aoFechar={props.aoFechar}>
      {conta ? (
        <>
          <div className="quem">
            <Avatar grande nome={conta.nome} foto={conta.foto} />
            <div>
              <b>{conta.nome ?? "Qual é o seu nome?"}</b>
              <span>{conta.email}</span>
              {props.papeis.map((p) => <small key={p}>{p}</small>)}
            </div>
          </div>
          <div className="atalhos">
            <label className="botao secundario pequeno arquivo">
              {conta.foto ? "Trocar foto" : "Colocar foto"}
              <input type="file" accept="image/*" disabled={ocupado} onChange={(e) => {
                const arquivo = e.target.files?.[0];
                e.target.value = ""; // escolher a mesma foto de novo também vale
                if (arquivo) void trocarFoto(arquivo);
              }} />
            </label>
            {conta.foto && (
              <button className="botao texto pequeno" disabled={ocupado} onClick={() => trocarFoto(null)}>Remover foto</button>
            )}
          </div>
          <form onSubmit={salvarNome}>
            <Campo rotulo="Seu nome">
              {(id) => (
                <span className="com-botao">
                  <input key={conta.nome} id={id} name="nome" autoComplete="name" defaultValue={conta.nome ?? ""} minLength={2} maxLength={80} required />
                  <button className="botao secundario" disabled={ocupado}>Salvar</button>
                </span>
              )}
            </Campo>
          </form>
        </>
      ) : <p>Não consegui carregar seus dados. Confira sua internet e abra de novo.</p>}
      {mudandoSenha && (
        <form onSubmit={salvarSenha}>
          <Campo rotulo="Nova senha" dica="No mínimo 8 caracteres.">
            {(id) => (
              <span className="com-botao">
                <input id={id} name="senha" type="password" autoComplete="new-password" minLength={8} required autoFocus />
                <button className="botao secundario" disabled={ocupado}>Trocar</button>
              </span>
            )}
          </Campo>
        </form>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
      {recado && <p className="recado" role="status">{recado}</p>}
      <div className="acoes">
        {props.children}
        {!mudandoSenha && <button className="botao secundario" onClick={() => setMudandoSenha(true)}>Mudar senha</button>}
        <BotaoAcao classe="secundario" acao={sair}>Sair da conta</BotaoAcao>
        <ExcluirConta usuario={usuario} />
      </div>
    </Janela>
  );
}
