import { BriefcaseBusiness, Check, ChevronRight, House, MapPin, Plus } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { BotaoAcao, Campo, Janela } from "../../componentes/Base";
import { CamposEndereco } from "../../componentes/CamposEndereco";
import { CampoTelefone, Escolha } from "../../componentes/Campos";
import { Formulario } from "../../componentes/Formulario";
import { Pesquisavel } from "../../componentes/Pesquisavel";
import { type Cliente, type Endereco, gravarCliente, lembrarEndereco, lerCliente, mesmaRua } from "../../lib/aparelho";
import { chaveCidade, permissaoDeLocalizacao, type Ponto, posicaoDoAparelho, temLocalizacao } from "../../lib/cidades";
import { guardarEntrega } from "../../lib/conta";
import { formatarTelefone, reais, telefoneValido } from "../../lib/formato";
import { temPrecisao } from "../../lib/longe";
import type { LocalDeEntrega } from "../../lib/preco";
import { mesmoNome } from "../../lib/texto";

/** "Casa" ou, sem apelido, a rua. */
export const nomeDoLugar = (e: Endereco) => e.apelido || e.endereco;
export const ruaEBairro = (e: Endereco) =>
  [e.endereco, e.complemento, e.bairro].filter(Boolean).join(", ");

/** Onde, na lista da loja, fica o endereço. Sem cidade guardada, só dá para saber se a loja atende uma. */
export const localDoEndereco = (e: Endereco, locais: LocalDeEntrega[]) =>
  e.cidade ? locais.find((l) => l.chave === e.cidade) : locais.length === 1 ? locais[0] : undefined;
/** O bairro como a loja escreve. Vazio: ela cobra por bairro e esse não está na lista. */
export const bairroNaLoja = (local: LocalDeEntrega | undefined, bairro: string) =>
  local?.bairros.length ? local.bairros.find((b) => mesmoNome(b.nome, bairro))?.nome ?? "" : bairro;

export function Icone({ de }: { de: Endereco }) {
  const Desenho = de.apelido === "Casa" ? House : de.apelido === "Trabalho" ? BriefcaseBusiness : MapPin;
  return <Desenho aria-hidden />;
}

export function CamposContato({ cliente }: { cliente: Cliente }) {
  return (
    <div className="lado-a-lado">
      <Campo rotulo="Seu nome">
        {(id) => <input id={id} name="nome" autoComplete="name" defaultValue={cliente.nome} minLength={2} maxLength={80} required />}
      </Campo>
      <CampoTelefone rotulo="Seu celular" inicial={cliente.telefone} />
    </div>
  );
}
export const lerContato = (form: FormData) => ({
  nome: String(form.get("nome") ?? "").trim(), telefone: telefoneValido(String(form.get("telefone") ?? "").trim())!,
});

export function SelectBairro(props: { bairros: LocalDeEntrega["bairros"]; valor: string; aoMudar: (bairro: string) => void }) {
  return (
    <Campo rotulo="Bairro">
      {(id) => (
        <select id={id} value={props.valor} onChange={(e) => props.aoMudar(e.target.value)} required>
          <option value="" disabled>Escolha</option>
          {props.bairros.map((b) => (
            <option key={b.nome} value={b.nome}>{b.nome} ({b.preco_centavos ? reais(b.preco_centavos) : "grátis"})</option>
          ))}
        </select>
      )}
    </Campo>
  );
}

/** Marca onde fica o endereço, com a pessoa nele. */
export function EstouAqui(props: { ponto?: Ponto; jaTinha?: boolean; aoMudar: (ponto?: Ponto) => void }) {
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState("");
  if (!temLocalizacao()) return null;
  async function marcar(sim: boolean) {
    setErro("");
    if (!sim) return props.aoMudar(undefined);
    setBuscando(true);
    try {
      const aqui = await posicaoDoAparelho(true);
      if (temPrecisao(aqui)) props.aoMudar(aqui.ponto);
      else setErro("O celular só deu um local aproximado. Ligue a localização precisa ou siga sem isso.");
    } catch {
      setErro((await permissaoDeLocalizacao()) === "denied"
        ? "A localização está bloqueada para este site. Dá para seguir sem isso."
        : "Não conseguimos achar sua localização. Dá para seguir sem isso.");
    }
    setBuscando(false);
  }
  return (
    <div className="estou-aqui">
      <label className="marcar">
        <input type="checkbox" checked={Boolean(props.ponto)} disabled={buscando} onChange={(e) => void marcar(e.target.checked)} />
        {props.jaTinha && props.ponto ? "Local marcado" : "Estou neste endereço agora"}
      </label>
      <small role="status" className={erro ? "erro" : undefined}>
        {erro || (buscando ? "Achando sua localização..." : "Opcional. O local vai com o pedido, para quem entrega achar mais rápido. Também avisamos se um dia você pedir para cá estando longe.")}
      </small>
    </div>
  );
}

