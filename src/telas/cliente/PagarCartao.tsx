import { Lock } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { BotaoAcao, Janela } from "../../componentes/Base";
import { Esqueleto } from "../../componentes/Esqueleto";
import {
  abrirCodigo, abrirFormulario, type Brick, type CampoCodigo, type CartaoGuardado, type CodigoDoCartao, type DadosDoCartao, nomeDoCartao, textoDaRecusa, useCartao,
} from "../../lib/cartao";
import { useSessao } from "../../lib/conta";
import { reais } from "../../lib/formato";
import { chamar, supabase } from "../../lib/supabase";
import type { Acompanhamento } from "../../lib/tipos";

const FormEntrar = lazy(() => import("../Entrar").then((m) => ({ default: m.FormEntrar })));

/** O cartão é digitado no formulário do Mercado Pago, que fica dentro desta página. */
export function PagarCartao({ token, pedido, cartao, aoMudar }: {
  token: string;
  pedido: Acompanhamento;
  cartao: NonNullable<Acompanhamento["cartao"]>;
  aoMudar: () => Promise<void>;
}) {
  const { situacao, codigo, motivo, pagar, conferir } = useCartao(token);
  const [erro, setErro] = useState("");
  const { usuario } = useSessao();
  const [guardados, setGuardados] = useState<CartaoGuardado[]>();
  /** Id de um guardado, ou vazio para digitar outro. */
  const [escolhido, setEscolhido] = useState("");
  const [guardar, setGuardar] = useState(false);
  const [entrando, setEntrando] = useState(false);
  useEffect(() => {
    if (usuario === undefined) return;
    setEntrando(false);
    let saiu = false;
    const mostrar = (lista: CartaoGuardado[]) => {
      if (saiu) return;
      setGuardados(lista);
      setEscolhido(lista[0]?.id ?? "");
    };
    // Sem a lista, dá para pagar digitando.
    if (usuario) chamar<CartaoGuardado[]>("meus_cartoes", { p_token: token }).then(mostrar, () => mostrar([]));
    else mostrar([]);
    return () => void (saiu = true);
  }, [usuario, token]);
  const acabou = situacao === "paga" || situacao === "fechada";
  useEffect(() => {
    if (acabou) void aoMudar();
  }, [acabou, aoMudar]);

  if (situacao === "carregando" || acabou) {
    return <p role="status">{acabou ? "Atualizando..." : "Abrindo o pagamento..."}</p>;
  }
  if (situacao === "analise") {
    return (
      <div className="pix">
        <p className="valor">{reais(pedido.total_centavos)}</p>
        <p className="esperando" role="status">O banco está analisando o pagamento. Quando responder, esta tela muda sozinha.</p>
      </div>
    );
  }
  if (situacao === "verificar" && codigo) {
    return (
      <div className="pix">
        <p>O seu banco pediu uma confirmação. Siga os passos abaixo para terminar.</p>
        <Confirmacao endereco={codigo} aoTerminar={conferir} />
        <OutroJeito token={token} pedido={pedido} cartao={cartao} aoMudar={aoMudar} />
      </div>
    );
  }
  const podeDigitar = situacao === "pronto" && cartao.chave;
  const recado = erro || (motivo && textoDaRecusa(motivo));
  const salvo = guardados?.find((c) => c.id === escolhido);
  const enviar = async (dados: DadosDoCartao | CodigoDoCartao) => {
    setErro("");
    await pagar(dados).catch((e: Error) => {
      setErro(e.message);
      void conferir(); // a cobrança pode ter saído antes de a conexão cair
    });
  };
  return (
    <div className="pix">
      <p className="valor">{reais(pedido.total_centavos)}</p>
      {podeDigitar ? (
        <>
          {pedido.a_pagar && <p>O valor fica reservado no cartão e só é cobrado se a loja aceitar.</p>}
          {recado && <p className="erro" role="alert">{recado}</p>}
          {!guardados && <p className="esperando" role="status">Abrindo o pagamento...</p>}
          {guardados && guardados.length > 0 && (
            <fieldset className="opcoes">
              <legend>Com qual cartão?</legend>
              {guardados.map((c) => (
                <label key={c.id}>
                  <input type="radio" name="guardado" checked={escolhido === c.id} onChange={() => setEscolhido(c.id)} />
                  <span>{nomeDoCartao(c)}</span>
                </label>
              ))}
              <label>
                <input type="radio" name="guardado" checked={!escolhido} onChange={() => setEscolhido("")} />
                <span>Outro cartão</span>
              </label>
            </fieldset>
          )}
          {salvo && <DigitarCodigo key={salvo.id} chave={cartao.chave!} cartao={salvo} aoEnviar={enviar} />}
          {guardados && !salvo && (
            <>
              {usuario ? (
                <label className="marcar">
                  <input type="checkbox" checked={guardar} onChange={(e) => setGuardar(e.target.checked)} />
                  <span>Guardar este cartão<small>Na próxima compra nesta loja, você digita só o código de segurança.</small></span>
                </label>
              ) : (
                <button className="botao texto" onClick={() => setEntrando(true)}>Entrar na conta para guardar o cartão</button>
              )}
              <DigitarCartao
                key={cartao.chave} chave={cartao.chave!} centavos={pedido.total_centavos}
                rodape="Crédito, à vista. O número do cartão vai direto para o Mercado Pago. A loja e o iziFood não veem."
                aoEnviar={(dados) => enviar({ ...dados, guardar: Boolean(usuario) && guardar })}
              />
            </>
          )}
        </>
      ) : (
        <p className="faixa" role="status">
          {situacao === "limite" ? "Já foram muitas tentativas com cartão neste pedido." : "A loja não está recebendo cartão pelo app agora."} Escolha outro jeito de pagar.
        </p>
      )}
      <OutroJeito token={token} pedido={pedido} cartao={cartao} aoMudar={aoMudar} aberto={!podeDigitar || Boolean(recado)} />
      {entrando && (
        <Janela titulo="Sua conta iziFood" aoFechar={() => setEntrando(false)}>
          <Suspense fallback={<Esqueleto como="campos" />}>
            <div className="entrar-cliente">
              <p>O cartão fica guardado na sua conta. Depois de entrar, continue o pagamento aqui.</p>
              <FormEntrar inicial="entrar" volta={`/pedido/${token}`} />
            </div>
          </Suspense>
        </Janela>
      )}
    </div>
  );
}

