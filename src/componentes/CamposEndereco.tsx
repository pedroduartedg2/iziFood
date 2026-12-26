import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { buscarCep, type EnderecoDoCep, mascararCep, separarEndereco } from "../lib/cep";
import { soDigitos } from "../lib/formato";
import { Campo } from "./Base";

/**
 * CEP, rua e número. O CEP é opcional e preenche o resto. Sai no formulário como "endereco": "Rua Um, 10".
 * children fica entre o CEP e a rua, onde vai a cidade.
 */
export function CamposEndereco(props: {
  inicial?: string | null;
  dica?: string;
  /** Pede o bairro aqui e põe no fim: "Rua Um, 10, Centro". */
  comBairro?: boolean;
  /** Endereço de outra pessoa: o navegador não sugere o de quem digita. */
  deOutro?: boolean;
  /** O CEP só aparece no toque. Em cidade de CEP único ele não ajuda, e é um campo a mais. */
  cepDepois?: boolean;
  /** Quando devolve um texto, o endereço não serve e a rua não é preenchida. */
  aoAchar?: (achado: EnderecoDoCep) => string | undefined;
  children?: ReactNode;
}) {
  const { comBairro, deOutro } = props;
  const [inicio] = useState(() => separarEndereco(props.inicial ?? ""));
  const [cep, setCep] = useState("");
  const [comCep, setComCep] = useState(!props.cepDepois);
  const campoCep = useRef<HTMLInputElement>(null);
  const [rua, setRua] = useState(inicio.rua);
  const [numero, setNumero] = useState([inicio.numero, !comBairro && inicio.resto].filter(Boolean).join(", "));
  const [bairro, setBairro] = useState(comBairro ? inicio.resto : "");
  const [recado, setRecado] = useState<{ texto: string; erro?: boolean } | null>(null);
  const campoRua = useRef<HTMLInputElement>(null);
  const campoNumero = useRef<HTMLInputElement>(null);
  const buscando = useRef("");

  async function mudarCep(texto: string, campo: HTMLInputElement) {
    const novo = mascararCep(texto);
    setCep(novo);
    const digitos = soDigitos(novo);
    if (digitos === buscando.current) return;
    buscando.current = digitos;
    if (digitos.length < 8) return setRecado(null);
    setRecado({ texto: "Buscando o endereço..." });
    const achado = await buscarCep(digitos);
    if (buscando.current !== digitos) return; // já digitou outro
    if (achado === "falhou") return setRecado({ texto: "A busca não respondeu. Escreva o endereço abaixo." });
    if (!achado) return setRecado({ texto: "Não achamos esse CEP. Confira os números ou escreva o endereço abaixo.", erro: true });
    const naoServe = props.aoAchar?.(achado);
    if (naoServe) return setRecado({ texto: naoServe, erro: true });
    if (achado.rua) {
      if (achado.rua !== rua) setNumero("");
      setRua(achado.rua);
    }
    if (achado.bairro) setBairro(achado.bairro);
    setRecado({
      texto: achado.rua ? `Achamos em ${achado.cidade} - ${achado.uf}. Falta o número.` : `Esse CEP vale para ${achado.cidade} inteira. Escreva a rua e o número.`,
    });
    // Quem já foi para outro campo não perde o lugar.
    if (document.activeElement !== campo) return;
    const proximo = (achado.rua ? campoNumero : campoRua).current;
    proximo?.focus({ preventScroll: true });
    proximo?.scrollIntoView({ block: "center", behavior: "smooth" }); // os botões fixos cobririam o campo
  }

  return (
    <>
      {!comCep ? (
        <button type="button" className="ligacao" onClick={() => {
          flushSync(() => setComCep(true));
          campoCep.current?.focus();
        }}>Preencher pelo CEP</button>
      ) : <Campo rotulo="CEP (opcional)">
        {(id) => (
          <>
            <input ref={campoCep} id={id} inputMode="numeric" autoComplete={deOutro ? "off" : "postal-code"} placeholder="Preenche o endereço para você"
              value={cep} aria-describedby={`${id}-recado`} onChange={(e) => void mudarCep(e.target.value, e.target)} />
            <small id={`${id}-recado`} className={recado?.erro ? "erro" : undefined} role="status" hidden={!recado}>{recado?.texto}</small>
          </>
        )}
      </Campo>}
      {props.children}
      <div className="lado-a-lado rua">
        <Campo rotulo="Rua" dica={props.dica}>
          {(id) => (
            <input ref={campoRua} id={id} autoComplete={deOutro ? "off" : "address-line1"} value={rua} minLength={3} maxLength={100} required
              onChange={(e) => setRua(e.target.value)}
              onBlur={() => {
                // O navegador, ou o costume, põe o número junto.
                const partes = separarEndereco(rua);
                if (numero || !partes.numero) return;
                setRua(partes.rua);
                setNumero([partes.numero, !comBairro && partes.resto].filter(Boolean).join(", "));
                if (comBairro && !bairro) setBairro(partes.resto);
              }} />
          )}
        </Campo>
        <Campo rotulo="Número">
          {(id) => (
            <input ref={campoNumero} id={id} autoComplete="off" value={numero} placeholder="ou s/n" maxLength={20} required
              onChange={(e) => setNumero(e.target.value)} />
          )}
        </Campo>
      </div>
      {comBairro && (
        <Campo rotulo="Bairro">
          {(id) => <input id={id} autoComplete="off" value={bairro} minLength={2} maxLength={60} required onChange={(e) => setBairro(e.target.value)} />}
        </Campo>
      )}
      <input type="hidden" name="endereco" value={[rua, numero, comBairro && bairro].filter(Boolean).map((p) => String(p).trim()).join(", ")} />
    </>
  );
}