const PRONTOS = ["Casa", "Trabalho"];

/** Tudo de um endereço, menos cidade, bairro e local, que quem usa guarda: a taxa depende deles. */
export function CamposDoEndereco(props: {
  inicial?: Endereco;
  /** Os outros endereços guardados. */
  outros: Endereco[];
  cidade: string;
  bairro: string;
  aoMudarLugar: (cidade: string, bairro: string) => void;
  ponto?: Ponto;
  aoMarcar: (ponto?: Ponto) => void;
  /** Na sacola, só vale onde a loja entrega. */
  loja?: { nome: string; locais: LocalDeEntrega[] };
  /** Fora dela, todas as cidades com loja. */
  cidades?: readonly (readonly [string, string])[];
}) {
  const { inicial, cidade, bairro, aoMudarLugar, loja, cidades = [] } = props;
  // No primeiro, só o que faz o pedido chegar. Apelido e local marcado servem para separar um endereço do outro.
  const primeiro = !inicial && !props.outros.length;
  const locais = loja?.locais ?? [];
  const atual = locais.find((l) => l.chave === cidade);
  const [tipo, setTipo] = useState(() => (inicial?.apelido
    ? PRONTOS.includes(inicial.apelido) ? inicial.apelido : "Outro"
    : props.outros.some((e) => e.apelido === "Casa") ? "Outro" : "Casa"));
  return (
    <>
      <CamposEndereco cepDepois inicial={inicial?.endereco} dica={locais.length === 1 ? `Entrega em ${locais[0]!.cidade} - ${locais[0]!.uf}.` : undefined}
        aoAchar={(achado) => {
          const chave = chaveCidade(achado.cidade, achado.uf);
          const local = locais.find((l) => l.chave === chave);
          if (loja && !local) return `${loja.nome} não entrega em ${achado.cidade} - ${achado.uf}.`;
          if (!loja && cidades.length && !cidades.some(([c]) => c === chave)) return `Ainda não temos lojas que entregam em ${achado.cidade} - ${achado.uf}.`;
          aoMudarLugar(chave, achado.bairro || chave !== cidade ? bairroNaLoja(local, achado.bairro) : bairro);
        }}>
        {locais.length > 1 && (
          <Campo rotulo="Cidade">
            {(id) => (
              <select id={id} value={cidade} onChange={(e) => aoMudarLugar(e.target.value, "")} required>
                <option value="" disabled>Escolha</option>
                {locais.map((l) => (
                  <option key={l.chave} value={l.chave}>
                    {l.cidade} - {l.uf}{!l.bairros.length && ` (${l.taxa ? reais(l.taxa) : "grátis"})`}
                  </option>
                ))}
              </select>
            )}
          </Campo>
        )}
        {cidades.length > 0 && (
          <Campo rotulo="Cidade">
            {(id) => (
              <Pesquisavel id={id} valor={cidade} vazio="Digite para achar" required aoEscolher={(nova) => aoMudarLugar(nova, bairro)}
                opcoes={cidades.map(([valor, nome]) => ({ valor, nome }))} />
            )}
          </Campo>
        )}
      </CamposEndereco>
      <div className="lado-a-lado">
        {atual?.bairros.length ? (
          <SelectBairro bairros={atual.bairros} valor={bairro} aoMudar={(novo) => aoMudarLugar(cidade, novo)} />
        ) : (
          <Campo rotulo="Bairro">
            {(id) => <input id={id} value={bairro} onChange={(e) => aoMudarLugar(cidade, e.target.value)} minLength={2} maxLength={60} required />}
          </Campo>
        )}
        <Campo rotulo="Complemento (opcional)">
          {(id) => <input id={id} name="complemento" placeholder="Apto, bloco, referência" defaultValue={inicial?.complemento} maxLength={200} />}
        </Campo>
      </div>
      {!primeiro && (
        <>
          <Escolha rotulo="Salvar como" valor={tipo} aoMudar={setTipo} opcoes={[...PRONTOS, "Outro"].map((t) => [t, t] as const)} />
          {tipo === "Outro" ? (
            <Campo rotulo="Apelido">
              {(id) => (
                <input id={id} name="apelido" autoComplete="off" placeholder="Por exemplo, casa da mãe" maxLength={30} required
                  defaultValue={inicial && !PRONTOS.includes(inicial.apelido) ? inicial.apelido : ""} />
              )}
            </Campo>
          ) : <input type="hidden" name="apelido" value={tipo} />}
          <EstouAqui ponto={props.ponto} jaTinha={Boolean(inicial?.ponto)} aoMudar={props.aoMarcar} />
        </>
      )}
    </>
  );
}

