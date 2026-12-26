import { FileText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Campo, Janela } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { CampoTelefone } from "../componentes/Campos";
import { type Etapa, Formulario } from "../componentes/Formulario";
import { dataCompleta, formatarTelefone, telefoneValido } from "../lib/formato";
import { enviarCnh, manterSoEstaCnh } from "../lib/foto";
import { VERSAO_ACEITE } from "../lib/legal";
import { normalizarChave } from "../lib/pix";
import { chamar, supabase } from "../lib/supabase";
import type { Documentos, SituacaoDocumentos, Veiculo } from "../lib/tipos";

/** Só as que valem para o veículo. */
const CATEGORIAS = { moto: ["A", "AB", "AC", "AD", "AE"], carro: ["B", "AB", "C", "AC", "D", "AD", "E", "AE"] };

/** undefined enquanto carrega. Só busca para entregador. */
export function useDocumentos(entregador: boolean) {
  const [situacao, setSituacao] = useState<SituacaoDocumentos>();
  const recarregar = useCallback(async () => {
    if (!entregador) return;
    await chamar<SituacaoDocumentos>("meus_documentos").then(setSituacao, () => {});
  }, [entregador]);
  useEffect(() => void recarregar(), [recarregar]);
  // Sem internet na abertura: tenta de novo até conseguir.
  useEffect(() => {
    if (!entregador || situacao) return;
    const relogio = setInterval(recarregar, 5000);
    return () => clearInterval(relogio);
  }, [entregador, situacao, recarregar]);
  return { situacao, recarregar };
}

