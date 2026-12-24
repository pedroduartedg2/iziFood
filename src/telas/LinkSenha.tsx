import { MessageCircle } from "lucide-react";
import { type FormEvent, useState } from "react";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { enderecoDo } from "../lib/apps";
import { supabase } from "../lib/supabase";

/** Para quem esqueceu a senha: gera um link que a pessoa abre para criar outra. */
export function JanelaLinkSenha({ aoFechar }: { aoFechar: () => void }) {
  const [link, setLink] = useState("");
  const [email, setEmail] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function gerar(e: FormEvent) {
    e.preventDefault();
    setErro("");
    setOcupado(true);
    const { data, error } = await supabase.functions.invoke<{ codigo: string }>("link-senha", { body: { email } });
    if (error || !data) {
      const corpo = await (error?.context as Response | undefined)?.json?.().catch(() => null);
      setErro(corpo?.erro ?? "Não deu certo agora. Confira sua internet e tente de novo.");
    } else setLink(`${enderecoDo("cliente")}/entrar/nova-senha#${data.codigo}`);
    setOcupado(false);
  }

  return (
    <Janela espacada titulo="Link de nova senha" aoFechar={aoFechar}>
      {!link ? (
        <form onSubmit={gerar}>
          <p>Antes de gerar, confirme que está falando com a pessoa certa. Quem abrir o link entra na conta.</p>
          <Campo rotulo="E-mail da conta">
            {(id) => <input id={id} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required />}
          </Campo>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao principal" disabled={ocupado}>Gerar link</button>
        </form>
      ) : (
        <div className="convite">
          <p><b>Link pronto para {email}.</b> Serve uma vez e vale 1 hora.</p>
          <a className="botao principal" target="_blank" rel="noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(`Crie sua nova senha do iziFood por aqui. O link vale 1 hora e é só seu: ${link}`)}`}>
            <MessageCircle /> Enviar pelo WhatsApp
          </a>
          <BotaoAcao classe="secundario" acao={async () => {
            await navigator.clipboard.writeText(link).then(() => setCopiado(true), () => setErro(link));
          }}>
            {copiado ? "Link copiado" : "Copiar link"}
          </BotaoAcao>
          {erro && <p className="erro">{erro}</p>}
        </div>
      )}
    </Janela>
  );
}