/** Cartão guardado: falta só o código de segurança, que o Mercado Pago não guarda. */
function DigitarCodigo({ chave, cartao, aoEnviar }: { chave: string; cartao: CartaoGuardado; aoEnviar: (dados: CodigoDoCartao) => Promise<void> }) {
  const [estado, setEstado] = useState<"abrindo" | "aberto" | "falhou">("abrindo");
  const [vez, setVez] = useState(0);
  const [falta, setFalta] = useState("");
  const campo = useRef<CampoCodigo>(undefined);

  useEffect(() => {
    let saiu = false;
    setEstado("abrindo");
    abrirCodigo({ onde: "codigo-mp", chave, cartao, aoAbrir: () => !saiu && setEstado("aberto") }).then((c) => {
      if (saiu) c.unmount();
      else campo.current = c;
    }, () => !saiu && setEstado("falhou"));
    return () => {
      saiu = true;
      campo.current?.unmount();
      campo.current = undefined;
    };
  }, [chave, cartao, vez]);

  if (estado === "falhou") {
    return (
      <>
        <p className="erro" role="alert">O campo do código não abriu.</p>
        <button className="botao secundario" onClick={() => setVez((v) => v + 1)}>Tentar de novo</button>
      </>
    );
  }
  return (
    <>
      <div className="campo">
        <span id="codigo-nome">Código de segurança</span>
        <div id="codigo-mp" role="group" aria-labelledby="codigo-nome" aria-describedby="codigo-onde" />
        <small id="codigo-onde">{cartao.digitos === 4 ? "Os 4 números na frente do cartão." : "Os 3 números atrás do cartão."}</small>
        {falta && <p className="erro" role="alert">{falta}</p>}
      </div>
      {estado === "abrindo" ? <p className="esperando" role="status">Abrindo o pagamento...</p> : (
        <BotaoAcao classe="principal" acao={async () => {
          setFalta("");
          let dados;
          try {
            dados = await campo.current!.gerar();
          } catch (e) {
            return setFalta((e as Error).message);
          }
          await aoEnviar({ ...dados, guardado: cartao.id });
        }}>Pagar com {nomeDoCartao(cartao)}</BotaoAcao>
      )}
      <small className="seguro"><Lock aria-hidden /> Crédito, à vista. O código vai direto para o Mercado Pago. A loja e o iziFood não veem.</small>
    </>
  );
}

