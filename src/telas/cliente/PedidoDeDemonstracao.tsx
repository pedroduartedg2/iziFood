import { Bike, Check, CookingPot, House, ReceiptText, Utensils } from "lucide-react";
import { useEffect, useState } from "react";
import { Janela } from "../../componentes/Base";
import { enderecoDo } from "../../lib/apps";
import { comCodigo } from "../../lib/indicacao";
import { cidadeDaDemo } from "../../lib/cidadeDemo";
import { linkDaDemo, type TipoDemo } from "../../lib/demonstracao";

const PASSOS = [
  { Icone: ReceiptText, titulo: "Pedido enviado", texto: "Toca na hora no celular da loja, com os itens, o endereço e o pagamento." },
  { Icone: CookingPot, titulo: "A loja aceitou", texto: "O cliente é avisado e a cozinha recebe a comanda." },
  { Icone: Bike, titulo: "Saiu para entrega", texto: "O entregador vê o caminho e o cliente acompanha quem está levando." },
  { Icone: House, titulo: "Entregue", texto: "O cliente diz um código de 4 números, dá a nota, e o pedido entra nas vendas da loja." },
];

const NO_LOCAL = [
  { ...PASSOS[0]!, texto: "Toca na hora no celular da loja, com os itens, a mesa e o pagamento." },
  PASSOS[1]!,
  { Icone: Utensils, titulo: "Pronto", texto: "O cliente é avisado, e a loja leva até a mesa." },
  { Icone: Check, titulo: "Entregue na mesa", texto: "O cliente dá a nota, e o pedido entra nas vendas da loja." },
];

/** Na loja de exemplo nada é enviado: mostra o que aconteceria em uma de verdade. */
export function PedidoDeDemonstracao({ tipo, local, aoFechar }: { tipo: string; local: boolean; aoFechar: () => void }) {
  const [feitos, setFeitos] = useState(1);
  useEffect(() => {
    if (feitos >= PASSOS.length) return;
    const t = setTimeout(() => setFeitos(feitos + 1), 1800);
    return () => clearTimeout(t);
  }, [feitos]);
  return (
    <Janela espacada titulo="Como seria o seu pedido" aoFechar={aoFechar}>
      <ol className="demo-passos">
        {(local ? NO_LOCAL : PASSOS).map(({ Icone, titulo, texto }, i) => (
          <li key={titulo} className={i < feitos ? "feito" : ""}>
            <span>{i < feitos - 1 ? <Check aria-hidden /> : <Icone aria-hidden />}</span>
            <div><b>{titulo}</b><p>{texto}</p></div>
          </li>
        ))}
      </ol>
      <p className="faixa">Esta é uma loja de demonstração. O pedido só aparece no painel de exemplo, neste aparelho.</p>
      <div className="acoes">
        <a className="botao principal" href={linkDaDemo(`/${tipo as TipoDemo}/painel`, [cidadeDaDemo()])}>Ver chegar no painel da loja</a>
        <a className="botao secundario" href={comCodigo(`${enderecoDo("loja")}/?criar=loja`)}>Quero uma loja assim</a>
        <button className="botao texto" onClick={aoFechar}>Voltar para o cardápio</button>
      </div>
    </Janela>
  );
}
