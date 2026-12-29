import { ChevronRight, FileText, MessageCircle, Pencil, Trash2, Upload } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { EscolherCidades } from "../componentes/EscolherCidades";
import { AREA_DE_VENDAS } from "../lib/apps";
import { type Local, nomeDe } from "../lib/cidadeDemo";
import { quando } from "../lib/formato";
import { apagarMaterial, type Area, enviarMaterial } from "../lib/material";
import { chamar } from "../lib/supabase";
import { linkDoConvite } from "../lib/convite";

interface Pessoa { email: string; nome: string; codigo: string; cidades: Local[]; tem_conta: boolean }

interface Trazida extends Local { id: string; nome: string; criado_em: string; representante: { email: string | null; nome: string; no_cadastro: boolean } | null }

/** Na ficha da loja: quem trouxe, e como mudar se o link não foi usado. */
export function QuemTrouxe({ loja, aoMudar }: { loja: Pick<Trazida, "representante">; aoMudar: (email: string | null) => Promise<void> }) {
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const r = loja.representante;
  if (!pessoas) {
    return (
      <div className="rp-trouxe">
        <p>{r ? <>Trazida por <b>{r.nome}</b>, {r.no_cadastro ? "pelo link ou código no cadastro" : "marcado aqui na administração"}.</> : "Sem representante. A loja veio sozinha."}</p>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="ligacao" onClick={() => void chamar<Pessoa[]>("admin_representantes").then(setPessoas, (e: Error) => setErro(e.message))}>{r ? "Mudar" : "Marcar representante"}</button>
      </div>
    );
  }
  return (
    <div className="rp-trouxe">
      <Campo rotulo="Quem trouxe esta loja">
        {(id) => (
          <select id={id} disabled={ocupado} value={r ? r.email ?? "saiu" : ""} onChange={(e) => {
            setOcupado(true);
            void aoMudar(e.target.value || null).finally(() => { setOcupado(false); setPessoas(null); });
          }}>
            <option value="">Ninguém, veio sozinha</option>
            {r && !pessoas.some((p) => p.email === r.email) && <option value={r.email ?? "saiu"} disabled>{r.nome} (saiu)</option>}
            {pessoas.map((p) => <option key={p.email} value={p.email}>{p.nome}</option>)}
          </select>
        )}
      </Campo>
      <button className="ligacao" disabled={ocupado} onClick={() => setPessoas(null)}>Deixar como está</button>
    </div>
  );
}

const convite = (p: Pessoa) => `https://wa.me/?text=${encodeURIComponent(
  `Oi, ${p.nome.split(" ")[0]}! Sua área de representante do iziFood está pronta: ${linkDoConvite(AREA_DE_VENDAS, p.email, !p.tem_conta)}\n\n`
  + (p.tem_conta ? `Entre com o e-mail ${p.email}.`
    : `Toque no link, escolha uma senha e abra o e-mail que vai chegar em ${p.email} para confirmar. Se não achar, olhe no spam.`),
)}`;

