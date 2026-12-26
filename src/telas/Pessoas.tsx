import { MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { BotaoAcao, Janela, Vazio } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { Escolha } from "../componentes/Campos";
import { Avatar, useRostos } from "../componentes/Avatar";
import { type Convite, convidar, textoDoConvite } from "../lib/convite";
import { formatarTelefone, linkWhatsApp } from "../lib/formato";
import { chamar, mensagemDeErro, supabase } from "../lib/supabase";
import { type Fixo, type Papel, type Perfil, ROTULO_PAPEL, ROTULO_VEICULO } from "../lib/tipos";

/** Gera o link na hora e deixa pronto para mandar. Cada link serve para uma pessoa. */
function Convidar({ empresa, convite, rotulo }: { empresa: string; convite: Convite; rotulo: string }) {
  const [link, setLink] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => setLink(""), [convite.papel]);
  if (!link) {
    return (
      <>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <BotaoAcao classe="principal" acao={async () => {
          setErro("");
          setCopiado(false);
          await convidar(empresa, convite).then(setLink, (e: Error) => setErro(e.message));
        }}>
          {rotulo}
        </BotaoAcao>
      </>
    );
  }
  const texto = `${textoDoConvite(convite)} Entre por aqui: ${link}`;
  return (
    <div className="convite">
      <p><b>Convite pronto.</b> Mande para a pessoa. Serve para uma só e vale 7 dias.</p>
      <a className="botao principal" href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer">
        <MessageCircle /> Enviar pelo WhatsApp
      </a>
      <BotaoAcao classe="secundario" acao={async () => {
        await navigator.clipboard.writeText(link).then(() => setCopiado(true), () => setErro(link));
      }}>
        {copiado ? "Link copiado" : "Copiar link"}
      </BotaoAcao>
      {erro && <p className="erro">{erro}</p>}
    </div>
  );
}

