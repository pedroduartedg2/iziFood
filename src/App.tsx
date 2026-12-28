import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Carregando, TelaMarca } from "./componentes/Base";
import { Esqueleto } from "./componentes/Esqueleto";
import { Ir } from "./componentes/Ir";
import { gravarAbreNoPainel, gravarAcesso, gravarConvite, lerAcesso, lerConvite } from "./lib/aparelho";
import { enderecoDo, ESTE_APP, NOMES, PAINEL_ANTIGO } from "./lib/apps";
import { appDoConvite, type Convite, querCriar, textoDoConvite } from "./lib/convite";
import { acharAviso, doAdmin } from "./lib/destino";
import { completarConta } from "./lib/entrada";
import { esquecerIndicacao } from "./lib/indicacao";
import { chamar, supabase, temSessao } from "./lib/supabase";
import type { Acesso, Aviso, Papel, Perfil } from "./lib/tipos";
import { criarLoja } from "./lib/unidades";
import { AbrirApp } from "./telas/AbrirApp";
import { Admin } from "./telas/Admin";
import { AceitarConvite } from "./telas/Convite";
import { Entrar, NovaSenha } from "./telas/Entrar";
import { ExcluirConta } from "./telas/ExcluirConta";
import { FormPerfil, lojaDoCadastro } from "./telas/FormPerfil";
import { Painel } from "./telas/Painel";

const TIPO = { cliente: undefined, loja: "empresa", entregador: "entregador", vendas: undefined } as const;
const vizinho = ESTE_APP === "loja" ? "entregador" : "loja";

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
    const { data } = await supabase.auth.getSession();
    if (data.session) await completarConta(data.session.user).catch((e) => console.error("conta", e));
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
  // O convite se aceita no app em que a pessoa vai trabalhar.
  const outroApp = convite && appDoConvite(convite) !== ESTE_APP && enderecoDo(appDoConvite(convite)) !== window.location.origin;
  useEffect(() => {
    if (!outroApp) return;
    gravarConvite("");
    window.location.replace(`${enderecoDo(appDoConvite(convite))}/convite/${token}`);
  }, [outroApp, convite, token]);

  const abrir = useCallback((id: string) => {
    gravarAcesso(id);
    setEscolhido(id);
    window.scrollTo(0, 0);
  }, []);

  // Quem toca num aviso vai para onde ele se resolve, na unidade certa.
  const [destino, setDestino] = useState<Aviso | null>(null);
  const aoChegar = useCallback(() => setDestino(null), []);
  const irPara = useCallback((aviso: Aviso) => {
    if (doAdmin(aviso)) return void navegar("/admin", { state: { aviso } });
    if (aviso.empresa_id) abrir(aviso.empresa_id);
    setDestino(aviso);
  }, [abrir, navegar]);
  // A notificação do celular abre o app com a etiqueta no endereço, ou manda para a janela já aberta.
  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if (e.data?.aviso) void navegar(`/painel?aviso=${encodeURIComponent(e.data.aviso)}`, { replace: true });
    };
    navigator.serviceWorker?.addEventListener("message", ouvir);
    return () => navigator.serviceWorker?.removeEventListener("message", ouvir);
  }, [navegar]);
  const [busca] = useSearchParams();
  const tocado = busca.get("aviso");
  useEffect(() => {
    if (!tocado || !usuario) return;
    void acharAviso(tocado).then((aviso) => {
      void navegar("/painel", { replace: true });
      if (aviso) irPara(aviso);
    });
  }, [tocado, usuario, navegar, irPara]);

  if (sessao === undefined || convite === undefined || outroApp) return temSessao() ? <Esqueleto como="painel" /> : <Carregando />;
  if (recuperando && sessao) return <NovaSenha aoTerminar={() => setRecuperando(false)} />;
  if (!sessao && !token && !admin && PAINEL_ANTIGO) return <AbrirApp criar={querCriar()} />;
  if (!sessao) return <Entrar aviso={convite ? textoDoConvite(convite) : undefined} />;
  if (admin) return <Admin usuario={sessao.user.id} />;
  if (!acessos) return falhou ? <Carregando texto="Sem conexão. Tentando de novo..." /> : <Esqueleto como="painel" />;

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

  const daqui = ESTE_APP === "cliente" ? acessos : acessos.filter((a) => (a.papel === "entregador") === (ESTE_APP === "entregador"));
  const atual = daqui.find((a) => a.perfil.id === escolhido) ?? daqui[0];
  if (!atual && PAINEL_ANTIGO) return <AbrirApp criar={querCriar()} />;
  if (!atual) {
    return (
      <TelaMarca>
        {trabalha && (
          <p className="faixa">
            <span>Esta conta já usa o {NOMES[vizinho]}. Aqui, você cria {ESTE_APP === "loja" ? "uma loja" : "seu perfil de entregador"}.</span>
          </p>
        )}
        <FormPerfil usuario={sessao.user.id} perfil={null} comCatalogo tipo={TIPO[ESTE_APP]} aoSalvar={async (perfil, dados) => {
          // Se o catálogo falhar, a loja já existe, e a aba Catálogo oferece criar de novo.
          const loja = perfil.tipo === "empresa" && lojaDoCadastro(dados);
          if (perfil.tipo === "empresa") esquecerIndicacao();
          if (loja) await criarLoja(perfil, loja).catch(() => {});
          await carregar();
        }} />
        <div className="alternativas">
          {ESTE_APP !== "cliente" && <Ir app={vizinho} className="botao texto" to="/painel">{ESTE_APP === "loja" ? "Faço entregas" : "Tenho uma loja"}</Ir>}
          <Ir app="cliente" className="botao texto" to="/">Só quero fazer pedidos</Ir>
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
      acessos={daqui}
      abrir={abrir}
      recarregar={carregar}
      destino={destino}
      irPara={irPara}
      aoChegar={aoChegar}
    />
  );
}
