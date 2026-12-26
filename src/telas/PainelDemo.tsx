import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router";
import { BotaoAcao } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { PAINEL_DEMO } from "../lib/apps";
import { cidadeDaDemo } from "../lib/cidadeDemo";
import { DEMOS, linkDaDemo, type TipoDemo } from "../lib/demonstracao";
import { daDemonstracao } from "../lib/estadoDemo";
import { chamar, supabase } from "../lib/supabase";
import type { Acesso, Aviso, Perfil } from "../lib/tipos";
import { Painel } from "./Painel";

const USUARIO = "dono-da-demonstracao";
const mudou = () => window.dispatchEvent(new Event("demonstracao"));

/** O painel do dono com uma loja de mentira. É a tela de verdade: quem responde no lugar do servidor é servidorDemo. */
export function PainelDemo() {
  const tipo = PAINEL_DEMO && Object.hasOwn(DEMOS, PAINEL_DEMO) ? (PAINEL_DEMO as TipoDemo) : null;
  const [acessos, setAcessos] = useState<Acesso[] | null>(null);
  const [escolhido, setEscolhido] = useState("");
  const [destino, setDestino] = useState<Aviso | null>(null);
  const [vez, setVez] = useState(0);
  const [erro, setErro] = useState("");
  const aoChegar = useCallback(() => setDestino(null), []);

  const carregar = useCallback(async () => {
    const { data } = await supabase.from("perfis").select("*").eq("tipo", "empresa");
    if (data) setAcessos((data as Perfil[]).map((perfil) => ({ perfil, papel: "dono" })));
  }, []);
  useEffect(() => {
    if (!tipo) return;
    document.title = `Painel da ${DEMOS[tipo].nome} | iziFood`;
    void carregar();
    // O cardápio aberto em outra janela manda o pedido por aqui.
    const ouvir = (e: StorageEvent) => daDemonstracao(e.key, tipo) && mudou();
    window.addEventListener("storage", ouvir);
    return () => window.removeEventListener("storage", ouvir);
  }, [tipo, carregar]);

  if (!tipo) return <Navigate to="/" replace />;
  if (!acessos) return <Esqueleto como="painel" />;
  const atual = acessos.find((a) => a.perfil.id === escolhido) ?? acessos[0]!;
  const fazer = (funcao: string) => async () => {
    setErro("");
    await chamar(funcao).then(mudou, (e: Error) => setErro(e.message));
  };
  const abrir = (id: string) => {
    setEscolhido(id);
    window.scrollTo(0, 0);
  };

  return (
    <>
      <aside className="barra-demo" aria-label="Demonstração">
        <p><b>Demonstração.</b> {erro || "Mexa à vontade: tudo aqui é de exemplo e só existe neste aparelho."}</p>
        <div>
          <BotaoAcao classe="principal pequeno" acao={fazer("demo_chegar_pedido")}>Chegar pedido</BotaoAcao>
          <a className="botao pequeno" href={linkDaDemo(`/${tipo}`, [cidadeDaDemo()])}>Cardápio</a>
          <BotaoAcao classe="pequeno" acao={async () => {
            await fazer("demo_recomecar")();
            await carregar();
            setVez(vez + 1);
          }}>Recomeçar</BotaoAcao>
        </div>
      </aside>
      <Painel
        key={`${atual.perfil.id} ${vez}`}
        usuario={USUARIO}
        acesso={atual}
        acessos={acessos}
        abrir={abrir}
        recarregar={carregar}
        destino={destino}
        irPara={(aviso) => {
          if (aviso.empresa_id) abrir(aviso.empresa_id);
          setDestino(aviso);
        }}
        aoChegar={aoChegar}
      />
    </>
  );
}
