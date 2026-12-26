import { useEffect, useState } from "react";
import { BotaoAcao, Janela } from "../componentes/Base";
import { CampoTelefone, Escolha } from "../componentes/Campos";
import { Formulario } from "../componentes/Formulario";
import { type AppDaMeta, carregarMeta, conectarZap } from "../lib/conectarZap";
import { dia, formatarTelefone, telefoneValido } from "../lib/formato";
import { chamar, chamarFuncao } from "../lib/supabase";
import type { Perfil } from "../lib/tipos";

/** Os valores ficam no banco, em privado.whatsapp_lojas. */
type AvisoZap = "aceito" | "pago" | "pronto" | "saiu" | "entregue" | "cancelado";

export interface WhatsAppDaLoja {
  pedido: { numero: string; avisos: AvisoZap[]; passa_das_gratis: boolean } | null;
  /** teste_ate: null depois dos 30 dias. usadas: neste mês. */
  conectado: { teste_ate: string | null; usadas: number } | null;
}

/** Os textos são iguais para todas as lojas. Só o nome e o número do pedido mudam. Quem envia é privado.texto_do_zap, no banco. */
const AVISOS: [AvisoZap, string, string, (loja: string) => string][] = [
  ["aceito", "Pedido aceito", "Assim que você aceita", (loja) => `Pedido nº 20 aceito! ${loja} está cuidando dele.`],
  ["pago", "Pagamento confirmado", "Quando o Pix ou o cartão é confirmado", (loja) => `Pagamento confirmado. ${loja} já está preparando seu pedido.`],
  ["saiu", "Saiu para entrega", "Com o nome de quem está levando", () => "Saiu para entrega! Beto está indo até você com o pedido nº 20."],
  ["pronto", "Pronto para retirar", "Só para quem vai buscar", (loja) => `Seu pedido nº 20 está pronto. Pode buscar em ${loja}.`],
  ["entregue", "Pedido entregue", "Quando a entrega termina", () => "Pedido nº 20 entregue. Bom apetite!"],
  ["cancelado", "Pedido cancelado", "Se você precisar cancelar", () => "Seu pedido nº 20 foi cancelado. Se tiver dúvida, é só responder aqui."],
];

export const resumoWhatsApp = ({ pedido, conectado }: WhatsAppDaLoja) =>
  pedido ? `${formatarTelefone(pedido.numero)}, ${conectado ? "ligado" : "esperando a conexão"}` : "Avise o cliente pelo número da loja";

