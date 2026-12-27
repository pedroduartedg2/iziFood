import { Check, Copy, Printer } from "lucide-react";
import { useState } from "react";
import { BotaoAcao, Janela } from "../componentes/Base";
import type { Pedido, Perfil } from "../lib/tipos";

const ATALHO = " --kiosk-printing";

function pedidoDeTeste(perfil: Perfil): Pedido {
  const agora = new Date().toISOString();
  return {
    id: "teste", origem: "manual", pago_em: null, confirmado_em: agora, pix_informado_em: null, pix_confirmado_em: null, pix_automatico: false, reservado: false, numero: 0,
    status: "recebido", pronto: false, so_fixos: false, retirada: true, entrega_propria: false, agendado_para: null, lembrado_em: null, empresa_id: perfil.id, loja_nome: perfil.nome,
    loja_telefone: perfil.telefone, loja_endereco: "", destino_bairro: "", taxa_centavos: 0, pagamento: "pago",
    entregador_id: null, entregador_nome: null, entregador_telefone: null, entregador_veiculo: null, entregador_placa: null, entregador_nota: null,
    troco_da_loja: null, devolver_centavos: null, devolvido_em: null, contestado_em: null, acertado_em: null, total_centavos: null, fim_automatico: null, sem_codigo: false,
    previsao_minutos: null, previsto_para: null, motivo: null, tirados: null, mudanca_aceita: null, devolucao_centavos: null, devolucao_pela_loja: false,
    criado_em: agora, atualizado_em: agora,
    cliente: {
      nome: "Teste de impressão", telefone: null, endereco: null, complemento: null, itens: "1x Se você leu isto, funcionou",
      valor_centavos: 0, troco_centavos: null, observacao: null, cupom: null, desconto_centavos: 0, nota: null,
    },
  };
}

/** Vale só para este aparelho: quem imprime é o computador ligado à impressora. */
export function JanelaImpressao(props: {
  perfil: Perfil;
  ligada: boolean;
  setLigada: (ligada: boolean) => void;
  imprimir: (pedido: Pedido) => void;
  aoFechar: () => void;
}) {
  const { ligada } = props;
  const [copiado, setCopiado] = useState(false);
  return (
    <Janela espacada titulo="Impressão da comanda" aoFechar={props.aoFechar}>
      <button className="chave" role="switch" aria-checked={ligada} onClick={() => props.setLigada(!ligada)}>
        <span>
          <b>{ligada ? "Imprime sozinha" : "Imprimir sozinha"}</b>
          <small>{ligada ? "A comanda sai quando o pedido entra em preparo" : "Hoje você toca na impressora de cada pedido"}</small>
        </span>
        <i />
      </button>
      <small>Vale só para este aparelho. Ligue no computador da impressora e deixe o iziFood aberto nele.</small>
      {ligada && (
        <section className="passo-a-passo">
          <h3>Para sair sem pedir confirmação</h3>
          <p>No Windows, com o Google Chrome:</p>
          <ol>
            <li>Deixe a impressora da cozinha como a padrão do Windows.</li>
            <li>Clique com o botão direito no atalho do Chrome e abra Propriedades.</li>
            <li>
              No campo Destino, vá até o final e cole este texto:
              <span className="copiar">
                <code>{ATALHO.trim()}</code>
                <BotaoAcao classe="secundario pequeno" acao={() => navigator.clipboard.writeText(ATALHO).then(() => setCopiado(true), () => {})}>
                  {copiado ? <><Check /> Copiado</> : <><Copy /> Copiar</>}
                </BotaoAcao>
              </span>
            </li>
            <li>Feche todas as janelas do Chrome e abra de novo por esse atalho.</li>
          </ol>
        </section>
      )}
      <button className="botao secundario" onClick={() => props.imprimir(pedidoDeTeste(props.perfil))}><Printer /> Imprimir um teste</button>
    </Janela>
  );
}