/** Quem pode abrir a área do representante e o que tem lá dentro. */
export function Representantes({ lojas, abrir }: { lojas: Trazida[]; abrir: (id: string) => void }) {
  const [vendo, setVendo] = useState<Pessoa | null>(null);
  const de = (p: Pessoa) => lojas.filter((l) => l.representante?.email === p.email);
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null);
  const [area, setArea] = useState<Area | null>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState("");
  const [editando, setEditando] = useState<Pessoa | null>(null);

  const carregar = useCallback(async () => {
    const [lista, dentro] = await Promise.all([chamar<Pessoa[]>("admin_representantes"), chamar<Area>("area_do_representante")]);
    setPessoas(lista);
    setArea(dentro);
  }, []);
  /** Faz, atualiza a tela e mostra o que deu errado. */
  const fazer = useCallback(async (acao: () => Promise<unknown>) => {
    setErro("");
    const falha = await acao().then(() => "", (e: Error) => e.message);
    const outra = await carregar().then(() => "", (e: Error) => e.message);
    setErro(falha || outra);
    return !falha;
  }, [carregar]);
  useEffect(() => void fazer(async () => {}), [fazer]);

  const salvar = async (email: string, nome: string, cidades: Local[]) => {
    await chamar("admin_liberar_representante", { p_email: email, p_nome: nome, p_cidades: cidades });
    setEditando(null);
    await fazer(async () => {});
  };

  async function enviar(arquivos: File[]) {
    await fazer(async () => {
      // Um por vez e pelo nome, para ficarem na ordem.
      for (const pdf of arquivos.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }))) {
        setEnviando(pdf.name);
        await enviarMaterial(pdf);
      }
    });
    setEnviando("");
  }

  if (!pessoas || !area) return erro ? <p className="erro" role="alert">{erro}</p> : <Esqueleto />;
  return (
    <>
      <div className="titulo-acao">
        <h1>Representantes</h1>
        <a className="botao secundario pequeno" href={AREA_DE_VENDAS} target="_blank" rel="noreferrer">Ver a área</a>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <section className="cartao largo">
        <h2>Quem pode entrar</h2>
        {pessoas.length > 0 && (
          <ul className="linhas">
            {pessoas.map((p) => (
              <li key={p.email} className="linha rp-linha rp-pessoa">
                <div><b>{p.nome}</b><span className="copiavel">{p.email}</span><small>Código {p.codigo}</small><small>{p.cidades.map(nomeDe).join(", ") || "Sem cidade ainda"}</small>{!p.tem_conta && <small>Ainda não criou a conta. Toque no balão para mandar o convite.</small>}
                  <button className="botao secundario pequeno" disabled={!de(p).length} onClick={() => setVendo(p)}>{{ 0: "Nenhuma loja ainda", 1: "1 loja" }[de(p).length] ?? `${de(p).length} lojas`}</button>
                </div>
                <button className="icone" aria-label={`Mudar ${p.nome}`} onClick={() => setEditando(p)}><Pencil /></button>
                <a className="icone" href={convite(p)} target="_blank" rel="noreferrer" aria-label={`Enviar o convite de ${p.nome} pelo WhatsApp`}><MessageCircle /></a>
                <button className="icone" aria-label={`Tirar ${p.nome}`} onClick={() => {
                  if (window.confirm(`Tirar o acesso de ${p.nome}? O código para de valer. As lojas que trouxe continuam marcadas.`)) void fazer(() => chamar("admin_tirar_representante", { p_email: p.email }));
                }}><Trash2 /></button>
              </li>
            ))}
          </ul>
        )}
        <FormPessoa key={pessoas.length} salvar={salvar} />
      </section>
      <section className="cartao largo">
        <h2>Documentos</h2>
        {area.materiais.length > 0 && (
          <ul className="linhas">
            {area.materiais.map((m) => (
              <li key={m.id} className="linha rp-linha">
                <FileText aria-hidden />
                <div><b>{m.titulo}</b></div>
                <button className="icone" aria-label={`Apagar ${m.titulo}`} onClick={() => {
                  if (window.confirm(`Apagar ${m.titulo}?`)) void fazer(() => apagarMaterial(m.id));
                }}><Trash2 /></button>
              </li>
            ))}
          </ul>
        )}
        <label className="escolher-foto rp-enviar">
          <Upload />
          <span>{enviando ? `Enviando ${enviando}` : "Enviar PDFs"}<small>Dá para escolher vários. Se o nome for igual, troca o que já está aqui.</small></span>
          <input type="file" accept="application/pdf" multiple disabled={Boolean(enviando)} onChange={(e) => {
            const arquivos = [...(e.target.files ?? [])];
            e.target.value = "";
            void enviar(arquivos);
          }} />
        </label>
      </section>
      {vendo && (
        <Janela espacada titulo={`Lojas de ${vendo.nome}`} aoFechar={() => setVendo(null)}>
          <ul className="linhas">
            {de(vendo).map((l) => (
              <li key={l.id}><button className="linha" onClick={() => { setVendo(null); abrir(l.id); }}>
                <div><b>{l.nome}</b><span>{l.cidade} - {l.uf}</span><small>Cadastro: {quando(l.criado_em)}</small></div><ChevronRight />
              </button></li>
            ))}
          </ul>
        </Janela>
      )}
      {editando && (
        <Janela espacada titulo={editando.nome} aoFechar={() => setEditando(null)}>
          <FormPessoa pessoa={editando} salvar={salvar} />
        </Janela>
      )}
    </>
  );
}

function FormPessoa({ pessoa, salvar }: { pessoa?: Pessoa; salvar: (email: string, nome: string, cidades: Local[]) => Promise<void> }) {
  const [cidades, setCidades] = useState(pessoa?.cidades ?? []);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!cidades.length) return setErro("Escolha pelo menos uma cidade.");
    const dados = new FormData(e.currentTarget);
    setErro("");
    setOcupado(true);
    await salvar(pessoa?.email ?? String(dados.get("email")), String(dados.get("nome")), cidades).catch((falha: Error) => setErro(falha.message));
    setOcupado(false);
  }
  return (
    <form className="rp-form" onSubmit={(e) => void enviar(e)}>
      <div className={pessoa ? undefined : "lado-a-lado"}>
        <Campo rotulo="Nome">{(id) => <input id={id} name="nome" defaultValue={pessoa?.nome} required minLength={2} maxLength={80} autoComplete="off" />}</Campo>
        {!pessoa && <Campo rotulo="E-mail">{(id) => <input id={id} name="email" type="email" required maxLength={200} autoComplete="off" autoCapitalize="none" />}</Campo>}
      </div>
      {!pessoa && <small>A pessoa entra com esse e-mail, por senha ou pelo Google.</small>}
      <EscolherCidades cidades={cidades} aoMudar={(novas) => {
        setCidades(novas);
        setErro("");
      }} />
      <small>Nas lojas de demonstração, a pessoa escolhe entre essas cidades.</small>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao principal" disabled={ocupado}>{pessoa ? "Salvar" : "Liberar acesso"}</button>
    </form>
  );
}
