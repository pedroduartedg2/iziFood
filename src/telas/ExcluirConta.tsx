import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { BotaoAcao, Campo, Janela } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { esquecerCliente, esquecerPedidos, gravarAbreNoPainel, gravarAcesso, lerPedidos } from "../lib/aparelho";
import { apagarFotosDe } from "../lib/foto";
import { desligarAparelho } from "../lib/notificacoes";
import { chamar, supabase } from "../lib/supabase";

interface Resumo {
  /** Por que ainda não dá para excluir. */
  impede: string | null;
  entregador: boolean;
  fecham: { id: string; nome: string; equipe: number; deve: boolean }[];
  continuam: string[];
}

const PALAVRA = "EXCLUIR";

export function ExcluirConta({ usuario }: { usuario: string }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <button type="button" className="botao texto" onClick={() => setAberta(true)}>Excluir minha conta</button>
      {aberta && <JanelaExcluir usuario={usuario} aoFechar={() => setAberta(false)} />}
    </>
  );
}

function JanelaExcluir({ usuario, aoFechar }: { usuario: string; aoFechar: () => void }) {
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [digitado, setDigitado] = useState("");
  const [excluida, setExcluida] = useState(false);
  const [erro, setErro] = useState("");
  const navegar = useNavigate();

  useEffect(() => {
    chamar<Resumo>("resumo_exclusao").then(setResumo, (e: Error) => setErro(e.message));
  }, []);

  async function excluir() {
    setErro("");
    try {
      // Confere de novo antes das fotos: pode ter chegado um pedido com a janela aberta.
      const agora = await chamar<Resumo>("resumo_exclusao");
      setResumo(agora);
      if (agora.impede) return;
      // As fotos saem antes, porque depois a pessoa perde o acesso a elas.
      for (const loja of agora.fecham) await apagarFotosDe(loja.id, "produtos");
      await apagarFotosDe(usuario, "pessoas");
      if (agora.entregador) await apagarFotosDe(usuario, "cnh");
      await desligarAparelho().catch((e) => console.error("push", e));
      await chamar("excluir_minha_conta");
      gravarAcesso("");
      gravarAbreNoPainel(false);
      // Os pedidos da conta foram apagados. Os que ainda abrem são de outra pessoa que usa este aparelho.
      const tokens = lerPedidos().map((p) => p.token);
      const abrem = await chamar<{ token: string }[]>("meus_pedidos", { p_tokens: tokens }).catch(() => []);
      esquecerPedidos(tokens.filter((t) => !abrem.some((p) => p.token === t)));
      esquecerCliente();
      setExcluida(true);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function concluir() {
    await supabase.auth.signOut({ scope: "local" });
    void navegar("/", { replace: true });
  }

  if (excluida) {
    return (
      <Janela espacada titulo="Conta excluída" aoFechar={() => void concluir()}>
        <p>Seus dados foram apagados e você já saiu do app. Se quiser voltar, é só criar outra conta.</p>
        <BotaoAcao classe="principal" acao={concluir}>Concluir</BotaoAcao>
      </Janela>
    );
  }
  return (
    <Janela espacada titulo="Excluir conta" aoFechar={aoFechar}>
      {!resumo ? !erro && <Esqueleto como="texto" /> : resumo.impede ? (
        <>
          <p>{resumo.impede}</p>
          <button className="botao secundario" onClick={aoFechar}>Entendi</button>
        </>
      ) : (
        <>
          <p>Isso apaga sua conta de vez e não dá para desfazer.</p>
          <ul className="consequencias">
            <li>Seu e-mail, seu nome, sua foto e seu acesso são apagados.</li>
            <li>Seu nome, celular e endereço saem dos pedidos que você fez com a conta, e você deixa de ver esses pedidos.</li>
            {resumo.fecham.map((l) => (
              <li key={l.id}>
                A loja <b>{l.nome}</b> sai do ar, com cardápio, fotos e pedidos.
                {l.equipe > 0 && ` ${l.equipe === 1 ? "1 pessoa da equipe perde" : `${l.equipe} pessoas da equipe perdem`} o acesso.`}
                {l.deve && " A fatura em aberto continua valendo, com o contato da loja."}
              </li>
            ))}
            {resumo.continuam.map((nome, i) => (
              <li key={i}>A loja <b>{nome}</b> continua com as outras pessoas da equipe.</li>
            ))}
            {resumo.entregador && <li>Seu perfil de entregador e sua CNH são apagados, e seu nome sai das entregas que você fez.</li>}
          </ul>
          <Campo rotulo={`Para confirmar, digite ${PALAVRA}`}>
            {(id) => (
              <input id={id} value={digitado} autoComplete="off" autoCapitalize="characters"
                onChange={(e) => setDigitado(e.target.value)} />
            )}
          </Campo>
          <div className="acoes">
            {digitado.trim().toUpperCase() === PALAVRA
              ? <BotaoAcao classe="perigo" acao={excluir}>Excluir conta</BotaoAcao>
              : <button className="botao perigo" disabled>Excluir conta</button>}
            <button className="botao texto" onClick={aoFechar}>Manter minha conta</button>
          </div>
        </>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
    </Janela>
  );
}