/** O que foi preenchido em CamposDoEndereco. */
export function lerEndereco(form: FormData, resto: Pick<Endereco, "id" | "bairro" | "ponto"> & { cidade: string }, inicial?: Endereco): Endereco {
  const texto = (nome: string) => String(form.get(nome) ?? "").trim();
  const novo: Endereco = {
    ...resto, bairro: resto.bairro.trim(), cidade: resto.cidade || undefined,
    apelido: texto("apelido"), endereco: texto("endereco"), complemento: texto("complemento"),
  };
  // Mudou de rua: o local marcado era o da antiga.
  if (inicial?.ponto && novo.ponto === inicial.ponto && !mesmaRua(novo, inicial)) delete novo.ponto;
  if (novo.ponto && (novo.ponto !== inicial?.ponto || inicial.leva)) novo.leva = true;
  return novo;
}

/** Numa janela que já estava aberta, começa do alto. */
function DoAlto({ children }: { children: ReactNode }) {
  const lugar = useRef<HTMLDivElement>(null);
  useEffect(() => void lugar.current?.closest("dialog")?.scrollTo(0, 0), []);
  return <div className="pilha" ref={lugar}>{children}</div>;
}

function FormEndereco(props: {
  cliente: Cliente;
  inicial?: Endereco;
  cidade: string;
  loja?: { nome: string; locais: LocalDeEntrega[] };
  cidades?: readonly (readonly [string, string])[];
  apoio?: string;
  aoSalvar: (endereco: Endereco, contato: Pick<Cliente, "nome" | "telefone">) => void | Promise<void>;
  aoVoltar?: () => void;
  /** Devolve o que deu errado. */
  aoExcluir?: () => Promise<string>;
}) {
  const { cliente, inicial } = props;
  const [id] = useState(() => inicial?.id ?? crypto.randomUUID());
  const [lugar, setLugar] = useState({ cidade: props.cidade, bairro: inicial?.bairro ?? "" });
  const [ponto, setPonto] = useState(inicial?.ponto);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const semContato = !(cliente.nome && cliente.telefone);
  return (
    <DoAlto>
      <Formulario ocupado={ocupado} erro={erro} aoVoltar={props.aoVoltar} aoEnviar={async (form) => {
        setOcupado(true);
        await props.aoSalvar(lerEndereco(form, { id, ...lugar, ponto }, inicial), semContato ? lerContato(form) : cliente);
      }} final={(
        <>
          <button className="botao principal" disabled={ocupado}>{ocupado ? "Salvando..." : "Salvar"}</button>
          {props.aoExcluir && (
            <BotaoAcao classe="texto" acao={async () => setErro(await props.aoExcluir!())}>Excluir endereço</BotaoAcao>
          )}
        </>
      )}>
        {props.apoio && <p>{props.apoio}</p>}
        {semContato && <CamposContato cliente={cliente} />}
        <CamposDoEndereco inicial={inicial} outros={cliente.enderecos.filter((e) => e.id !== id)} loja={props.loja} cidades={props.cidades}
          {...lugar} aoMudarLugar={(cidade, bairro) => setLugar({ cidade, bairro })} ponto={ponto} aoMarcar={setPonto} />
      </Formulario>
    </DoAlto>
  );
}

function Linha(props: { endereco: Endereco; cidade?: string; escolhido?: boolean; foraDaLoja?: boolean; aoTocar: () => void }) {
  const { endereco: e } = props;
  return (
    <li>
      <button type="button" className="linha" aria-pressed={props.escolhido} disabled={props.foraDaLoja} onClick={props.aoTocar}>
        <Icone de={e} />
        <div>
          <b>{nomeDoLugar(e)}</b>
          <span>{e.apelido ? ruaEBairro(e) : [e.complemento, e.bairro].filter(Boolean).join(", ")}{props.cidade && `, ${props.cidade}`}</span>
          {props.foraDaLoja && <small>Esta loja não entrega aqui</small>}
        </div>
        {props.escolhido === undefined ? <ChevronRight aria-hidden /> : props.escolhido && <Check aria-hidden />}
      </button>
    </li>
  );
}

const Adicionar = ({ acao }: { acao: () => void }) => (
  <button type="button" className="botao secundario" onClick={acao}><Plus /> Adicionar endereço</button>
);

