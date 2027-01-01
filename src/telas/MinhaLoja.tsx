import { ChevronRight, Download, ExternalLink, QrCode as IconeQr } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Janela } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { baixarCartaz } from "../lib/cartaz";
import { dataCompleta, dia, reais } from "../lib/formato";
import { chamarPix, type ContaMp } from "../lib/mercadoPago";
import { chamar } from "../lib/supabase";
import type { Acesso, Fixo, Loja, Pedido, Plano } from "../lib/tipos";
import { copiarCatalogo } from "../lib/unidades";
import { type Catalogo, linkDaLoja } from "../lib/useCatalogo";
import { type Ajuste, JanelaAjuste, resumoAjustes } from "./Ajustes";
import { JanelaCupons } from "./Cupons";
import { QrCode } from "./cliente/PagarPix";
import { JanelaFidelidade, resumoFidelidade } from "./Fidelidade";
import { FormPerfil } from "./FormPerfil";
import { JanelaImpressao } from "./Impressao";
import { JanelaMeio, resumoMeio } from "./MeioAMeio";
import { Compartilhar, type Mostrar } from "./MeuCatalogo";
import { JanelaMercadoPago } from "./MercadoPago";
import { JanelaOferta, resumoOferta } from "./Oferta";
import { JanelaQrLocal } from "./QrLocal";
import { JanelaBloqueados, JanelaEquipe, JanelaFixos } from "./Pessoas";
import { anualAberta, faturaAberta as abertaDo, JanelaPlano, noCartao, situacaoFatura, venceEm } from "./Plano";
import { JanelaWhatsApp, resumoWhatsApp, type WhatsAppDaLoja } from "./WhatsApp";

type Aberta = Ajuste | "mercado-pago" | "perfil" | "cupons" | "fidelidade" | "meio" | "oferta" | "impressao" | "fixos" | "equipe" | "bloqueados" | "unidade" | "plano" | "whatsapp" | "qr" | "qr-local" | "sair" | null;

