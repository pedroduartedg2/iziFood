import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { BotaoAcao, Campo, Carregando, Janela } from "../componentes/Base";
import { CampoDinheiro, Escolha } from "../componentes/Campos";
import { dia, paraCentavos, reais } from "../lib/formato";
import { chamar, mensagemDeErro, supabase } from "../lib/supabase";
import type { Cupom, Loja } from "../lib/tipos";
import { linkDaLoja } from "../lib/useCatalogo";
import type { Mostrar } from "./MeuCatalogo";

const desconto = (c: Cupom) => (c.tipo === "valor" ? reais(c.valor) : `${c.valor}%`);

function regras(c: Cupom) {
  return [
    `${desconto(c)} nos produtos`,
    c.minimo_centavos > 0 && `a partir de ${reais(c.minimo_centavos)}`,
    c.valido_ate && `até ${dia(c.valido_ate)}`,
    c.um_por_cliente && "um por cliente",
  ].filter(Boolean).join(", ");
}

function uso(c: Cupom) {
  const usos = c.usos === 1 ? "Usado 1 vez" : `Usado ${c.usos} vezes`;
  const limite = c.limite ? ` de ${c.limite}` : "";
  // Ligado e mesmo assim não vale: passou do dia ou do limite.
  return `${usos}${limite}${c.ativo && !c.vale ? ". Encerrado" : ""}`;
}

export function JanelaCupons({ loja, mostrar, aoFechar }: { loja: Loja; mostrar: Mostrar; aoFechar: () => void }) {
  const [cupons, setCupons] = useState<Cupom[] | null>(null);
  const [criando, setCriando] = useState(false);
  const [excluindo, setExcluindo] = useState<Cupom | null>(null);
  const [copiado, setCopiado] = useState("");
  const [erro, setErro] = useState("");

  const carregar = useCallback(
    () => chamar<Cupom[]>("cupons_da_loja", { p_empresa_id: loja.id }).then(setCupons, (e: Error) => setErro(e.message)),
    [loja.id],
  );
  useEffect(() => void carregar(), [carregar]);

  async function gravar(mudanca: PromiseLike<{ error: { message: string; code?: string } | null }>) {
    const { error } = await mudanca;
    setErro(error ? mensagemDeErro(error) : "");
    await carregar();
  }

  if (criando || cupons?.length === 0) {
    return (
      <Janela titulo="Novo cupom" aoFechar={cupons?.length ? () => setCriando(false) : aoFechar}>
        <NovoCupom loja={loja} aoCriar={async () => {
          await carregar();
          setCriando(false);
        }} />
      </Janela>
    );
  }
  if (excluindo) {
    return (
      <Janela espacada titulo={`Excluir ${excluindo.codigo}?`} aoFechar={() => setExcluindo(null)}>
        <p>Quem tentar usar vai ver que ele não vale mais. Os pedidos já feitos não mudam.</p>
        <div className="acoes">
          <BotaoAcao classe="perigo" acao={async () => {
            await gravar(supabase.from("cupons").delete().eq("id", excluindo.id));
            setExcluindo(null);
          }}>Excluir cupom</BotaoAcao>
          <button className="botao texto" onClick={() => setExcluindo(null)}>Voltar</button>
        </div>
      </Janela>
    );
  }
  return (
    <Janela espacada titulo="Cupons de desconto" aoFechar={aoFechar}>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {!cupons ? !erro && <Carregando /> : (
        <>
          <ul className="linhas">
            {cupons.map((c) => (
              <li key={c.id} className="linha cupom-gestao">
                <div>
                  <b>{c.codigo}</b>
                  <span>{regras(c)}</span>
                  <small>{uso(c)}</small>
                </div>
                <button className="chave mini" role="switch" aria-checked={c.ativo} aria-label={`${c.codigo} ligado`}
                  onClick={() => gravar(supabase.from("cupons").update({ ativo: !c.ativo }).eq("id", c.id))}>
                  <small>{c.ativo ? "Ligado" : "Desligado"}</small>
                  <i />
                </button>
                <span className="atalhos">
                  <BotaoAcao classe="secundario pequeno" acao={async () => {
                    const texto = `Use o cupom ${c.codigo} e ganhe ${desconto(c)} de desconto: ${linkDaLoja(loja)}`;
                    await navigator.clipboard.writeText(texto).then(
                      () => setCopiado(c.id),
                      () => mostrar({ titulo: "Copie e cole", corpo: texto }),
                    );
                  }}>{copiado === c.id ? <><Check /> Copiado, agora é só colar</> : <><Copy /> Copiar para divulgar</>}</BotaoAcao>
                  <button className="icone" aria-label={`Excluir ${c.codigo}`} onClick={() => setExcluindo(c)}><Trash2 /></button>
                </span>
              </li>
            ))}
          </ul>
          <button className="botao principal" onClick={() => setCriando(true)}><Plus /> Novo cupom</button>
        </>
      )}
    </Janela>
  );
}

