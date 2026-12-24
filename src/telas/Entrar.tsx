import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Aceite, Campo, TelaMarca } from "../componentes/Base";
import { VERSAO_TERMOS } from "../lib/legal";
import { querCriar } from "../lib/convite";
import { supabase } from "../lib/supabase";

type Modo = "entrar" | "criar" | "recuperar";

const ERROS: Record<string, string> = {
  invalid_credentials: "E-mail ou senha incorretos.",
  user_already_exists: "Este e-mail já tem conta. Use a opção Entrar.",
  email_exists: "Este e-mail já tem conta. Use a opção Entrar.",
  email_not_confirmed: "Confirme seu e-mail pelo link que enviamos e tente de novo.",
  weak_password: "Escolha uma senha mais forte.",
  same_password: "Essa já é a sua senha. Escolha outra ou entre com ela.",
  over_email_send_rate_limit: "Muitas tentativas. Espere alguns minutos.",
  over_request_rate_limit: "Muitas tentativas. Espere alguns minutos.",
};
export const traduzir = (codigo?: string) => ERROS[codigo ?? ""] ?? "Não deu certo agora. Confira sua internet e tente de novo.";

const TEXTOS: Record<Modo, { titulo: string; botao: string }> = {
  entrar: { titulo: "Entrar", botao: "Entrar" },
  criar: { titulo: "Criar conta", botao: "Criar conta" },
  recuperar: { titulo: "Recuperar senha", botao: "Enviar link" },
};

/** aviso: por que a pessoa caiu aqui, quando veio de um convite. */
export function Entrar({ aviso }: { aviso?: string }) {
  const [modo, setModo] = useState<Modo>(aviso || querCriar() ? "criar" : "entrar");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [recado, setRecado] = useState("");
  const [visivel, setVisivel] = useState(false);

  const trocar = (novo: Modo) => {
    setModo(novo);
    setErro("");
    setRecado("");
  };

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const email = String(dados.get("email")).trim();
    const password = String(dados.get("senha"));
    const voltarPara = `${window.location.origin}/painel`;
    setOcupado(true);
    setErro("");
    setRecado("");
    if (modo === "entrar") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setErro(traduzir(error.code));
    } else if (modo === "criar") {
      const { data, error } = await supabase.auth.signUp({
        email, password, options: { emailRedirectTo: voltarPara, data: { termos: VERSAO_TERMOS } },
      });
      if (error) setErro(traduzir(error.code));
      else if (!data.session) setRecado("Enviamos um link para o seu e-mail. Abra para confirmar a conta.");
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: voltarPara });
      if (error) setErro(traduzir(error.code));
      else setRecado("Se este e-mail tiver conta, o link chega em alguns minutos. Se não chegar, peça um link novo para a equipe do iziFood.");
    }
    setOcupado(false);
  }

  return (
    <TelaMarca>
      <form onSubmit={enviar}>
        {aviso && <p className="faixa">{aviso}</p>}
        <h1>{TEXTOS[modo].titulo}</h1>
        <Campo rotulo="E-mail">
          {(id) => <input id={id} name="email" type="email" autoComplete="email" required />}
        </Campo>
        {modo !== "recuperar" && (
          <Campo rotulo="Senha" dica={modo === "criar" ? "No mínimo 8 caracteres." : undefined}>
            {(id) => (
              <span className="senha">
                <input
                  id={id}
                  name="senha"
                  type={visivel ? "text" : "password"}
                  autoComplete={modo === "criar" ? "new-password" : "current-password"}
                  minLength={modo === "criar" ? 8 : undefined}
                  required
                />
                <button type="button" onClick={() => setVisivel(!visivel)}>{visivel ? "Esconder" : "Mostrar"}</button>
              </span>
            )}
          </Campo>
        )}
        {erro && <p className="erro" role="alert">{erro}</p>}
        {recado && <p className="recado" role="status">{recado}</p>}
        <button className="botao principal" disabled={ocupado}>{TEXTOS[modo].botao}</button>
        {modo === "criar" && <Aceite ao="Ao criar a conta" />}
      </form>
      <div className="alternativas">
        {modo !== "entrar" && <button className="botao texto" onClick={() => trocar("entrar")}>Já tenho conta</button>}
        {modo !== "criar" && <button className="botao texto" onClick={() => trocar("criar")}>Criar conta</button>}
        {modo === "entrar" && <button className="botao texto" onClick={() => trocar("recuperar")}>Esqueci a senha</button>}
        <Link className="botao texto" to="/">Quero fazer um pedido</Link>
      </div>
    </TelaMarca>
  );
}

/** Link gerado por quem opera o iziFood. O código só é gasto quando a pessoa envia a senha nova. */
export function NovaSenhaPorLink() {
  const [codigo] = useState(() => window.location.hash.slice(1));
  const [entrou, setEntrou] = useState(false);
  const navegar = useNavigate();
  return (
    <NovaSenha
      antes={async () => {
        if (entrou) return "";
        const { error } = await supabase.auth.verifyOtp({ token_hash: codigo, type: "recovery" });
        if (error?.name === "AuthRetryableFetchError") return traduzir();
        if (error) return "Este link já foi usado ou venceu. Peça outro para a equipe do iziFood.";
        setEntrou(true);
        return "";
      }}
      aoTerminar={() => void navegar("/painel", { replace: true })}
    />
  );
}

/** antes: prepara a sessão e devolve a mensagem de erro, se houver. */
export function NovaSenha({ antes, aoTerminar }: { antes?: () => Promise<string>; aoTerminar: () => void }) {
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  return (
    <TelaMarca>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const password = String(new FormData(e.currentTarget).get("senha"));
          setErro("");
          setOcupado(true);
          const falha = await antes?.();
          const { error } = falha ? { error: null } : await supabase.auth.updateUser({ password });
          setOcupado(false);
          if (falha) setErro(falha);
          else if (error) setErro(traduzir(error.code));
          else aoTerminar();
        }}
      >
        <h1>Nova senha</h1>
        <Campo rotulo="Senha" dica="No mínimo 8 caracteres.">
          {(id) => <input id={id} name="senha" type="password" autoComplete="new-password" minLength={8} required />}
        </Campo>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="botao principal" disabled={ocupado}>Salvar senha</button>
      </form>
    </TelaMarca>
  );
}