/** Tudo o que se ajusta de vez em quando. O dia a dia fica em Pedidos e Catálogo. */
export function MinhaLoja(props: {
  usuario: string;
  acesso: Acesso;
  acessos: Acesso[];
  catalogo: Catalogo;
  fixos: Fixo[];
  recarregarFixos: () => Promise<void>;
  plano: Plano | null;
  recarregarPlano: () => Promise<void>;
  abrir: (id: string) => void;
  recarregar: () => Promise<unknown>;
  contaMp: ContaMp | null;
  recarregarContaMp: () => Promise<void>;
  mostrar: Mostrar;
  imprimeSozinha: boolean;
  setImprimeSozinha: (ligada: boolean) => void;
  imprimir: (pedido: Pedido) => void;
  /** O ajuste que um aviso pediu para abrir. */
  ajuste: Aberta;
  aoAbrirAjuste: () => void;
}) {
  const { acesso: { perfil, papel }, catalogo, fixos, plano, contaMp, mostrar } = props;
  const { loja } = catalogo;
  const [aberta, setAberta] = useState<Aberta>(null);
  const fechar = () => setAberta(null);
  const { ajuste, aoAbrirAjuste } = props;
  useEffect(() => {
    if (!ajuste) return;
    setAberta(ajuste);
    aoAbrirAjuste();
  }, [ajuste]);
  const dono = papel === "dono";
  // Até o iziFood ter cadastro no Mercado Pago, o ajuste não aparece.
  const [temMp, setTemMp] = useState(false);
  useEffect(() => {
    if (dono) chamarPix<{ disponivel: boolean }>({ acao: "estado" }).then((r) => setTemMp(r.disponivel), () => {});
  }, [dono]);
  const [zap, setZap] = useState<WhatsAppDaLoja | null>(null);
  const recarregarZap = () => chamar<WhatsAppDaLoja>("whatsapp_da_loja", { p_empresa_id: perfil.id }).then(setZap, () => {});
  useEffect(() => {
    if (dono) void recarregarZap();
  }, [dono, perfil.id]);
  const gerente = dono || papel === "gerente";
  if (loja === undefined && !catalogo.falhou) return <Esqueleto />;

  const faturaAberta = plano ? abertaDo(plano) : undefined;
  const cobra = plano && plano.comissao_bps + plano.mensalidade_centavos + plano.faturas.length > 0;

  const linha = (qual: Exclude<Aberta, null>, titulo: string, resumo: string) => (
    <li key={qual}>
      <button className="linha" onClick={() => setAberta(qual)}>
        <div><b>{titulo}</b><span>{resumo}</span></div>
        <ChevronRight />
      </button>
    </li>
  );

  /** Um ajuste que também mostra como está: horário, entrega, Pix e a cara da loja. */
  const ajustar = (qual: Ajuste) => {
    const [, titulo, resumo] = resumoAjustes(loja!).find(([este]) => este === qual)!;
    return linha(qual, titulo, resumo);
  };
  const grupo = (nome: string, linhas: ReactNode[]) => linhas.some(Boolean) && (
    <section className="grupo">
      <h2>{nome}</h2>
      <ul className="linhas">{linhas}</ul>
    </section>
  );

  return (
    <>
      <div className="duas">
        <div className="grupo assuntos">
          {loja && (
            <section className="cartao largo link-loja">
              <div>
                <h2>Link da sua loja</h2>
                <p>Coloque no Instagram, no WhatsApp e no Google. Quem abre vê só a sua loja.</p>
              </div>
              <b className="endereco-link">{linkDaLoja(loja).replace(/^https?:\/\//, "")}</b>
              <Compartilhar loja={loja} nome={perfil.nome} mostrar={mostrar} />
              <div className="lado-a-lado junto">
                <button className="botao texto" onClick={() => setAberta("qr")}><IconeQr /> QR Code</button>
                <a className="botao texto" href={linkDaLoja(loja)} target="_blank" rel="noreferrer">Ver loja <ExternalLink /></a>
              </div>
            </section>
          )}
          {grupo("Dia a dia", [
            loja && gerente && ajustar("horario"),
            loja && gerente && ajustar("entrega"),
            loja && gerente && ajustar("local"),
            linha("fixos", "Meus entregadores", fixos.length ? fixos.map((f) => f.nome.split(" ")[0]).join(", ") : "Convide quem já entrega para você"),
            linha("impressao", "Impressão da comanda", props.imprimeSozinha ? "Sai sozinha neste aparelho" : "Você toca na impressora de cada pedido"),
          ])}
          {grupo("Receber e pagar", [
            loja && dono && ajustar("pix"),
            loja && dono && (temMp || contaMp) && linha("mercado-pago", "Pix automático e cartão",
              contaMp ? "Ligado. O pedido é confirmado sozinho" : "Pare de conferir o banco a cada pedido"),
            dono && cobra && linha("plano", "Plano e faturas", plano.anual?.vencido ? "O plano anual venceu. Renove para voltar a vender"
              : faturaAberta
              ? `${reais(faturaAberta.total_centavos)}${noCartao(plano, faturaAberta) ? ` no cartão em ${dia(plano.cartao!.em)}` : `. ${situacaoFatura(faturaAberta)}`}`
              : plano.anual && noCartao(plano, anualAberta(plano)) ? `O plano anual renova sozinho em ${dia(plano.cartao!.em)}`
              : plano.anual && plano.anual.dias <= 30 ? (anualAberta(plano)?.informada_em ? "Conferindo o Pix da renovação" : `O plano anual ${venceEm(plano.anual.dias)}`)
              : plano.anual ? `Anual, até ${dataCompleta(plano.anual.ate)}`
              : plano.gratis_ate ? "No período grátis" : "Tudo em dia"),
          ])}
        </div>
        <div className="grupo assuntos">
          {grupo("Vender mais", [
            loja && gerente && catalogo.produtos.length > 1 && linha("oferta", "Oferecer mais ao fechar", resumoOferta(loja)),
            loja && gerente && linha("cupons", "Cupons de desconto", "Crie um código para divulgar"),
            loja && gerente && linha("fidelidade", "Cartão fidelidade", resumoFidelidade(loja)),
            loja && gerente && zap && linha("whatsapp", "Avisos no WhatsApp", resumoWhatsApp(zap)),
            loja && gerente && catalogo.produtos.length > 1 && linha("meio", "Pizza meio a meio", resumoMeio(loja)),
          ])}
          {grupo("Sua loja", [
            loja && gerente && ajustar("dados"),
            gerente && linha("perfil", "Nome, telefone e endereço", perfil.endereco ?? ""),
            dono && linha("equipe", "Equipe", "Dê acesso a quem atende com você"),
            gerente && loja && linha("bloqueados", "Clientes bloqueados", "Quem não pode mais pedir pelo app"),
            dono && linha("unidade", "Outra unidade", "Abra uma filial com o mesmo cardápio"),
            !dono && linha("sair", "Sair desta loja", "Você perde o acesso aos pedidos"),
          ])}
        </div>
      </div>

      {loja && aberta && ["entrega", "local", "horario", "pix", "dados"].includes(aberta) && (
        <JanelaAjuste qual={aberta as Ajuste} loja={loja} local={perfil} aoFechar={fechar} aoSalvar={(nova) => {
          catalogo.setLoja(nova);
          // Ligou para comer no local: o próximo passo é imprimir.
          setAberta(aberta === "local" && nova.no_local ? "qr-local" : null);
          mostrar({ titulo: "Salvo" });
        }} extra={aberta === "local" && loja.no_local && (
          <button type="button" className="botao secundario" onClick={() => setAberta("qr-local")}><IconeQr /> Ver e imprimir os QR Codes</button>
        )} />
      )}
      {aberta === "qr-local" && loja && <JanelaQrLocal loja={loja} nome={perfil.nome} aoFechar={fechar} />}
      {aberta === "bloqueados" && <JanelaBloqueados perfil={perfil} aoFechar={fechar} />}
      {aberta === "mercado-pago" && loja && (
        <JanelaMercadoPago loja={loja} conta={contaMp} aoFechar={fechar} aoMudar={props.recarregarContaMp} />
      )}
      {aberta === "perfil" && (
        <Janela titulo="Dados da loja" aoFechar={fechar}>
          <FormPerfil usuario={props.usuario} perfil={perfil} aoSalvar={async () => {
            await props.recarregar();
            fechar();
            mostrar({ titulo: "Salvo" });
          }} />
        </Janela>
      )}
      {aberta === "cupons" && loja && <JanelaCupons loja={loja} mostrar={mostrar} aoFechar={fechar} />}
      {aberta === "fidelidade" && loja && (
        <JanelaFidelidade loja={loja} aoFechar={fechar} aoSalvar={async () => {
          await catalogo.recarregar();
          fechar();
          mostrar({ titulo: "Salvo" });
        }} />
      )}
      {aberta === "meio" && loja && (
        <JanelaMeio loja={loja} produtos={catalogo.produtos} aoFechar={fechar} aoSalvar={(nova) => {
          catalogo.setLoja(nova);
          fechar();
          mostrar({ titulo: "Salvo" });
        }} />
      )}
      {aberta === "oferta" && loja && (
        <JanelaOferta loja={loja} produtos={catalogo.produtos} aoFechar={fechar} aoSalvar={(nova) => {
          catalogo.setLoja(nova);
          fechar();
          mostrar({ titulo: "Salvo" });
        }} />
      )}
      {aberta === "impressao" && (
        <JanelaImpressao perfil={perfil} ligada={props.imprimeSozinha} setLigada={props.setImprimeSozinha} imprimir={props.imprimir} aoFechar={fechar} />
      )}
      {aberta === "fixos" && (
        <JanelaFixos perfil={perfil} fixos={fixos} podeMudar={gerente} recarregar={props.recarregarFixos} aoFechar={fechar} />
      )}
      {aberta === "equipe" && <JanelaEquipe perfil={perfil} usuario={props.usuario} aoFechar={fechar} />}
      {aberta === "plano" && plano && <JanelaPlano plano={plano} empresa={perfil.id} recarregar={props.recarregarPlano} aoFechar={fechar} />}
      {aberta === "whatsapp" && zap && (
        <JanelaWhatsApp perfil={perfil} atual={zap} aoFechar={fechar} aoSalvar={async () => {
          await recarregarZap();
          fechar();
          mostrar({ titulo: "Salvo" });
        }} />
      )}
      {aberta === "qr" && loja && <JanelaQr loja={loja} nome={perfil.nome} aoFechar={fechar} />}
      {aberta === "unidade" && (
        <Janela espacada titulo="Nova unidade" aoFechar={fechar}>
          <p>Ela tem pedidos, endereço e link próprios. Você troca de unidade no topo da tela, com o mesmo login.</p>
          <FormPerfil usuario={props.usuario} perfil={null} tipo="empresa" botao="Criar unidade"
            sugestao={{ nome: `${perfil.nome} `, telefone: perfil.telefone, cidade: perfil.cidade, uf: perfil.uf }}
            aoSalvar={async (nova, dados) => {
            let falhou = false;
            if (loja && dados.get("copiar")) {
              await copiarCatalogo(loja, catalogo.produtos, nova).catch(() => (falhou = true));
            }
            await props.recarregar();
            fechar();
            if (falhou) {
              mostrar({ titulo: "Unidade criada, mas o cardápio não foi copiado inteiro. Troque de unidade no topo e confira.", erro: true });
              return;
            }
            props.abrir(nova.id);
          }}>
            {loja && (
              <label className="marcar">
                <input type="checkbox" name="copiar" defaultChecked /> Copiar o cardápio de {perfil.nome}
              </label>
            )}
          </FormPerfil>
        </Janela>
      )}
      {aberta === "sair" && (
        <Janela espacada titulo={`Sair de ${perfil.nome}?`} aoFechar={fechar}>
          <p>Para voltar, você vai precisar de um novo convite.</p>
          <button className="botao perigo" onClick={async () => {
            await chamar("remover_da_equipe", { p_empresa_id: perfil.id, p_usuario_id: props.usuario })
              .catch((e: Error) => mostrar({ titulo: e.message, erro: true }));
            await props.recarregar();
          }}>Sair da loja</button>
        </Janela>
      )}
    </>
  );
}

function JanelaQr({ loja, nome, aoFechar }: { loja: Loja; nome: string; aoFechar: () => void }) {
  const link = linkDaLoja(loja);
  return (
    <Janela espacada titulo="QR Code da loja" aoFechar={aoFechar}>
      <p>Imprima e deixe no balcão ou na embalagem. Para pedir na mesa, use o ajuste Comer no local.</p>
      <QrCode texto={link} />
      <button className="botao principal" onClick={() => baixarCartaz(link, nome, loja.cor)}><Download /> Baixar para imprimir</button>
    </Janela>
  );
}
