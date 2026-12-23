import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Campo, Carregando, Janela } from "../componentes/Base";
import { CampoTelefone } from "../componentes/Campos";
import { dataCompleta, formatarTelefone, soDigitos, telefoneValido } from "../lib/formato";
import { VERSAO_ACEITE } from "../lib/legal";
import { normalizarChave } from "../lib/pix";
import { chamar } from "../lib/supabase";
import type { Documentos, SituacaoDocumentos, Veiculo } from "../lib/tipos";

const CATEGORIAS = ["A", "AB", "B", "AC", "C", "AD", "D", "AE", "E"];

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

export function FormDocumentos(props: { veiculo: Veiculo | null; atual: Documentos | null; aoSalvar: () => void | Promise<void> }) {
  const { atual } = props;
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const precisaCnh = props.veiculo === "moto" || props.veiculo === "carro";

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const telefone = telefoneValido(texto("contato_telefone"));
    const cnh = soDigitos(texto("cnh_numero"));
    const mei = texto("mei") ? normalizarChave("documento", texto("mei")) : null;
    if (precisaCnh && cnh.length !== 11) return setErro("O número de registro da CNH tem 11 dígitos.");
    if (!telefone) return setErro("Digite o celular do contato com DDD, por exemplo (11) 99999-0000.");
    if (texto("mei") && mei?.length !== 14) return setErro("Confira o CNPJ do MEI. São 14 caracteres.");
    if (texto("seguro_validade") && !texto("seguro")) return setErro("Escreva o nome da seguradora.");
    setErro("");
    setOcupado(true);
    try {
      await chamar("salvar_documentos", {
        p_contato_nome: texto("contato_nome"),
        p_contato_telefone: telefone,
        p_aceite: dados.get("aceite") ? VERSAO_ACEITE : "",
        // Quem troca a moto pela bicicleta não perde a CNH já informada.
        p_cnh_numero: precisaCnh ? cnh : atual?.cnh_numero ?? null,
        p_cnh_categoria: precisaCnh ? texto("cnh_categoria") : atual?.cnh_categoria ?? null,
        p_cnh_validade: precisaCnh ? texto("cnh_validade") : atual?.cnh_validade ?? null,
        p_mei: mei,
        p_seguro: texto("seguro") || null,
        p_seguro_validade: texto("seguro_validade") || null,
      });
      await props.aoSalvar();
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  return (
    <form onSubmit={salvar}>
      {precisaCnh && (
        <>
          <Campo rotulo="Número de registro da CNH" dica="São 11 números, na frente do documento.">
            {(id) => <input id={id} name="cnh_numero" inputMode="numeric" autoComplete="off" maxLength={14} defaultValue={atual?.cnh_numero ?? ""} required />}
          </Campo>
          <div className="lado-a-lado">
            <Campo rotulo="Categoria">
              {(id) => (
                <select id={id} name="cnh_categoria" defaultValue={atual?.cnh_categoria ?? ""} required>
                  <option value="" disabled>Escolha</option>
                  {CATEGORIAS.map((c) => <option key={c}>{c}</option>)}
                </select>
              )}
            </Campo>
            <Campo rotulo="Validade">
              {(id) => <input id={id} name="cnh_validade" type="date" defaultValue={atual?.cnh_validade ?? ""} required />}
            </Campo>
          </div>
        </>
      )}
      <Campo rotulo="Contato de emergência" dica="Alguém que podemos avisar se acontecer algo com você. Avise a pessoa.">
        {(id) => <input id={id} name="contato_nome" autoComplete="off" placeholder="Nome" minLength={2} maxLength={80} defaultValue={atual?.contato_nome} required />}
      </Campo>
      <CampoTelefone rotulo="Celular do contato" nome="contato_telefone" inicial={atual?.contato_telefone} />
      <details open={Boolean(atual?.mei_cnpj || atual?.seguro)}>
        <summary>MEI e seguro (opcional)</summary>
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
      </details>
      <div className="condicoes">
        <b>Como funciona o trabalho</b>
        <ul className="consequencias">
          <li>Você trabalha por conta própria. Escolhe quando fica online e pode recusar qualquer entrega, sem punição.</li>
          <li>O valor de cada entrega aparece antes de você aceitar. Quem paga é a loja, não o iziFood.</li>
          <li>Hoje o iziFood não oferece seguro de acidentes. Recomendamos ter um e manter o INSS em dia.</li>
          <li>Você tem 18 anos ou mais, usa os equipamentos de segurança e segue as leis de trânsito e as regras da sua cidade para entregas.</li>
        </ul>
        <small>Este aceite não tira nenhum direito que a lei garante a você.</small>
        <label className="marcar">
          <input type="checkbox" name="aceite" defaultChecked={atual?.aceite_versao === VERSAO_ACEITE} required />
          Li e concordo
        </label>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao principal" disabled={ocupado}>{atual ? "Salvar" : "Enviar cadastro"}</button>
    </form>
  );
}

/** Para quem opera o iziFood conferir antes de aprovar. */
export function JanelaDocumentos({ id, nome, aoFechar }: { id: string; nome: string; aoFechar: () => void }) {
  const [situacao, setSituacao] = useState<SituacaoDocumentos>();
  const [erro, setErro] = useState("");
  useEffect(() => {
    chamar<SituacaoDocumentos>("admin_documentos", { p_id: id }).then(setSituacao, (e: Error) => setErro(e.message));
  }, [id]);
  const d = situacao?.documentos;
  const linhas: [string, string][] = d ? [
    ["CNH", d.cnh_numero ? `${d.cnh_numero}, categoria ${d.cnh_categoria}` : "Não informada"],
    ...(d.cnh_validade ? [["Validade da CNH", dataCompleta(d.cnh_validade)] as [string, string]] : []),
    ["Contato de emergência", `${d.contato_nome}, ${formatarTelefone(d.contato_telefone)}`],
    ["MEI", d.mei_cnpj ?? "Não informado"],
    ["Seguro de acidentes", d.seguro ? `${d.seguro}${d.seguro_validade ? `, até ${dataCompleta(d.seguro_validade)}` : ""}` : "Não informado"],
    ["Aceitou as condições", `${new Date(d.aceite_em).toLocaleDateString("pt-BR")}, versão ${d.aceite_versao}`],
  ] : [];
  return (
    <Janela espacada titulo={nome} aoFechar={aoFechar}>
      {!situacao && !erro && <Carregando />}
      {erro && <p className="erro" role="alert">{erro}</p>}
      {situacao?.pendencia && <p className="observacao">{situacao.pendencia}</p>}
      {d && (
        <>
          <dl className="ficha">
            {linhas.map(([rotulo, valor]) => <div key={rotulo}><dt>{rotulo}</dt><dd>{valor}</dd></div>)}
          </dl>
          <p>O app confere só o formato e a validade. Para ter certeza, peça para a pessoa mostrar a CNH pelo WhatsApp.</p>
        </>
      )}
    </Janela>
  );
}
