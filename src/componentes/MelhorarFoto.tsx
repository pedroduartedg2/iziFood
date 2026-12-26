import { ChevronsLeftRight, Sparkles, Undo2 } from "lucide-react";
import { type PointerEvent, useEffect, useState } from "react";
import { PAINEL_DEMO } from "../lib/apps";
import { arquivoDeBase64, baixarFoto, fotoParaMelhorar } from "../lib/foto";
import { ehPronta } from "../lib/galeria";
import { chamarFuncao } from "../lib/supabase";
import { Janela } from "./Base";
import { Escolha } from "./Campos";

let ligado: Promise<boolean> | undefined;
/** Só depois de a chave da IA estar no servidor. Pergunta uma vez por visita. */
function useMelhoria() {
  const [sim, setSim] = useState(false);
  useEffect(() => {
    ligado ??= chamarFuncao<{ ligado: boolean }>("melhorar-foto", { acao: "status" }).then((r) => r.ligado, () => false);
    void ligado.then(setSim);
  }, []);
  return sim;
}

/** Embaixo da foto do item, quando ela é da loja. As da galeria já são de estúdio. */
export function BotaoMelhorar({ loja, arquivo, salva, aoTrocar }: {
  loja: string;
  arquivo: File | null;
  /** A que já está no cardápio. */
  salva: string | null;
  aoTrocar: (arquivo: File | null) => void;
}) {
  const sim = useMelhoria();
  const [aberta, setAberta] = useState(false);
  /** A que a pessoa aceitou, e a que estava antes dela. null em antes: a que está salva. */
  const [troca, setTroca] = useState<{ antes: File | null; nova: File } | null>(null);
  if (!sim || (!arquivo && (!salva || ehPronta(salva)))) return null;
  if (arquivo && arquivo === troca?.nova) {
    return (
      <div className="melhorar">
        <button type="button" className="botao secundario" onClick={() => aoTrocar(troca.antes)}><Undo2 aria-hidden /> Voltar para a foto original</button>
        <small>Foto melhorada com IA. Vale depois de salvar.</small>
      </div>
    );
  }
  return (
    <div className="melhorar">
      <button type="button" className="botao secundario" onClick={() => setAberta(true)}><Sparkles aria-hidden /> Melhorar foto com IA</button>
      {aberta && (
        <MelhorarFoto loja={loja} arquivo={arquivo} salva={salva} aoFechar={() => setAberta(false)} aoUsar={(nova) => {
          setTroca({ antes: arquivo, nova });
          aoTrocar(nova);
          setAberta(false);
        }} />
      )}
    </div>
  );
}

/** Um endereço temporário para mostrar o arquivo. */
function useUrl(arquivo: File | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!arquivo) return setUrl("");
    const nova = URL.createObjectURL(arquivo);
    setUrl(nova);
    return () => URL.revokeObjectURL(nova);
  }, [arquivo]);
  return url;
}

function MelhorarFoto({ loja, arquivo, salva, aoFechar, aoUsar }: {
  loja: string;
  arquivo: File | null;
  salva: string | null;
  aoFechar: () => void;
  aoUsar: (nova: File) => void;
}) {
  const [original, setOriginal] = useState(arquivo);
  const [fundo, setFundo] = useState<"manter" | "trocar">("manter");
  const [nova, setNova] = useState<File | null>(null);
  const [restam, setRestam] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const antes = useUrl(original);
  const depois = useUrl(nova);

  useEffect(() => {
    if (!original) baixarFoto(salva!).then(setOriginal, (falha: Error) => setErro(falha.message));
  }, [original, salva]);

  async function melhorar() {
    setErro("");
    setOcupado(true);
    try {
      const r = await chamarFuncao<{ foto: string; tipo: string; restam: number }>("melhorar-foto", { empresa: loja, foto: await fotoParaMelhorar(original!), fundo });
      setNova(arquivoDeBase64(r.foto, r.tipo));
      setRestam(r.restam);
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  return (
    <Janela titulo="Melhorar foto" aoFechar={aoFechar}>
      <div className="tela-melhorar">
        {nova && !ocupado ? <AntesEDepois antes={antes} depois={depois} /> : (
          <div className={ocupado ? "sua-foto melhorando" : "sua-foto"}>{antes && <img src={antes} alt="Sua foto" />}</div>
        )}
        {erro && !ocupado && <p className="erro" role="alert">{erro}</p>}
        {ocupado ? <p role="status">Melhorando sua foto. Leva até um minuto.</p> : nova ? (
          <>
            <p><b>O produto continua igual ao seu?</b> Arraste para comparar. Se algo mudou nele, fique com a original.</p>
            <button type="button" className="botao principal" onClick={() => aoUsar(nova)}>Usar esta foto</button>
            <button type="button" className="botao secundario" onClick={aoFechar}>Ficar com a original</button>
            <button type="button" className="botao texto" onClick={() => setNova(null)}>Tentar de outro jeito</button>
          </>
        ) : (
          <>
            <p>A IA cuida da luz, da cor e da nitidez. O produto fica como ele é, e você confere antes de usar.</p>
            <Escolha rotulo="Fundo da foto" valor={fundo} opcoes={[["manter", "Manter o meu"], ["trocar", "Igual ao da galeria"]]} aoMudar={setFundo} />
            <button type="button" className="botao principal" disabled={!original} onClick={melhorar}>{erro ? "Tentar de novo" : "Melhorar foto"}</button>
          </>
        )}
        {PAINEL_DEMO ? <small>Na demonstração é só um ajuste de luz e cor, sem IA.</small>
          : restam !== null && !ocupado && <small>{restam === 1 ? "Resta 1 foto" : `Restam ${restam} fotos`} para melhorar neste período de 30 dias.</small>}
      </div>
    </Janela>
  );
}

/** Arrastar para o lado mostra mais de uma ou de outra. As setas do teclado também movem. */
function AntesEDepois({ antes, depois }: { antes: string; depois: string }) {
  const [corte, setCorte] = useState(50);
  const [forma, setForma] = useState("1");
  function mover(e: PointerEvent<HTMLDivElement>) {
    if (e.type === "pointermove" && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    const { left, width } = e.currentTarget.getBoundingClientRect();
    setCorte(Math.min(100, Math.max(0, ((e.clientX - left) / width) * 100)));
  }
  return (
    <div className="antes-depois" onPointerDown={mover} onPointerMove={mover}
      style={{ "--corte": `${corte}%`, aspectRatio: forma, maxWidth: `calc(40dvh * ${forma})` } as React.CSSProperties}>
      <img src={depois} alt="Depois" />
      <img className="antes" src={antes} alt="Antes" onLoad={(e) => setForma(String(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight))} />
      <i aria-hidden><ChevronsLeftRight /></i>
      <b aria-hidden>Antes</b><b aria-hidden>Depois</b>
      <input type="range" min={0} max={100} value={Math.round(corte)} aria-label="Quanto da foto original aparece" onChange={(e) => setCorte(Number(e.target.value))} />
    </div>
  );
}
