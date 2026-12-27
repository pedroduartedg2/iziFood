import { useCallback, useEffect, useState } from "react";
import { BotaoAcao, Janela } from "../../componentes/Base";
import { Esqueleto } from "../../componentes/Esqueleto";
import { type CartaoGuardado, nomeDoCartao } from "../../lib/cartao";
import { chamar } from "../../lib/supabase";

/** Os cartões que a pessoa guardou. Cada um vale na loja em que foi usado. */
export function MeusCartoes({ aoFechar }: { aoFechar: () => void }) {
  const [cartoes, setCartoes] = useState<CartaoGuardado[]>();
  const [apagando, setApagando] = useState<CartaoGuardado | null>(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    setErro("");
    try {
      setCartoes(await chamar<CartaoGuardado[]>("meus_cartoes"));
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);
  useEffect(() => void carregar(), [carregar]);

  if (apagando) {
    return (
      <Janela espacada titulo="Apagar cartão?" aoFechar={aoFechar}>
        <p>{nomeDoCartao(apagando)}, usado em {apagando.loja}. Para pagar com ele de novo, você vai digitar todos os dados.</p>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="acoes">
          <BotaoAcao classe="perigo" acao={async () => {
            setErro("");
            try {
              await chamar("apagar_cartao", { p_id: apagando.id });
              await carregar();
              setApagando(null);
            } catch (e) {
              setErro((e as Error).message);
            }
          }}>Apagar cartão</BotaoAcao>
          <button className="botao texto" onClick={() => setApagando(null)}>Voltar</button>
        </div>
      </Janela>
    );
  }
  return (
    <Janela espacada titulo="Meus cartões" aoFechar={aoFechar}>
      {erro ? (
        <>
          <p className="erro" role="alert">{erro}</p>
          <button className="botao secundario" onClick={() => void carregar()}>Tentar de novo</button>
        </>
      ) : !cartoes ? <Esqueleto /> : cartoes.length ? (
        <>
          <p>Cada cartão vale na loja em que você guardou. O número fica no Mercado Pago, e não aqui.</p>
          <ul className="linhas">
            {cartoes.map((c) => (
              <li key={c.id} className="linha">
                <div><b>{nomeDoCartao(c)}</b><small>{c.loja}. {c.vencido ? "Venceu em" : "Vale até"} {c.validade}</small></div>
                <button className="botao secundario pequeno" aria-label={`Apagar ${nomeDoCartao(c)}`} onClick={() => setApagando(c)}>Apagar</button>
              </li>
            ))}
          </ul>
        </>
      ) : <p>Você ainda não guardou nenhum. Ao pagar com cartão no app, marque “Guardar este cartão”.</p>}
    </Janela>
  );
}
