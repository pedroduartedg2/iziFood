import { FileText, MessageCircle, Trash2, Upload } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Campo, Carregando } from "../componentes/Base";
import { enderecoDo } from "../lib/apps";
import { apagarMaterial, type Area, enviarMaterial } from "../lib/material";
import { chamar } from "../lib/supabase";

interface Pessoa { email: string; nome: string; tem_conta: boolean }

const convite = (p: Pessoa) => `https://wa.me/?text=${encodeURIComponent(
  `Oi, ${p.nome.split(" ")[0]}! Sua área de representante do iziFood está pronta: ${enderecoDo("cliente")}/representante\n\n`
  + (p.tem_conta ? `Entre com o e-mail ${p.email}.` : `Toque em Criar conta e use o e-mail ${p.email}. Se for Gmail, pode continuar com Google.`),
)}`;

/** Quem pode abrir a área do representante e o que tem lá dentro. */
export function Representantes() {
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null);
  const [area, setArea] = useState<Area | null>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState("");
  const [ocupado, setOcupado] = useState(false);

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

  async function liberar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formulario = e.currentTarget;
    const dados = new FormData(formulario);
    setOcupado(true);
    if (await fazer(() => chamar("admin_liberar_representante", { p_email: dados.get("email"), p_nome: dados.get("nome") }))) formulario.reset();
    setOcupado(false);
  }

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

  if (!pessoas || !area) return erro ? <p className="erro" role="alert">{erro}</p> : <Carregando />;
  return (
    <>
      <div className="titulo-acao">
        <h1>Representantes</h1>
        <Link className="botao secundario pequeno" to="/representante">Ver a área</Link>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <section className="cartao largo">
        <h2>Quem pode entrar</h2>
        {pessoas.length > 0 && (
          <ul className="linhas">
            {pessoas.map((p) => (
              <li key={p.email} className="linha rp-linha">
                <div><b>{p.nome}</b><span>{p.email}</span>{!p.tem_conta && <small>Ainda não criou a conta</small>}</div>
                <a className="icone" href={convite(p)} target="_blank" rel="noreferrer" aria-label={`Enviar o convite de ${p.nome} pelo WhatsApp`}><MessageCircle /></a>
                <button className="icone" aria-label={`Tirar ${p.nome}`} onClick={() => {
                  if (window.confirm(`Tirar o acesso de ${p.nome}?`)) void fazer(() => chamar("admin_tirar_representante", { p_email: p.email }));
                }}><Trash2 /></button>
              </li>
            ))}
          </ul>
        )}
        <form className="rp-form" onSubmit={(e) => void liberar(e)}>
          <div className="lado-a-lado">
            <Campo rotulo="Nome">{(id) => <input id={id} name="nome" required minLength={2} maxLength={80} autoComplete="off" />}</Campo>
            <Campo rotulo="E-mail">{(id) => <input id={id} name="email" type="email" required maxLength={200} autoComplete="off" autoCapitalize="none" />}</Campo>
          </div>
          <small>A pessoa entra com esse e-mail, por senha ou pelo Google.</small>
          <button className="botao principal" disabled={ocupado}>Liberar acesso</button>
        </form>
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
    </>
  );
}