function NovoCupom({ loja, aoCriar }: { loja: Loja; aoCriar: () => Promise<void> }) {
  const [tipo, setTipo] = useState<Cupom["tipo"]>("porcento");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function criar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const texto = (nome: string) => String(dados.get(nome) ?? "").trim();
    const codigo = texto("codigo").toUpperCase();
    const valor = tipo === "valor" ? paraCentavos(texto("valor")) : Number(texto("valor"));
    const minimo = texto("minimo") ? paraCentavos(texto("minimo")) : 0;
    if (!/^[A-Z0-9]{3,20}$/.test(codigo)) return setErro("Use de 3 a 20 letras e números no código, sem espaço nem acento.");
    if (!valor) return setErro("Digite o desconto, por exemplo 10.");
    if (minimo === null) return setErro("Digite o pedido mínimo, por exemplo 40,00.");
    if (tipo === "valor" && minimo <= valor) return setErro(`Coloque um pedido mínimo maior que ${reais(valor)}, para o pedido não sair de graça.`);
    setErro("");
    setOcupado(true);
    const { error } = await supabase.from("cupons").insert({
      loja_id: loja.id, codigo, tipo, valor, minimo_centavos: minimo,
      um_por_cliente: dados.has("um_por_cliente"),
      limite: texto("limite") ? Number(texto("limite")) : null,
      valido_ate: texto("valido_ate") || null,
    });
    if (error) {
      setErro(error.code === "23505" ? "Você já tem um cupom com esse código." : mensagemDeErro(error));
      return setOcupado(false);
    }
    await aoCriar();
  }

  return (
    <form onSubmit={criar}>
      <Campo rotulo="Código" dica="É o que a pessoa digita na sacola.">
        {(id) => <input id={id} name="codigo" className="codigo" placeholder="Ex.: INSTA10" maxLength={20} autoComplete="off" autoCapitalize="characters" required />}
      </Campo>
      <Escolha rotulo="Tipo de desconto" valor={tipo} aoMudar={setTipo} opcoes={[["porcento", "Porcentagem"], ["valor", "Valor em reais"]]} />
      <div className="lado-a-lado junto">
        {tipo === "valor" ? <CampoDinheiro key="valor" rotulo="Desconto" nome="valor" /> : (
          <Campo rotulo="Desconto em %">
            {(id) => <input id={id} name="valor" type="number" inputMode="numeric" min={1} max={90} step={1} placeholder="10" required />}
          </Campo>
        )}
        <CampoDinheiro key={tipo} rotulo={tipo === "valor" ? "Pedido mínimo" : "Mínimo (opcional)"} nome="minimo"
          obrigatorio={tipo === "valor"} vazio={tipo === "valor" ? undefined : "Sem mínimo"} />
      </div>
      <label className="marcar"><input type="checkbox" name="um_por_cliente" defaultChecked /> Cada cliente usa uma vez só</label>
      <details>
        <summary>Prazo e quantidade (opcional)</summary>
        <div className="lado-a-lado junto">
          <Campo rotulo="Vale até">{(id) => <input id={id} name="valido_ate" type="date" min={new Date().toLocaleDateString("sv")} />}</Campo>
          <Campo rotulo="Quantos usos">{(id) => <input id={id} name="limite" type="number" inputMode="numeric" min={1} max={100000} placeholder="Sem limite" />}</Campo>
        </div>
      </details>
      <small>O desconto sai do valor dos produtos e fica por conta da loja. A taxa do entregador não muda.</small>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao principal" disabled={ocupado}>Criar cupom</button>
    </form>
  );
}
