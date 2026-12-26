import { type ReactNode, useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { Aceite, Campo, TelaMarca } from "../componentes/Base";
import { CampoSenha } from "../componentes/Campos";
import { EntrarCom } from "../componentes/EntrarCom";
import { Formulario } from "../componentes/Formulario";
import { Ir } from "../componentes/Ir";
import { PAINEL_ANTIGO } from "../lib/apps";
import { VERSAO_TERMOS } from "../lib/legal";
import { querCriar } from "../lib/convite";
import { supabase, voltouComErro } from "../lib/supabase";

export type Modo = "entrar" | "criar" | "recuperar";

const ERROS: Record<string, string> = {
  invalid_credentials: "E-mail ou senha incorretos.",
  user_already_exists: "Este e-mail já tem conta. Use a opção Entrar.",
  email_exists: "Este e-mail já tem conta. Use a opção Entrar.",
  email_not_confirmed: "Confirme seu e-mail pelo link que enviamos e tente de novo.",
  weak_password: "Escolha uma senha mais forte.",
  insufficient_aal: "Sua conta pede o código do app autenticador. Abra a administração, digite o código e depois troque a senha.",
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
export const Entrar = ({ aviso }: { aviso?: string }) => (
  <TelaMarca>
    <FormEntrar aviso={aviso} inicial={aviso || querCriar() ? "criar" : "entrar"} volta="/painel">
      <Ir app="cliente" className="botao texto" to="/">Quero fazer um pedido</Ir>
    </FormEntrar>
  </TelaMarca>
);

/** volta: página que abre pelo link do e-mail. */
export function FormEntrar({ aviso, inicial, volta, children }: { aviso?: string; inicial: Modo; volta: string; children?: ReactNode }) {
  const [modo, setModo] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(() => (voltouComErro() ? traduzir() : ""));
  const [recado, setRecado] = useState("");
  /** Entrar pelo Google também cria a conta de quem ainda não tem. */
  const [comProvedor, setComProvedor] = useState(false);
  const aoTer = useCallback(() => setComProvedor(true), []);
  // Continua escrito ao trocar entre entrar, criar conta e recuperar a senha.
  const [digitado, setEmail] = useState("");
  const email = digitado.trim();

  const trocar = (novo: Modo) => {
    setModo(novo);
    setErro("");
    setRecado("");
  };

  async function enviar(dados: FormData) {
    const password = String(dados.get("senha"));
    const voltarPara = window.location.origin + volta;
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
    <>
      <Formulario key={modo} erro={erro} ocupado={ocupado} botao={TEXTOS[modo].botao} aoEnviar={enviar}>
        {aviso && <p className="faixa">{aviso}</p>}
        <h1>{TEXTOS[modo].titulo}</h1>
        {modo !== "recuperar" && <EntrarCom volta={volta} aoTer={aoTer} aoFalhar={() => setErro(traduzir())} />}
        <Campo rotulo="E-mail">
          {(id) => (
            <input id={id} name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
              value={digitado} onChange={(e) => setEmail(e.target.value)} required />
          )}
        </Campo>
        {modo !== "recuperar" && <CampoSenha nova={modo === "criar"} />}
        {recado && <p className="recado" role="status">{recado}</p>}
      </Formulario>
      {modo !== "recuperar" && (modo === "criar" || comProvedor) && <Aceite ao={modo === "criar" ? "Ao criar a conta" : "Ao continuar"} />}
      <div className="alternativas">
        {modo !== "entrar" && <button className="botao texto" onClick={() => trocar("entrar")}>Já tenho conta</button>}
        {modo !== "criar" && <button className="botao texto" onClick={() => trocar("criar")}>Criar conta</button>}
        {modo === "entrar" && <button className="botao texto" onClick={() => trocar("recuperar")}>Esqueci a senha</button>}
        {children}
      </div>
    </>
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
      aoTerminar={() => void navegar(PAINEL_ANTIGO ? "/perfil" : "/painel", { replace: true })}
    />
  );
}

/** antes: prepara a sessão e devolve a mensagem de erro, se houver. */
export function NovaSenha({ antes, aoTerminar }: { antes?: () => Promise<string>; aoTerminar: () => void }) {
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  return (
    <TelaMarca>
      <Formulario
        erro={erro}
        ocupado={ocupado}
        botao="Salvar senha"
        aoEnviar={async (dados) => {
          setErro("");
          setOcupado(true);
          const falha = await antes?.();
          const { error } = falha ? { error: null } : await supabase.auth.updateUser({ password: String(dados.get("senha")) });
          setOcupado(false);
          if (falha) setErro(falha);
          else if (error) setErro(traduzir(error.code));
          else aoTerminar();
        }}
      >
        <h1>Nova senha</h1>
        <CampoSenha nova />
      </Formulario>
    </TelaMarca>
  );
}
