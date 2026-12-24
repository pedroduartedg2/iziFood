import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Carregando, TelaMarca } from "./componentes/Base";
import { gravarAbreNoPainel, gravarAcesso, gravarConvite, lerAcesso, lerConvite } from "./lib/aparelho";
import { type Convite, textoDoConvite } from "./lib/convite";
import { paraCentavos } from "./lib/formato";
import { EH_IOS } from "./lib/instalar";
import { chamar, supabase } from "./lib/supabase";
import type { Acesso, Papel, Perfil } from "./lib/tipos";
import { criarLoja } from "./lib/unidades";
import { Admin } from "./telas/Admin";
import { AceitarConvite } from "./telas/Convite";
import { Entrar, NovaSenha } from "./telas/Entrar";
import { ExcluirConta } from "./telas/ExcluirConta";
import { FormPerfil } from "./telas/FormPerfil";
import { Painel } from "./telas/Painel";

/** Área da loja e do entregador. */
export default function App({ admin = false }: { admin?: boolean }) {
  const [sessao, setSessao] = useState<Session | null | undefined>();
  const [recuperando, setRecuperando] = useState(false);
  const [acessos, setAcessos] = useState<Acesso[] | null>(null);
  const [escolhido, setEscolhido] = useState(lerAcesso);
  const [falhou, setFalhou] = useState(false);
  const usuario = sessao?.user.id;
  const navegar = useNavigate();

  // Fica guardado no aparelho: quem cria conta sai para confirmar o e-mail e volta por outro link.
  const { token: tokenDoLink } = useParams();
  const [token, setToken] = useState(() => tokenDoLink ?? lerConvite());
  const [convite, setConvite] = useState<Convite | null | undefined>(token ? undefined : null);
  useEffect(() => {
    if (!token) return;
    gravarConvite(token);
    let vivo = true;
    const buscar = () =>
      chamar<Convite | null>("ver_convite", { p_token: token })
        .then((c) => vivo && setConvite(c), () => vivo && setTimeout(buscar, 3000));
    void buscar();
    return () => {
      vivo = false;
    };
  }, [token]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((evento, nova) => {
      setSessao(nova);
      if (evento === "PASSWORD_RECOVERY") setRecuperando(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const carregar = useCallback(async () => {
    if (!usuario) return true;
    const [meu, equipe] = await Promise.all([
      supabase.from("perfis").select("*").eq("id", usuario).eq("tipo", "entregador").maybeSingle(),
      supabase.from("equipe").select("papel, empresa:perfis(*)").eq("usuario_id", usuario).order("criado_em"),
    ]);
    const erro = Boolean(meu.error || equipe.error);
    setFalhou(erro);
    if (erro) return false;
    const unidades = equipe.data as unknown as { papel: Papel; empresa: Perfil }[];
    setAcessos([
      ...unidades.map((u) => ({ perfil: u.empresa, papel: u.papel })),
      ...(meu.data ? [{ perfil: meu.data as Perfil, papel: "entregador" as const }] : []),
    ]);
    return true;
  }, [usuario]);

  useEffect(() => {
    setAcessos(null);
    let vivo = true;
    const tentar = async () => {
      if (!(await carregar()) && vivo) setTimeout(() => vivo && void tentar(), 3000);
    };
    void tentar();
    return () => {
      vivo = false;
    };
  }, [carregar]);

  // O app instalado abre no painel para quem trabalha com o iziFood.
  const trabalha = Boolean(acessos?.length);
  useEffect(() => {
    if (trabalha) gravarAbreNoPainel(true);
  }, [trabalha]);
  // No iPhone, o app instalado não enxerga o que está guardado aqui: o começo dele precisa vir do manifesto.
  useEffect(() => {
    const manifesto = document.querySelector<HTMLLinkElement>("link[rel=manifest]");
    if (!EH_IOS || !manifesto) return;
    const antes = manifesto.href;
    manifesto.href = "/painel.webmanifest";
    return () => void (manifesto.href = antes);
  }, []);

  const abrir = useCallback((id: string) => {
    gravarAcesso(id);
    setEscolhido(id);
    window.scrollTo(0, 0);
  }, []);

  if (sessao === undefined || convite === undefined) return <Carregando />;
  if (recuperando && sessao) return <NovaSenha aoTerminar={() => setRecuperando(false)} />;
  if (!sessao) return <Entrar aviso={convite ? textoDoConvite(convite) : undefined} />;
  if (admin) return <Admin usuario={sessao.user.id} />;
  if (!acessos) return <Carregando texto={falhou ? "Sem conexão. Tentando de novo..." : undefined} />;

  const soltarConvite = async (id: string | null) => {
    gravarConvite("");
    if (id) abrir(id);
    await carregar();
    setToken("");
    setConvite(null);
    void navegar("/painel", { replace: true });
  };
  if (convite) {
    return (
      <AceitarConvite
        token={token}
        convite={convite}
        usuario={sessao.user.id}
        entregador={acessos.find((a) => a.papel === "entregador")?.perfil ?? null}
        aoTerminar={soltarConvite}
      />
    );
  }
  if (token) {
    return (
      <TelaMarca>
        <h1>Este convite não vale mais</h1>
        <p>Ele já foi usado ou passou de 7 dias. Peça outro para a loja.</p>
        <button className="botao principal" onClick={() => soltarConvite(null)}>Continuar</button>
      </TelaMarca>
    );
  }

  const atual = acessos.find((a) => a.perfil.id === escolhido) ?? acessos[0];
  if (!atual) {
    return (
      <TelaMarca>
        <FormPerfil usuario={sessao.user.id} perfil={null} comCatalogo aoSalvar={async (perfil, dados) => {
          // Se o catálogo falhar, a loja já existe, e a aba Catálogo oferece criar de novo.
          const taxa = paraCentavos(String(dados.get("taxa") ?? ""));
          if (perfil.tipo === "empresa" && taxa !== null) {
            await criarLoja(perfil, { categoria: String(dados.get("categoria")), taxa_centavos: taxa }).catch(() => {});
          }
          await carregar();
        }} />
        <div className="alternativas">
          <Link className="botao texto" to="/">Só quero fazer pedidos</Link>
          <button className="botao texto" onClick={() => supabase.auth.signOut()}>Entrar com outra conta</button>
          <ExcluirConta usuario={sessao.user.id} />
        </div>
      </TelaMarca>
    );
  }
  return (
    <Painel
      key={atual.perfil.id}
      usuario={sessao.user.id}
      acesso={atual}
      acessos={acessos}
      abrir={abrir}
      recarregar={carregar}
    />
  );
}
