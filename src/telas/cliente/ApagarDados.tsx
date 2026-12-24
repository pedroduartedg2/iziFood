import { useState } from "react";
import { useNavigate } from "react-router";
import { BotaoAcao, Janela } from "../../componentes/Base";
import { esquecerCliente, esquecerPedidos, lerPedidos } from "../../lib/aparelho";
import { chamar } from "../../lib/supabase";

/** Quem pediu não tem conta: o que prova que o pedido é dela é ele estar guardado neste aparelho. */
export function ApagarDados() {
  const [aberta, setAberta] = useState(false);
  const [restam, setRestam] = useState<number | null>(null);
  const [erro, setErro] = useState("");
  const navegar = useNavigate();

  async function apagar() {
    setErro("");
    try {
      const apagados = await chamar<string[]>("apagar_meus_dados", { p_tokens: lerPedidos().map((p) => p.token) });
      esquecerPedidos(apagados);
      esquecerCliente();
      setRestam(lerPedidos().length);
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  const sair = () => void navegar("/", { replace: true });

  return (
    <>
      <button type="button" className="botao secundario pequeno" onClick={() => setAberta(true)}>Apagar meus dados</button>
      {aberta && restam === null && (
        <Janela espacada titulo="Apagar meus dados" aoFechar={() => setAberta(false)}>
          <p>
            Seu nome, celular, endereço, observações e comentários saem dos pedidos já encerrados que você fez neste aparelho. A loja
            fica só com os itens, o valor e a nota.
          </p>
          <p>Você deixa de ver esses pedidos, e não dá para desfazer. Se ainda precisa resolver algo com a loja, faça isso antes.</p>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="acoes">
            <BotaoAcao classe="perigo" acao={apagar}>Apagar meus dados</BotaoAcao>
            <button className="botao texto" onClick={() => setAberta(false)}>Agora não</button>
          </div>
        </Janela>
      )}
      {restam !== null && (
        <Janela espacada titulo="Dados apagados" aoFechar={sair}>
          <p>
            {restam === 0 ? "Seus dados saíram dos pedidos e deste aparelho."
              : `Seus dados saíram dos pedidos encerrados. ${restam === 1 ? "1 pedido ainda está" : `${restam} pedidos ainda estão`} em andamento: apague de novo quando terminar.`}
          </p>
          <button className="botao principal" onClick={sair}>Ver lojas</button>
        </Janela>
      )}
    </>
  );
}
