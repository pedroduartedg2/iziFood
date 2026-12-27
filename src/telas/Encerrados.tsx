import { Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { LinhaHistorico } from "../componentes/CartaoPedido";
import { PAINEL_DEMO } from "../lib/apps";
import { supabase } from "../lib/supabase";
import { combina } from "../lib/texto";
import { finalizado, type Pedido } from "../lib/tipos";

export const CampoDeBusca = ({ valor, mudar }: { valor: string; mudar: (texto: string) => void }) => (
  <label className="procurar">
    <Search aria-hidden />
    <input type="search" enterKeyHint="search" autoComplete="off" aria-label="Buscar pedido" placeholder="Nome, número ou celular" value={valor}
      onChange={(e) => mudar(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    {valor && <button type="button" className="icone" aria-label="Limpar a busca" onClick={() => mudar("")}><X aria-hidden /></button>}
  </label>
);

/** O painel guarda só os últimos pedidos. A busca vai atrás também dos mais antigos. */
export function Encerrados({ pedidos, empresa, aoAbrir, procurado }: {
  pedidos: Pedido[];
  empresa: string;
  aoAbrir: (pedido: Pedido) => void;
  /** Quem usa já tem o campo de busca. */
  procurado?: string;
}) {
  const [digitado, setBusca] = useState("");
  const busca = procurado ?? digitado;
  const [antigos, setAntigos] = useState<{ de: string; pedidos: Pedido[] }>({ de: "", pedidos: [] });
  const [falhou, setFalhou] = useState(false);
  const texto = busca.trim();
  const digitos = texto.replace(/\D/g, "");
  const soNumeros = /^[\d\s()+-]+$/.test(texto);
  const celular = soNumeros && digitos.length > 7 ? digitos : null;
  const numero = soNumeros && digitos && !celular ? Number(digitos) : null;
  const procura = numero !== null || texto.length > 2;

  useEffect(() => {
    if (!procura || PAINEL_DEMO) return;
    let vale = true;
    const espera = setTimeout(async () => {
      const consulta = supabase.from("pedidos").select("*, cliente:pedidos_cliente!inner(*)").eq("empresa_id", empresa);
      // % e _ são coringas na busca do banco.
      const { data, error } = await (numero !== null ? consulta.eq("numero", numero) : celular ? consulta.ilike("cliente.telefone", `%${celular}%`) : consulta.ilike("cliente.nome", `%${texto.replace(/[\\%_]/g, "\\$&")}%`))
        .order("criado_em", { ascending: false }).limit(50);
      if (!vale) return;
      setFalhou(Boolean(error));
      if (!error) setAntigos({ de: texto, pedidos: (data as Pedido[]).filter((p) => finalizado(p.status)) });
    }, 300);
    return () => {
      vale = false;
      clearTimeout(espera);
    };
  }, [texto, empresa]);

  const daqui = pedidos.filter((p) => combina(texto, p));
  const achados = antigos.de === texto ? [...daqui, ...antigos.pedidos.filter((a) => !daqui.some((p) => p.id === a.id))] : daqui;
  const buscando = procura && !PAINEL_DEMO && antigos.de !== texto && !falhou;
  return (
    <>
      {procurado === undefined && <CampoDeBusca valor={busca} mudar={setBusca} />}
      {achados.length > 0
        ? <ul className="linhas">{achados.map((p) => <LinhaHistorico key={p.id} pedido={p} papel="empresa" aoAbrir={() => aoAbrir(p)} />)}</ul>
        : <p role="status">{buscando ? "Procurando..." : falhou ? "Sem conexão para procurar os pedidos antigos." : "Nenhum pedido encerrado com essa busca."}</p>}
    </>
  );
}
