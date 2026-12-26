import { Check, Copy, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { BotaoAcao, Campo, Carregando, Janela, TelaMarca } from "../componentes/Base";
import { soDigitos } from "../lib/formato";
import { chamar, supabase } from "../lib/supabase";
import { QrCode } from "./cliente/PagarPix";

/** null: não administra. 'codigo': falta o código do celular. 'senha': só a senha protege. 'completo': os dois passos. */
export type Entrada = "codigo" | "senha" | "completo" | null;

const ERROS: Record<string, string> = {
  mfa_verification_failed: "Este não é o código de agora. Espere ele trocar no aplicativo e digite o novo.",
  mfa_challenge_expired: "O código venceu. Digite o que aparece agora no aplicativo.",
  over_request_rate_limit: "Muitas tentativas. Espere alguns minutos.",
};
const explicar = (codigo?: string) => ERROS[codigo ?? ""] ?? "Não deu certo agora. Confira sua internet e tente de novo.";

/** Os 6 números que o aplicativo troca a cada 30 segundos. */
function Codigo({ fator, botao, aoEntrar }: { fator: string; botao: string; aoEntrar: () => void }) {
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      if (codigo.length < 6) return setErro("Digite os 6 números.");
      setErro("");
      setOcupado(true);
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: fator, code: codigo });
      setOcupado(false);
      if (!error) return aoEntrar();
      setCodigo("");
      setErro(explicar(error.code));
    }}>
      <Campo rotulo="Código do aplicativo">
        {(id) => (
          <input id={id} className="digitos" value={codigo} onChange={(e) => setCodigo(soDigitos(e.target.value).slice(0, 6))}
            inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" autoFocus />
        )}
      </Campo>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao principal" disabled={ocupado} aria-busy={ocupado}>{botao}</button>
    </form>
  );
}

/** Fica na frente da administração quando a conta tem os dois passos. */
export function PedirCodigo({ aoEntrar }: { aoEntrar: () => void }) {
  const [fator, setFator] = useState("");
  const [erro, setErro] = useState("");
  const carregar = useCallback(async () => {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error || !data.totp[0]) setErro(explicar(error?.code));
    else setFator(data.totp[0].id);
  }, []);
  useEffect(() => void carregar(), [carregar]);
  return (
    <TelaMarca>
      <div className="pedir-codigo">
        <h1>Digite o código</h1>
        <p>Abra o aplicativo autenticador no seu celular e digite os 6 números do iziFood.</p>
        {fator ? <Codigo fator={fator} botao="Entrar na administração" aoEntrar={aoEntrar} /> : !erro && <Carregando />}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="botao texto" onClick={() => supabase.auth.signOut({ scope: "local" })}>Sair da conta</button>
      </div>
    </TelaMarca>
  );
}

/** Liga ou desliga o segundo passo de quem administra. */
export function JanelaSegundoPasso({ aoFechar, aoMudar }: { aoFechar: () => void; aoMudar: () => void }) {
  const [entrada, setEntrada] = useState<Entrada>();
  const [novo, setNovo] = useState<{ id: string; uri: string; segredo: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [desligando, setDesligando] = useState(false);
  const [erro, setErro] = useState("");
  const carregar = useCallback(() => chamar<Entrada>("entrada_do_admin").then(setEntrada, (e: Error) => setErro(e.message)), []);
  useEffect(() => void carregar(), [carregar]);

  async function comecar() {
    setErro("");
    // Uma tentativa que ficou pela metade impede a próxima.
    const { data } = await supabase.auth.mfa.listFactors();
    for (const f of data?.all ?? []) if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data: criado, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "iziFood", friendlyName: "Administração" });
    if (error) return setErro(explicar(error.code));
    setNovo({ id: criado.id, uri: criado.totp.uri, segredo: criado.totp.secret });
  }

  async function desligar() {
    setErro("");
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) return setErro(explicar(error.code));
    for (const f of data.totp) {
      const { error: falha } = await supabase.auth.mfa.unenroll({ factorId: f.id });
      if (falha) return setErro(explicar(falha.code));
    }
    // A entrada guardada ainda diz "dois passos". Renovar deixa tudo igual ao servidor.
    await supabase.auth.refreshSession();
    aoMudar();
    aoFechar();
  }

  return (
    <Janela espacada titulo="Entrada em dois passos" aoFechar={aoFechar}>
      {entrada === undefined && !erro && <Carregando />}
      {entrada === "senha" && !novo && (
        <>
          <p>Hoje a administração abre só com a sua senha. Com os dois passos, ela pede também um código que só aparece no seu celular. Se alguém descobrir a senha, não entra.</p>
          <p>Você precisa de um aplicativo autenticador, como o Google Authenticator ou o app Senhas do iPhone. É grátis.</p>
          <BotaoAcao classe="principal" acao={comecar}>Começar</BotaoAcao>
        </>
      )}
      {novo && (
        <>
          <p>No aplicativo, toque em adicionar e aponte para este QR Code. Se você está no celular que tem o aplicativo, use o botão ou copie a chave.</p>
          <QrCode texto={novo.uri} />
          <div className="atalhos">
            <a className="botao secundario pequeno" href={novo.uri}>Abrir no aplicativo</a>
            <BotaoAcao classe="secundario pequeno" acao={() => navigator.clipboard.writeText(novo.segredo).then(() => setCopiado(true), () => {})}>
              {copiado ? <Check /> : <Copy />} {copiado ? "Copiada" : "Copiar chave"}
            </BotaoAcao>
          </div>
          <code className="chave-secreta">{novo.segredo.replace(/(.{4})(?=.)/g, "$1 ")}</code>
          <small>Guarde esta chave num lugar seguro. Se você perder o celular, é com ela que recupera o acesso.</small>
          <Codigo fator={novo.id} botao="Ligar os dois passos" aoEntrar={() => { setNovo(null); setEntrada("completo"); aoMudar(); }} />
        </>
      )}
      {entrada === "completo" && (
        <>
          <p className="ligado"><ShieldCheck aria-hidden /> <b>Os dois passos estão ligados.</b></p>
          <p>Em cada aparelho novo, a administração pede o código do aplicativo depois da senha.</p>
          {desligando ? (
            <div className="acoes">
              <p>Sem eles, a administração volta a abrir só com a senha.</p>
              <BotaoAcao classe="perigo" acao={desligar}>Sim, desligar</BotaoAcao>
              <button className="botao texto" onClick={() => setDesligando(false)}>Voltar</button>
            </div>
          ) : <button className="botao texto" onClick={() => setDesligando(true)}>Desligar</button>}
        </>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
    </Janela>
  );
}
