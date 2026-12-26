import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { LinhaHistorico } from "../componentes/CartaoPedido";
import { PAINEL_DEMO } from "../lib/apps";
import { supabase } from "../lib/supabase";
import { simples } from "../lib/texto";
import { finalizado, type Pedido } from "../lib/tipos";

/** O painel guarda só os últimos pedidos. A busca vai atrás também dos mais antigos. */
export function Encerrados({ pedidos, empresa, aoAbrir }: { pedidos: Pedido[]; empresa: string; aoAbrir: (pedido: Pedido) => void }) {
  const [busca, setBusca] = useState("");
  const [antigos, setAntigos] = useState<{ de: string; pedidos: Pedido[] }>({ de: "", pedidos: [] });
  const [falhou, setFalhou] = useState(false);
  const texto = busca.trim();
  const numero = /^\d+$/.test(texto) ? Number(texto) : null;
  const procura = numero !== null || texto.length > 2;

  useEffect(() => {
    if (!procura || PAINEL_DEMO) return;
    let vale = true;
    const espera = setTimeout(async () => {
      const consulta = supabase.from("pedidos").select("*, cliente:pedidos_cliente!inner(*)").eq("empresa_id", empresa);
      // % e _ são coringas na busca do banco.
      const { data, error } = await (numero !== null ? consulta.eq("numero", numero) : consulta.ilike("cliente.nome", `%${texto.replace(/[\\%_]/g, "\\$&")}%`))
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

  const daqui = !texto ? pedidos : pedidos.filter((p) => (numero !== null && String(p.numero) === texto) || simples(p.cliente?.nome ?? "").includes(simples(texto)));
  const achados = antigos.de === texto ? [...daqui, ...antigos.pedidos.filter((a) => !daqui.some((p) => p.id === a.id))] : daqui;
  const buscando = procura && !PAINEL_DEMO && antigos.de !== texto && !falhou;
  return (
    <>
      <label className="procurar">
        <Search aria-hidden />
        <input type="search" enterKeyHint="search" autoComplete="off" aria-label="Buscar pedido" placeholder="Nome do cliente ou número" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </label>
      {achados.length > 0
        ? <ul className="linhas">{achados.map((p) => <LinhaHistorico key={p.id} pedido={p} papel="empresa" aoAbrir={() => aoAbrir(p)} />)}</ul>
        : <p role="status">{buscando ? "Procurando..." : falhou ? "Sem conexão para procurar os pedidos antigos." : "Nenhum pedido encerrado com esse nome ou número."}</p>}
    </>
  );
}
