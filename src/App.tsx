import type { Session } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { Carregando, TelaMarca } from "./componentes/Base";
import { supabase } from "./lib/supabase";
import type { Perfil } from "./lib/tipos";
import { Admin } from "./telas/Admin";
import { Entrar, NovaSenha } from "./telas/Entrar";
import { FormPerfil } from "./telas/FormPerfil";
import { Painel } from "./telas/Painel";

/** Área da loja e do entregador. */
export default function App({ admin = false }: { admin?: boolean }) {
  const [sessao, setSessao] = useState<Session | null | undefined>();
  const [recuperando, setRecuperando] = useState(false);
  const [perfil, setPerfil] = useState<Perfil | null | undefined>();
  const [falhou, setFalhou] = useState(false);
  const usuario = sessao?.user.id;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((evento, nova) => {
      setSessao(nova);
      if (evento === "PASSWORD_RECOVERY") setRecuperando(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setPerfil(undefined);
    if (!usuario) return;
    let vivo = true;
    const buscar = async () => {
      const { data, error } = await supabase.from("perfis").select("*").eq("id", usuario).maybeSingle();
      if (!vivo) return;
      setFalhou(Boolean(error));
      if (error) setTimeout(buscar, 3000);
      else setPerfil(data as Perfil | null);
    };
    void buscar();
    return () => {
      vivo = false;
    };
  }, [usuario]);

  if (sessao === undefined) return <Carregando />;
  if (recuperando && sessao) return <NovaSenha aoTerminar={() => setRecuperando(false)} />;
  if (!sessao) return <Entrar />;
  if (admin) return <Admin />;
  if (perfil === undefined) return <Carregando texto={falhou ? "Sem conexão. Tentando de novo..." : undefined} />;
  if (perfil === null) {
    return (
      <TelaMarca>
        <FormPerfil usuario={sessao.user.id} perfil={null} aoSalvar={setPerfil} />
        <button className="botao texto" onClick={() => supabase.auth.signOut()}>
          Entrar com outra conta
        </button>
      </TelaMarca>
    );
  }
  return <Painel key={perfil.id} perfil={perfil} setPerfil={setPerfil} />;
}