/** No perfil: ver, mudar, adicionar e excluir. */
export function MeusEnderecos(props: { cidades: readonly (readonly [string, string])[]; cidade: string; naConta: boolean; aoFechar: () => void }) {
  const { cidades, aoFechar } = props;
  const [cliente, setCliente] = useState(lerCliente);
  const [tela, setTela] = useState<Endereco | "lista" | "novo" | "contato">(cliente.enderecos.length ? "lista" : "novo");
  const onde = props.naConta ? "Ficam na sua conta e já vêm preenchidos na sacola." : "Ficam só neste aparelho e já vêm preenchidos na sacola.";
  const lista = () => {
    setCliente(lerCliente());
    setTela("lista");
  };

  if (tela === "lista") {
    return (
      <Janela espacada titulo="Meus endereços" aoFechar={aoFechar}>
        <p>{onde}</p>
        {cliente.enderecos.length > 0 && (
          <ul className="linhas menu">
            {cliente.enderecos.map((e) => (
              <Linha key={e.id} endereco={e} cidade={cidades.find(([chave]) => chave === e.cidade)?.[1]} aoTocar={() => setTela(e)} />
            ))}
          </ul>
        )}
        <Adicionar acao={() => setTela("novo")} />
        {cliente.nome && cliente.telefone && (
          <div className="endereco">
            <div><b>{cliente.nome}</b><span>{formatarTelefone(cliente.telefone)}</span></div>
            <button type="button" className="botao secundario pequeno" onClick={() => setTela("contato")}>Editar</button>
          </div>
        )}
      </Janela>
    );
  }
  if (tela === "contato") {
    return (
      <Janela titulo="Quem recebe" aoFechar={aoFechar}>
        <Formulario botao="Salvar" aoVoltar={lista} aoEnviar={(form) => {
          gravarCliente({ ...lerCliente(), ...lerContato(form) });
          void guardarEntrega();
          lista();
        }}>
          <CamposContato cliente={cliente} />
        </Formulario>
      </Janela>
    );
  }
  const inicial = tela === "novo" ? undefined : tela;
  return (
    <Janela titulo={inicial ? "Editar endereço" : "Novo endereço"} aoFechar={aoFechar}>
      <FormEndereco cliente={cliente} inicial={inicial} cidade={inicial?.cidade ?? (inicial ? "" : props.cidade)} cidades={cidades}
        apoio={cliente.enderecos.length ? undefined : onde}
        aoVoltar={cliente.enderecos.length ? lista : undefined}
        aoSalvar={async (novo, contato) => {
          const { enderecos } = lerCliente();
          // Mudar um endereço não faz dele o próximo da sacola.
          if (inicial) gravarCliente({ ...contato, enderecos: enderecos.map((e) => (e.id === novo.id ? { ...novo, naConta: false } : e)) });
          else lembrarEndereco(novo, contato);
          await guardarEntrega();
          lista();
        }}
        aoExcluir={inicial && (async () => {
          const antes = lerCliente();
          gravarCliente({ ...antes, enderecos: antes.enderecos.filter((e) => e.id !== inicial.id) });
          if (await guardarEntrega(inicial.id)) {
            lista();
            return "";
          }
          gravarCliente(antes); // senão ele voltaria da conta depois
          return "Sem internet para excluir da sua conta. Tente de novo.";
        })} />
    </Janela>
  );
}

/** Na sacola: escolher outro ou adicionar. */
export function TrocarEndereco(props: {
  loja: { nome: string; locais: LocalDeEntrega[] };
  atual?: string;
  aoEscolher: (endereco: Endereco) => void;
  aoFechar: () => void;
}) {
  const { locais } = props.loja;
  const [cliente] = useState(lerCliente);
  const [novo, setNovo] = useState(false);
  if (novo) {
    return (
      <Janela titulo="Novo endereço" aoFechar={props.aoFechar}>
        <FormEndereco cliente={cliente} cidade={locais.length === 1 ? locais[0]!.chave : ""} loja={props.loja} aoVoltar={() => setNovo(false)}
          aoSalvar={(endereco, contato) => {
            lembrarEndereco(endereco, contato);
            void guardarEntrega();
            props.aoEscolher(endereco);
          }} />
      </Janela>
    );
  }
  return (
    <Janela espacada titulo="Onde entregar?" aoFechar={props.aoFechar}>
      <ul className="linhas menu">
        {cliente.enderecos.map((e) => {
          const local = localDoEndereco(e, locais);
          return (
            <Linha key={e.id} endereco={e} cidade={local?.cidade} foraDaLoja={!local} escolhido={e.id === props.atual}
              aoTocar={() => props.aoEscolher(e)} />
          );
        })}
      </ul>
      <Adicionar acao={() => setNovo(true)} />
    </Janela>
  );
}