export function JanelaWhatsApp({ perfil, atual, aoSalvar, aoFechar }: {
  perfil: Perfil;
  atual: WhatsAppDaLoja;
  aoSalvar: () => Promise<void>;
  aoFechar: () => void;
}) {
  const { pedido, conectado } = atual;
  const [meta, setMeta] = useState<AppDaMeta | null>(null);
  useEffect(() => {
    if (conectado) return;
    chamarFuncao<{ ligado: boolean } & AppDaMeta>("whatsapp", { acao: "status" }).then((r) => {
      if (!r.ligado) return;
      setMeta(r);
      void carregarMeta(r).catch(() => {}); // o toque tenta de novo e mostra o erro
    }, () => {});
  }, [conectado]);
  const [ligados, setLigados] = useState<AvisoZap[]>(pedido?.avisos ?? AVISOS.map(([a]) => a));
  const [fim, setFim] = useState<"pausa" | "continua">(pedido?.passa_das_gratis ? "continua" : "pausa");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function salvar(p_numero: string | null) {
    setErro("");
    setOcupado(true);
    try {
      await chamar("salvar_whatsapp", { p_empresa_id: perfil.id, p_numero, p_avisos: ligados, p_passa_das_gratis: fim === "continua" });
      await aoSalvar();
    } catch (falha) {
      setErro((falha as Error).message);
      setOcupado(false);
    }
  }

  async function conectar() {
    setErro("");
    setOcupado(true);
    try {
      const volta = await conectarZap(await carregarMeta(meta!), meta!.config);
      if (volta) {
        await chamarFuncao("whatsapp", { acao: "ligar", empresa: perfil.id, ...volta });
        await aoSalvar();
      } else {
        setErro("A conexão não terminou. Tente de novo.");
      }
    } catch (falha) {
      setErro((falha as Error).message);
    }
    setOcupado(false);
  }

  async function desconectar() {
    if (!confirm("Desconectar o WhatsApp? Seus clientes param de receber os avisos por lá.")) return;
    setErro("");
    try {
      await chamarFuncao("whatsapp", { acao: "desligar", empresa: perfil.id });
      await aoSalvar();
    } catch (falha) {
      setErro((falha as Error).message);
    }
  }

  const trocar = (a: AvisoZap) => setLigados((l) => (l.includes(a) ? l.filter((x) => x !== a) : [...l, a]));
  // Um pedido ou é entregue ou é retirado, e o cancelado não segue. A prévia mostra o caminho de uma entrega.
  const conversa = AVISOS.filter(([a]) => ligados.includes(a) && a !== "pronto" && a !== "cancelado");
  const soltos = AVISOS.filter(([a]) => ligados.includes(a) && (a === "pronto" || a === "cancelado"));

  return (
    <Janela espacada titulo="Avisos no WhatsApp" aoFechar={aoFechar}>
      <Formulario erro={erro} ocupado={ocupado}
        conferir={() => (ligados.length ? undefined : "Deixe pelo menos um aviso ligado.")}
        aoEnviar={(dados) => salvar(conectado ? pedido!.numero : telefoneValido(String(dados.get("telefone"))))}
        final={(
          <>
            <button className={meta && pedido ? "botao secundario" : "botao principal"} disabled={ocupado}>{pedido ? "Salvar" : meta ? "Continuar" : "Quero conectar meu número"}</button>
            {conectado && <BotaoAcao classe="texto" acao={desconectar}>Desconectar</BotaoAcao>}
            {pedido && !conectado && <BotaoAcao classe="texto" acao={() => salvar(null)}>Desistir</BotaoAcao>}
          </>
        )}>
        <p className="faixa">
          <span>{conectado
            ? <><b>Conectado: {formatarTelefone(pedido!.numero)}.</b> {conectado.usadas.toLocaleString("pt-BR")} {conectado.usadas === 1 ? "mensagem enviada" : "mensagens enviadas"} neste mês. A Meta dá mil grátis.{conectado.teste_ate && ` Teste grátis até ${dia(conectado.teste_ate)}.`}</>
            : meta ? (pedido
              ? <><b>Falta conectar.</b> Você continua usando o WhatsApp Business no celular, com as mesmas conversas.</>
              : <><b>Escolha os avisos e conecte seu número.</b> Precisa ser um WhatsApp Business. Ele continua funcionando no celular.</>)
            : pedido
            ? <><b>Seu pedido está guardado.</b> A conexão com o WhatsApp ainda não abriu. Quando abrir, avisamos aqui no app.</>
            : <><b>Ainda não está no ar.</b> Deixe tudo escolhido. Quando a conexão com o WhatsApp abrir, avisamos aqui no app.</>}</span>
        </p>
        {meta && pedido && !conectado && <button type="button" className="botao principal" disabled={ocupado} onClick={conectar}>Conectar com o WhatsApp</button>}
        {!conectado && <CampoTelefone rotulo="Número do WhatsApp da loja" inicial={pedido?.numero ?? perfil.telefone} />}

        <fieldset className="campo">
          <legend>O que o cliente recebe</legend>
          <ul className="linhas">
            {AVISOS.map(([a, nome, quando]) => (
              <li key={a}>
                <button type="button" className="chave mini zap-aviso" role="switch" aria-checked={ligados.includes(a)} onClick={() => trocar(a)}>
                  <span><b>{nome}</b><small>{quando}</small></span>
                  <i />
                </button>
              </li>
            ))}
          </ul>
        </fieldset>

        <section aria-label="Como fica a conversa" className="zap">
          <small>Como fica para o cliente</small>
          <p className="zap-dele">Olá! Fiz o pedido nº 20 pelo iziFood.</p>
          {conversa.map(([a, , , texto]) => <p key={a}>{texto(perfil.nome)}</p>)}
          {soltos.map(([a, nome, , texto]) => <div key={a}><small>{nome}</small><p>{texto(perfil.nome)}</p></div>)}
          {!ligados.length && <small>Nenhum aviso ligado.</small>}
        </section>
        <small>A conversa começa quando o cliente toca em receber avisos no WhatsApp, na página do pedido. Quem não toca acompanha pelo iziFood, como hoje.</small>

        <div className="campo">
          <Escolha rotulo="Quando acabarem as mensagens grátis do mês" valor={fim} aoMudar={setFim}
            opcoes={[["pausa", "Pausar os avisos"], ["continua", "Continuar enviando"]]} />
          <small>{fim === "pausa"
            ? "Você não paga nada à Meta, a dona do WhatsApp. No mês seguinte, os avisos voltam sozinhos."
            : "A Meta, dona do WhatsApp, cobra cada mensagem a mais direto de você. No período de teste, os avisos pausam mesmo assim."}</small>
        </div>

        <p className="faixa"><span><b>30 dias grátis para testar.</b> Depois, R$ 29,90 por mês, junto na sua fatura do iziFood. Nada é cobrado antes de o seu número estar conectado.</span></p>
      </Formulario>
    </Janela>
  );
}
