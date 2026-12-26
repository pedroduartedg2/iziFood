import { ChevronRight, Download, ExternalLink, QrCode as IconeQr } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { encode } from "uqr";
import { Janela } from "../componentes/Base";
import { Esqueleto } from "../componentes/Esqueleto";
import { tema } from "../lib/cores";
import { reais } from "../lib/formato";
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
import { JanelaBloqueados, JanelaEquipe, JanelaFixos } from "./Pessoas";
import { JanelaPlano, situacaoFatura } from "./Plano";
import { JanelaWhatsApp, resumoWhatsApp, type WhatsAppDaLoja } from "./WhatsApp";

type Aberta = Ajuste | "mercado-pago" | "perfil" | "cupons" | "fidelidade" | "meio" | "impressao" | "fixos" | "equipe" | "bloqueados" | "unidade" | "plano" | "whatsapp" | "qr" | "sair" | null;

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

  const faturaAberta = plano?.faturas.find((f) => !f.paga_em);
  const cobra = plano && (plano.comissao_bps || plano.mensalidade_centavos || plano.faturas.length);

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
            linha("fixos", "Meus entregadores", fixos.length ? fixos.map((f) => f.nome.split(" ")[0]).join(", ") : "Convide quem já entrega para você"),
            linha("impressao", "Impressão da comanda", props.imprimeSozinha ? "Sai sozinha neste aparelho" : "Você toca na impressora de cada pedido"),
          ])}
          {grupo("Receber e pagar", [
            loja && dono && ajustar("pix"),
            loja && dono && (temMp || contaMp) && linha("mercado-pago", "Pix automático e cartão",
              contaMp ? "Ligado. O pedido é confirmado sozinho" : "Pare de conferir o banco a cada pedido"),
            dono && cobra && linha("plano", "Plano e faturas", faturaAberta
              ? `${reais(faturaAberta.total_centavos)}. ${situacaoFatura(faturaAberta)}`
              : plano.gratis_ate ? "No período grátis" : "Tudo em dia"),
          ])}
        </div>
        <div className="grupo assuntos">
          {grupo("Vender mais", [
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

      {loja && aberta && ["entrega", "horario", "pix", "dados"].includes(aberta) && (
        <JanelaAjuste qual={aberta as Ajuste} loja={loja} local={perfil} aoFechar={fechar} aoSalvar={(nova) => {
          catalogo.setLoja(nova);
          fechar();
          mostrar({ titulo: "Salvo" });
        }} />
      )}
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
      {aberta === "impressao" && (
        <JanelaImpressao perfil={perfil} ligada={props.imprimeSozinha} setLigada={props.setImprimeSozinha} imprimir={props.imprimir} aoFechar={fechar} />
      )}
      {aberta === "fixos" && (
        <JanelaFixos perfil={perfil} fixos={fixos} podeMudar={gerente} recarregar={props.recarregarFixos} aoFechar={fechar} />
      )}
      {aberta === "equipe" && <JanelaEquipe perfil={perfil} usuario={props.usuario} aoFechar={fechar} />}
      {aberta === "plano" && plano && <JanelaPlano plano={plano} recarregar={props.recarregarPlano} aoFechar={fechar} />}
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

/** Desenha um cartaz simples, pronto para imprimir e colar no balcão ou na embalagem. */
function baixarCartaz(link: string, nome: string, cor: string | null) {
  const tinta = cor ? tema(cor)["--marca-escura"]! : "#4e0880";
  const { data, size } = encode(link, { border: 0 });
  const tela = document.createElement("canvas");
  tela.width = 1000;
  tela.height = 1240;
  const c = tela.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, 1000, 1240);
  c.fillStyle = tinta;
  c.textAlign = "center";
  c.font = "800 68px 'Cairo Variable', sans-serif";
  c.fillText(nome, 500, 120, 900);
  c.font = "500 40px 'Inter Variable', sans-serif";
  c.fillText("Aponte a câmera e faça seu pedido", 500, 190, 900);
  const lado = Math.floor(760 / size);
  const x0 = (1000 - lado * size) / 2;
  c.fillStyle = "#000";
  data.forEach((fila, y) => fila.forEach((preto, x) => preto && c.fillRect(x0 + x * lado, 260 + y * lado, lado, lado)));
  c.fillStyle = tinta;
  c.font = "600 38px 'Inter Variable', sans-serif";
  c.fillText(link.replace(/^https?:\/\//, ""), 500, 1130, 900);
  const a = document.createElement("a");
  a.href = tela.toDataURL("image/png");
  a.download = `qrcode-${link.split("/").pop()}.png`;
  a.click();
}

function JanelaQr({ loja, nome, aoFechar }: { loja: Loja; nome: string; aoFechar: () => void }) {
  const link = linkDaLoja(loja);
  return (
    <Janela espacada titulo="QR Code da loja" aoFechar={aoFechar}>
      <p>Imprima e deixe no balcão, na mesa ou na embalagem.</p>
      <QrCode texto={link} />
      <button className="botao principal" onClick={() => baixarCartaz(link, nome, loja.cor)}><Download /> Baixar para imprimir</button>
    </Janela>
  );
}
