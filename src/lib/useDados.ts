import { useCallback, useEffect, useRef, useState } from "react";
import { PAINEL_DEMO } from "./apps";
import { alertar } from "./notificacoes";
import { supabase } from "./supabase";
import type { Aviso, Pedido, Perfil } from "./tipos";

// O realtime avisa na hora. A consulta periódica cobre queda de conexão e pedidos
// que somem da lista porque outro entregador aceitou (isso não gera aviso). Ela pergunta só se algo mudou:
// baixar tudo de novo a cada volta gastaria internet da pessoa e do servidor à toa.
const INTERVALO = 15_000;

export function useDados(usuario: string, perfil: Perfil, aoChegarAviso: (aviso: Aviso) => void) {
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  /** Entregas em dinheiro que a loja ainda não confirmou, mesmo as antigas que saíram da lista. */
  const [acertos, setAcertos] = useState<Pedido[]>([]);
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  /** Pedidos esperando resposta em cada unidade da pessoa, para nenhum ficar esquecido na outra. */
  const [novos, setNovos] = useState<Record<string, number>>({});
  const [semConexao, setSemConexao] = useState(false);
  const conhecidos = useRef<Set<number> | null>(null);
  const vez = useRef(0);
  const ultima = useRef<Promise<void>>(undefined);
  const falhou = useRef(false);
  const avisar = useRef(aoChegarAviso);
  avisar.current = aoChegarAviso;

  const { id, tipo, cidade, uf } = perfil;
  /** Quem tem loja e também entrega vê em cada app só os avisos dele. */
  const app = tipo === "empresa" ? "loja" : "entregador";

  const buscar = useCallback(async (segurar?: unknown): Promise<void> => {
    const minha = ++vez.current;
    const consulta = supabase
      .from("pedidos")
      .select("*, cliente:pedidos_cliente(*)")
      .order("criado_em", { ascending: false })
      .limit(100);
    const semAcerto = supabase.from("pedidos").select("*").eq(tipo === "empresa" ? "empresa_id" : "entregador_id", id)
      .not("devolver_centavos", "is", null).is("acertado_em", null).order("criado_em");
    const [p, a, n, d] = await Promise.all([
      tipo === "empresa" ? consulta.eq("empresa_id", id) : consulta.or(`entregador_id.eq.${id},status.eq.buscando`),
      supabase.from("avisos").select("*").eq("app", app).order("id", { ascending: false }).limit(50),
      tipo === "empresa"
        ? supabase.from("pedidos").select("empresa_id").eq("status", "recebido").is("confirmado_em", null)
        : null,
      semAcerto,
      segurar,
    ]);
    if (minha !== vez.current) return ultima.current; // uma consulta mais nova já saiu, e é ela que vale
    falhou.current = Boolean(p.error || a.error || d.error);
    setSemConexao(falhou.current);
    if (p.error || a.error || d.error) return;

    setPedidos(p.data as Pedido[]);
    setAcertos(d.data as Pedido[]);
    const contagem: Record<string, number> = {};
    for (const { empresa_id } of n?.data ?? []) contagem[empresa_id] = (contagem[empresa_id] ?? 0) + 1;
    setNovos(contagem);
    const lista = a.data as Aviso[];
    setAvisos(lista);

    // Compara por conjunto, e não pelo maior id: dois avisos simultâneos podem chegar fora de ordem.
    const antes = conhecidos.current;
    conhecidos.current = new Set([...(antes ?? []), ...lista.map((x) => x.id)]);
    if (!antes) return; // primeira carga não toca nada
    for (const aviso of lista.filter((x) => !antes.has(x.id)).reverse()) {
      avisar.current(aviso);
      void alertar(aviso);
    }
    // cidade e uf mudam quais pedidos o entregador enxerga
  }, [id, tipo, app, cidade, uf]);
  /** Com `segurar`, busca já, mas só muda a tela quando a promessa terminar. */
  const atualizar = useCallback((segurar?: unknown) => (ultima.current = buscar(segurar)), [buscar]);

  useEffect(() => {
    void atualizar();
    if (PAINEL_DEMO) {
      window.addEventListener("demonstracao", atualizar);
      return () => window.removeEventListener("demonstracao", atualizar);
    }
    const canal = supabase
      .channel(`avisos-${usuario}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "avisos", filter: `usuario_id=eq.${usuario}` },
        () => void atualizar(),
      )
      .subscribe((estado) => estado === "SUBSCRIBED" && void atualizar());
    let marca: string | null = null;
    const conferir = async () => {
      const { data, error } = await supabase.rpc("marca_do_painel", { p_id: id });
      if (!error && data === marca) return setSemConexao(false);
      await atualizar();
      marca = error || falhou.current ? null : data;
    };
    const relogio = setInterval(conferir, INTERVALO);
    const aoVoltar = () => document.visibilityState === "visible" && void atualizar();
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("online", aoVoltar);
    return () => {
      void supabase.removeChannel(canal);
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("online", aoVoltar);
    };
  }, [atualizar, usuario, id]);

  /** Um aviso só, quando a pessoa toca nele, ou todos. */
  const marcarLidos = useCallback(async (um?: number) => {
    const agora = new Date().toISOString();
    setAvisos((lista) => lista.map((a) => (um && a.id !== um ? a : { ...a, lido_em: a.lido_em ?? agora })));
    const todos = supabase.from("avisos").update({ lido_em: agora }).is("lido_em", null).eq("usuario_id", usuario).eq("app", app);
    await (um ? todos.eq("id", um) : todos);
  }, [usuario, app]);

  return { pedidos, acertos, avisos, novos, semConexao, atualizar, marcarLidos };
}