export function DigitarCartao({ chave, centavos, botao, rodape, aoEnviar }: {
  chave: string;
  centavos: number;
  botao?: string;
  rodape: string;
  aoEnviar: (dados: DadosDoCartao) => Promise<void>;
}) {
  const [estado, setEstado] = useState<"abrindo" | "aberto" | "falhou">("abrindo");
  const [vez, setVez] = useState(0);
  const enviar = useRef(aoEnviar);
  useEffect(() => void (enviar.current = aoEnviar));

  useEffect(() => {
    let brick: Brick | undefined;
    let saiu = false;
    setEstado("abrindo");
    const falhar = () => !saiu && setEstado("falhou");
    // Quem entrou na conta não digita o e-mail de novo.
    supabase.auth.getSession().then(({ data }) => abrirFormulario({
      onde: "cartao-mp", chave, centavos, botao, email: data.session?.user.email,
      aoAbrir: () => !saiu && setEstado("aberto"),
      aoFalhar: falhar,
      // O formulário só serve uma vez: depois da resposta, abre outro limpo.
      aoEnviar: async (dados) => {
        await enviar.current(dados);
        if (!saiu) setVez((v) => v + 1);
      },
    })).then((b) => (saiu ? b.unmount() : void (brick = b)), falhar);
    return () => {
      saiu = true;
      brick?.unmount();
    };
  }, [chave, centavos, botao, vez]);

  return (
    <>
      {estado === "abrindo" && <p className="esperando" role="status">Abrindo o formulário do cartão...</p>}
      {estado === "falhou" && (
        <>
          <p className="erro" role="alert">O formulário do cartão não abriu.</p>
          <button className="botao secundario" onClick={() => setVez((v) => v + 1)}>Tentar de novo</button>
        </>
      )}
      <div id="cartao-mp" hidden={estado === "falhou"} />
      <small className="seguro"><Lock aria-hidden /> {rodape}</small>
    </>
  );
}

/** A página do banco. Ela avisa quando a pessoa termina. */
function Confirmacao({ endereco, aoTerminar }: { endereco: string; aoTerminar: () => Promise<void> }) {
  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if ((e.data as { status?: string } | null)?.status === "COMPLETE") void aoTerminar();
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, [aoTerminar]);
  return <iframe className="confirmacao" src={endereco} title="Confirmação do banco" />;
}

function OutroJeito({ token, pedido, cartao, aoMudar, aberto = false }: {
  token: string;
  pedido: Acompanhamento;
  cartao: NonNullable<Acompanhamento["cartao"]>;
  aoMudar: () => Promise<void>;
  aberto?: boolean;
}) {
  const [erro, setErro] = useState("");
  const trocar = (p_pagamento: "pix" | "cartao") => async () => {
    setErro("");
    try {
      await chamar("trocar_pagamento", { p_token: token, p_pagamento });
    } catch (e) {
      setErro((e as Error).message);
    }
    await aoMudar();
  };
  return (
    <details open={aberto || undefined}>
      <summary>Pagar de outro jeito</summary>
      <div className="acoes">
        {erro && <p className="erro" role="alert">{erro}</p>}
        {cartao.tem_pix && <BotaoAcao classe="secundario" acao={trocar("pix")}>Pagar com Pix</BotaoAcao>}
        <BotaoAcao classe="secundario" acao={trocar("cartao")}>Passar o cartão na {pedido.retirada ? "loja" : "entrega"}</BotaoAcao>
      </div>
    </details>
  );
}