export function FormDocumentos(props: { usuario: string; veiculo: Veiculo | null; atual: Documentos | null; aoSalvar: () => void | Promise<void> }) {
  const { atual } = props;
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const { veiculo } = props;
  const precisaCnh = veiculo === "moto" || veiculo === "carro";
  const categorias = precisaCnh ? CATEGORIAS[veiculo] : [];

  async function salvar(dados: FormData) {
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = telefoneValido(texto("contato_telefone"));
    const mei = texto("mei") ? normalizarChave("documento", texto("mei")) : null;
    if (texto("mei") && mei?.length !== 14) return setErro("Confira o CNPJ do MEI. São 14 caracteres.");
    if (texto("seguro_validade") && !texto("seguro")) return setErro("Escreva o nome da seguradora.");
    setErro("");
    setOcupado(true);
    try {
      const enviada = precisaCnh && arquivo ? await enviarCnh(props.usuario, arquivo) : null;
      await chamar("salvar_documentos", {
        p_contato_nome: texto("contato_nome"),
        p_contato_telefone: telefone,
        p_aceite: dados.get("aceite") ? VERSAO_ACEITE : "",
        // Quem troca a moto pela bicicleta não perde a CNH já enviada.
        p_cnh_arquivo: enviada ?? atual?.cnh_arquivo ?? null,
        p_cnh_categoria: precisaCnh ? texto("cnh_categoria") : atual?.cnh_categoria ?? null,
        p_cnh_validade: precisaCnh ? texto("cnh_validade") : atual?.cnh_validade ?? null,
        p_mei: mei,
        p_seguro: texto("seguro") || null,
        p_seguro_validade: texto("seguro_validade") || null,
      });
      if (enviada) void manterSoEstaCnh(props.usuario, enviada);
      setArquivo(null);
      await props.aoSalvar();
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  const cnh = (
    <>
      <label className="escolher-foto">
        <FileText aria-hidden />
        <span>
          {arquivo ? arquivo.name : atual?.cnh_arquivo ? "CNH enviada. Trocar arquivo" : "Enviar CNH digital"}
          <small>{arquivo ? "Toque para trocar" : "Arquivo em PDF"}</small>
        </span>
        <input type="file" accept="application/pdf,.pdf" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
      </label>
      <details>
        <summary>Como pegar o PDF da CNH</summary>
        <ol>
          <li>Abra o app CNH do Brasil, do governo, e entre com sua conta gov.br.</li>
          <li>Abra sua habilitação e toque em Exportar.</li>
          <li>Salve o arquivo no celular, volte aqui e escolha ele.</li>
        </ol>
      </details>
      <div className="lado-a-lado junto">
        <Campo rotulo="Categoria">
          {(id) => (
            <select id={id} name="cnh_categoria" defaultValue={categorias.includes(atual?.cnh_categoria ?? "") ? atual!.cnh_categoria! : ""} required>
              <option value="" disabled>Escolha</option>
              {categorias.map((c) => <option key={c}>{c}</option>)}
            </select>
          )}
        </Campo>
        <Campo rotulo="Validade">
          {(id) => <input id={id} name="cnh_validade" type="date" defaultValue={atual?.cnh_validade ?? ""} required />}
        </Campo>
      </div>
    </>
  );
  const contato = (
    <>
      <Campo rotulo="Nome do contato">
        {(id) => <input id={id} name="contato_nome" autoComplete="off" minLength={2} maxLength={80} defaultValue={atual?.contato_nome} required />}
      </Campo>
      <CampoTelefone rotulo="Celular do contato" nome="contato_telefone" inicial={atual?.contato_telefone} />
    </>
  );
  const protecao = (
    <>
      <p>Com o MEI em dia você contribui para o INSS, que pode pagar um auxílio se um acidente afastar você do trabalho.</p>
      <Campo rotulo="CNPJ do MEI">
        {(id) => <input id={id} name="mei" autoComplete="off" maxLength={18} defaultValue={atual?.mei_cnpj ?? ""} />}
      </Campo>
      <Campo rotulo="Seguradora do seu seguro de acidentes">
        {(id) => <input id={id} name="seguro" autoComplete="off" maxLength={80} defaultValue={atual?.seguro ?? ""} />}
      </Campo>
      <Campo rotulo="Seguro válido até">
        {(id) => <input id={id} name="seguro_validade" type="date" defaultValue={atual?.seguro_validade ?? ""} />}
      </Campo>
    </>
  );
  const condicoes = (
    <div className="condicoes">
      <ul className="consequencias">
        <li>Você trabalha por conta própria. Escolhe quando fica online e pode recusar qualquer entrega, sem punição.</li>
        <li>O valor de cada entrega aparece antes de você aceitar. Quem paga é a loja, não o iziFood.</li>
        <li>Hoje o iziFood não oferece seguro de acidentes. Recomendamos ter um e manter o INSS em dia.</li>
        <li>Você tem 18 anos ou mais, usa os equipamentos de segurança e segue as leis de trânsito e as regras da sua cidade para entregas.</li>
      </ul>
      <small>Este aceite não tira nenhum direito que a lei garante a você.</small>
      <label className="marcar">
        <input type="checkbox" name="aceite" data-falta="Marque “Li e concordo” para continuar." defaultChecked={atual?.aceite_versao === VERSAO_ACEITE} required />
        Li e concordo
      </label>
    </div>
  );
  const semCnh = () => (arquivo || atual?.cnh_arquivo ? undefined : "Envie o PDF da sua CNH digital.");
  const comum = { erro, ocupado, aoEnviar: salvar };

  // Quem já enviou volta para trocar uma coisa só: vê tudo junto.
  if (atual) {
    return (
      <Formulario {...comum} botao={ocupado ? "Enviando..." : "Salvar"}
        conferir={precisaCnh ? semCnh : undefined}>
        {precisaCnh && cnh}
        {precisaCnh && atual.cnh_arquivo && <small>Se você mudar a CNH, conferimos de novo antes da próxima entrega.</small>}
        <h3>Contato de emergência</h3>
        {contato}
        <details open={Boolean(atual.mei_cnpj || atual.seguro)}>
          <summary>MEI e seguro (opcional)</summary>
          {protecao}
        </details>
        <h3>Como funciona o trabalho</h3>
        {condicoes}
      </Formulario>
    );
  }
  const etapas: Etapa[] = [
    ...(precisaCnh ? [{ chave: "cnh", titulo: "Sua CNH digital", conteudo: cnh, conferir: semCnh }] : []),
    { chave: "contato", titulo: "Contato de emergência", apoio: "Alguém para avisarmos se acontecer algo com você. Conte para a pessoa.", conteudo: contato },
    { chave: "protecao", titulo: "MEI e seguro", apoio: "Se ainda não tem, é só continuar.", conteudo: protecao },
    { chave: "condicoes", titulo: "Como funciona o trabalho", conteudo: condicoes },
  ];
  return <Formulario {...comum} etapas={etapas} botao={ocupado ? "Enviando..." : "Enviar cadastro"} />;
}

/** Para quem opera o iziFood conferir antes de aprovar. */
export function JanelaDocumentos({ id, nome, aoFechar }: { id: string; nome: string; aoFechar: () => void }) {
  const [situacao, setSituacao] = useState<SituacaoDocumentos>();
  const [pdf, setPdf] = useState("");
  const [erro, setErro] = useState("");
  useEffect(() => {
    chamar<SituacaoDocumentos>("admin_documentos", { p_id: id }).then(async (s) => {
      setSituacao(s);
      if (!s.documentos?.cnh_arquivo) return;
      // Vale por uma hora. O link fica pronto antes do toque, porque o iPhone bloqueia aba aberta depois de uma espera.
      const { data, error } = await supabase.storage.from("cnh").createSignedUrl(s.documentos.cnh_arquivo, 3600);
      if (error) throw new Error("Não consegui abrir o PDF da CNH. Feche e tente de novo.");
      setPdf(data.signedUrl);
    }).catch((e: Error) => setErro(e.message));
  }, [id]);
  const d = situacao?.documentos;
  const linhas: [string, string][] = d ? [
    ["CNH", d.cnh_arquivo ? `Categoria ${d.cnh_categoria}` : "Não enviada"],
    ...(d.cnh_validade ? [["Validade da CNH", dataCompleta(d.cnh_validade)] as [string, string]] : []),
    ["Contato de emergência", `${d.contato_nome}, ${formatarTelefone(d.contato_telefone)}`],
    ["MEI", d.mei_cnpj ?? "Não informado"],
    ["Seguro de acidentes", d.seguro ? `${d.seguro}${d.seguro_validade ? `, até ${dataCompleta(d.seguro_validade)}` : ""}` : "Não informado"],
    ["Aceitou as condições", `${new Date(d.aceite_em).toLocaleDateString("pt-BR")}, versão ${d.aceite_versao}`],
  ] : [];
  return (
    <Janela espacada titulo={nome} aoFechar={aoFechar}>
      {!situacao && !erro && <Esqueleto />}
      {erro && <p className="erro" role="alert">{erro}</p>}
      {situacao?.pendencia && <p className="observacao">{situacao.pendencia}</p>}
      {d && (
        <>
          {pdf && <a className="botao principal" href={pdf} target="_blank" rel="noreferrer">Abrir CNH digital</a>}
          <dl className="ficha">
            {linhas.map(([rotulo, valor]) => <div key={rotulo}><dt>{rotulo}</dt><dd>{valor}</dd></div>)}
          </dl>
          {d.cnh_arquivo && (
            <div className="condicoes">
              <b>Confira no PDF antes de aprovar</b>
              <ul className="consequencias">
                <li>Nome e foto são da pessoa.</li>
                <li>Categoria e validade são as mesmas daqui.</li>
                <li>Se é definitiva ou Permissão, a provisória do primeiro ano.</li>
                <li>Se é verdadeira: leia o QR Code do PDF com o app Vio, do governo.</li>
              </ul>
            </div>
          )}
        </>
      )}
    </Janela>
  );
}