export function JanelaFixos(props: {
  perfil: Perfil;
  fixos: Fixo[];
  podeMudar: boolean;
  recarregar: () => Promise<void>;
  aoFechar: () => void;
}) {
  const { perfil, fixos } = props;
  const [saindo, setSaindo] = useState("");
  const rostos = useRostos(fixos.map((f) => f.id));
  return (
    <Janela espacada titulo="Meus entregadores" aoFechar={props.aoFechar}>
      <p>Tem alguém que já entrega para você? Convide, e você escolhe em cada pedido se chama só os seus ou todos da cidade.</p>
      {fixos.length > 0 && (
        <ul className="linhas">
          {fixos.map((f) => (
            <li key={f.id} className="linha com-rosto">
              <Avatar nome={f.nome} foto={rostos[f.id]} />
              <div>
                <b>{f.nome}</b>
                <small>
                  {ROTULO_VEICULO[f.veiculo]}, {f.situacao === "pendente" ? "esperando aprovação do iziFood"
                    : f.situacao === "bloqueado" ? "suspenso pelo iziFood" : f.online ? "online" : "offline"}
                </small>
              </div>
              {saindo === f.id ? (
                <BotaoAcao classe="perigo pequeno" acao={async () => {
                  await chamar("remover_fixo", { p_empresa_id: perfil.id, p_entregador_id: f.id }).catch(() => {});
                  await props.recarregar();
                }}>Confirmar</BotaoAcao>
              ) : (
                <span className="contato">
                  <a className="icone" href={linkWhatsApp(f.telefone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${f.nome}`}>
                    <MessageCircle />
                  </a>
                  {props.podeMudar && <button className="botao texto pequeno" onClick={() => setSaindo(f.id)}>Remover</button>}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {props.podeMudar && (
        <Convidar empresa={perfil.id} convite={{ loja: perfil.nome, papel: "entregador" }} rotulo="Convidar entregador" />
      )}
    </Janela>
  );
}

interface Membro {
  usuario_id: string;
  nome: string;
  papel: Papel;
}

const O_QUE_FAZ = {
  atendente: "Cuida dos pedidos, abre e fecha a loja e marca produto em falta.",
  gerente: "Faz tudo do atendente e também muda cardápio, preços e ajustes. Não mexe no Pix nem na equipe.",
};
const PAPEIS = [["atendente", "Atendente"], ["gerente", "Gerente"]] as const;

export function JanelaEquipe({ perfil, usuario, aoFechar }: { perfil: Perfil; usuario: string; aoFechar: () => void }) {
  const [equipe, setEquipe] = useState<Membro[] | null>(null);
  const [papel, setPapel] = useState<"atendente" | "gerente">("atendente");
  const [mudando, setMudando] = useState("");
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from("equipe").select("usuario_id, nome, papel")
      .eq("empresa_id", perfil.id).order("criado_em");
    if (error) setErro(mensagemDeErro(error));
    else setEquipe(data as Membro[]);
  }, [perfil.id]);
  useEffect(() => void carregar(), [carregar]);

  const agir = async (funcao: string, m: Membro, extra = {}) => {
    setErro("");
    await chamar(funcao, { p_empresa_id: perfil.id, p_usuario_id: m.usuario_id, ...extra }).catch((e: Error) => setErro(e.message));
    setMudando("");
    await carregar();
  };
  const outros = (equipe ?? []).filter((m) => m.usuario_id !== usuario);
  const rostos = useRostos(outros.map((m) => m.usuario_id));

  return (
    <Janela espacada titulo="Equipe" aoFechar={aoFechar}>
      <p>Só precisa disso se mais alguém for atender com você. Cada pessoa entra com a conta dela, sem usar a sua senha.</p>
      {!equipe && !erro && <Esqueleto />}
      {outros.length > 0 && (
        <ul className="linhas">
          {outros.map((m) => (
            <li key={m.usuario_id}>
              <button className="linha com-rosto" aria-expanded={mudando === m.usuario_id}
                onClick={() => setMudando(mudando === m.usuario_id ? "" : m.usuario_id)}>
                <Avatar nome={m.nome} foto={rostos[m.usuario_id]} />
                <div><b>{m.nome}</b><small>{ROTULO_PAPEL[m.papel]}</small></div>
                <span>Mudar</span>
              </button>
              {mudando === m.usuario_id && (
                <div className="acoes linha-aberta">
                  {PAPEIS.filter(([p]) => p !== m.papel).map(([p, nome]) => (
                    <BotaoAcao key={p} classe="secundario pequeno" acao={() => agir("mudar_papel", m, { p_papel: p })}>
                      Tornar {nome.toLowerCase()}
                    </BotaoAcao>
                  ))}
                  <BotaoAcao classe="perigo pequeno" acao={() => agir("remover_da_equipe", m)}>Tirar da equipe</BotaoAcao>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <Escolha rotulo="Convidar como" valor={papel} aoMudar={setPapel} opcoes={PAPEIS} />
      <small>{O_QUE_FAZ[papel]}</small>
      <Convidar empresa={perfil.id} convite={{ loja: perfil.nome, papel }} rotulo="Criar convite" />
    </Janela>
  );
}

interface Bloqueado {
  telefone: string;
  nome: string;
  criado_em: string;
}

/** Quem não pode mais pedir nesta loja pelo app. O bloqueio é feito no histórico, no pedido da pessoa. */
export function JanelaBloqueados({ perfil, aoFechar }: { perfil: Perfil; aoFechar: () => void }) {
  const [lista, setLista] = useState<Bloqueado[] | null>(null);
  const [erro, setErro] = useState("");
  const carregar = useCallback(() => chamar<Bloqueado[]>("clientes_bloqueados", { p_empresa_id: perfil.id })
    .then(setLista, (e: Error) => setErro(e.message)), [perfil.id]);
  useEffect(() => void carregar(), [carregar]);
  return (
    <Janela espacada titulo="Clientes bloqueados" aoFechar={aoFechar}>
      <p>Para bloquear alguém, abra o pedido da pessoa em Histórico. Ela não consegue mais pedir na sua loja pelo app.</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {!lista && !erro && <Esqueleto />}
      {lista?.length === 0 && <Vazio titulo="Ninguém bloqueado" />}
      {lista && lista.length > 0 && (
        <ul className="linhas">
          {lista.map((b) => (
            <li key={b.telefone} className="linha">
              <div><b>{b.nome}</b><span className="copiavel">{formatarTelefone(b.telefone)}</span></div>
              <BotaoAcao classe="secundario pequeno" acao={() => chamar("desbloquear_cliente", { p_empresa_id: perfil.id, p_telefone: b.telefone })
                .then(carregar, (e: Error) => setErro(e.message))}>Desbloquear</BotaoAcao>
            </li>
          ))}
        </ul>
      )}
    </Janela>
  );
}
