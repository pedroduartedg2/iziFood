import { LocateFixed, MapPin } from "lucide-react";
import type { StyleSpecification } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { distancia, permissaoDeLocalizacao, type Ponto, posicaoDoAparelho, temLocalizacao } from "../lib/cidades";
import { temPrecisao } from "../lib/longe";
import type { Mapa } from "../lib/motorDoMapa";
import type { RuaAchada } from "../lib/ruas";
import { BotaoAcao, Janela } from "./Base";

/** Baixa o mapa antes, para ele já abrir pronto. */
export const adiantarMapa = () => void Promise.all([import("../lib/motorDoMapa"), import("../lib/ruas")]).catch(() => {});

/** Só vale confirmar de perto: de longe, o pino cobre a rua inteira. */
const PERTO = 16;

/** O pino fica parado no meio e a pessoa arrasta o mapa até a casa. */
export function MapaDoPino(props: {
  titulo: string;
  explica: string;
  /** Para abrir já na rua. cidade: a chave dela. */
  lugar: { rua: string; numero?: string; bairro: string; cidade: string };
  /** Onde já estava marcado. */
  ponto?: Ponto;
  confirmar?: string;
  /** Texto do botão de seguir sem marcar. */
  semMarcar?: string;
  aoMarcar: (ponto: Ponto) => void | Promise<void>;
  aoPular?: () => void;
  aoFechar: () => void;
}) {
  const { lugar, ponto } = props;
  const quadro = useRef<HTMLDivElement>(null);
  const mapa = useRef<Mapa>(null);
  const rua = useRef<RuaAchada | null>(null);
  const inicio = useRef<Ponto>(null);
  const [estado, setEstado] = useState<"abrindo" | "pronto" | "falhou">("abrindo");
  const [achou, setAchou] = useState(true);
  /** Quem só toca em confirmar, sem mexer, marcaria o meio da rua. */
  const [mexeu, setMexeu] = useState(false);
  const [perto, setPerto] = useState(true);
  const [longeDaRua, setLongeDaRua] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    const desistir = setTimeout(() => vivo && setEstado((e) => (e === "abrindo" ? "falhou" : e)), 20_000);
    void (async () => {
      const [motor, { acharRua, ateARua, MAPA }, { COORDENADAS }] = await Promise.all([
        import("../lib/motorDoMapa"), import("../lib/ruas"), import("../lib/coordenadas"),
      ]);
      const centro = COORDENADAS[lugar.cidade];
      const [estilo, achada, daqui] = await Promise.all([
        // Sem isto não há mapa: falha logo, em vez de deixar a pessoa esperando.
        fetch(`${MAPA}/styles/bright`, { signal: AbortSignal.timeout(12_000) }).then((r) => r.json() as Promise<StyleSpecification>),
        centro ? Promise.race([acharRua(centro, lugar.rua, lugar.bairro).catch(() => null), new Promise<null>((r) => setTimeout(r, 8000, null))]) : null,
        // Só com a localização já permitida: a pergunta do navegador fica para o botão.
        ponto ? null : permissaoDeLocalizacao().then((p) => (p === "granted" ? posicaoDoAparelho(true) : null)).catch(() => null),
      ]);
      if (!vivo || !quadro.current) return;
      rua.current = achada;
      // A pessoa está na rua que escreveu: o ponto dela é melhor que o meio da rua.
      const naRua = daqui && temPrecisao(daqui) && achada?.nomes.length && ateARua(daqui.ponto, achada.linhas) < 0.2 ? daqui.ponto : null;
      const comeco = ponto ?? naRua ?? achada?.ponto ?? daqui?.ponto ?? centro;
      if (!comeco) throw new Error("sem lugar para abrir");
      inicio.current = comeco;
      setMexeu(Boolean(ponto ?? naRua));
      setAchou(Boolean(ponto ?? achada?.nomes.length));
      const m = new motor.Mapa({
        container: quadro.current, style: estilo, center: [comeco[1], comeco[0]],
        zoom: ponto || naRua ? 17.5 : achada?.nomes.length ? 16.5 : achada || daqui ? 15.5 : 13.5, minZoom: 10, maxZoom: 19.5,
        dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false,
        locale: { "NavigationControl.ZoomIn": "Aproximar", "NavigationControl.ZoomOut": "Afastar", "AttributionControl.ToggleAttribution": "Quem fez o mapa", "Map.Title": "Mapa" },
      });
      mapa.current = m;
      m.touchZoomRotate.disableRotation();
      m.addControl(new motor.NavigationControl({ showCompass: false }), "top-right");
      m.addControl(new motor.AttributionControl({ compact: true }), "top-left");
      const conferir = () => {
        const { lat, lng } = m.getCenter();
        const aqui: Ponto = [lat, lng];
        setPerto(m.getZoom() >= PERTO - 0.05);
        if (distancia(aqui, inicio.current!) > 0.003) setMexeu(true);
        setLongeDaRua(Boolean(rua.current?.nomes.length) && ateARua(aqui, rua.current!.linhas) > 0.25);
      };
      m.on("moveend", conferir);
      m.on("click", (e) => m.easeTo({ center: e.lngLat, zoom: Math.max(m.getZoom(), 17) }));
      m.on("load", () => {
        if (!vivo) return;
        if (achada?.nomes.length) {
          m.addLayer({
            id: "a-rua", type: "line", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 13,
            filter: ["in", ["get", "name"], ["literal", achada.nomes]], layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": getComputedStyle(quadro.current!).getPropertyValue("--marca").trim() || "#7700b3", "line-opacity": 0.28, "line-width": ["interpolate", ["linear"], ["zoom"], 14, 6, 18, 26] },
          }, m.getStyle().layers.find((l) => l.type === "symbol")?.id);
        }
        conferir();
        setEstado("pronto");
        // O crédito aparece aberto e depois se recolhe no botão, para não tampar o pino.
        setTimeout(() => quadro.current?.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show"), 3500);
      });
    })().catch(() => vivo && setEstado("falhou"));
    return () => {
      vivo = false;
      clearTimeout(desistir);
      const aberto = mapa.current;
      mapa.current = null;
      // Só depois de a janela terminar de fechar, para o mapa não apagar no meio.
      setTimeout(() => aberto?.remove(), 500);
    };
    // Abre uma vez. Mudar o endereço fecha esta janela.
  }, []);

  async function irAteMim() {
    setErro("");
    try {
      const aqui = await posicaoDoAparelho(true);
      // Aproximado, ele só leva até perto: ainda falta arrastar.
      setMexeu(temPrecisao(aqui));
      if (!temPrecisao(aqui)) inicio.current = aqui.ponto;
      mapa.current?.easeTo({ center: [aqui.ponto[1], aqui.ponto[0]], zoom: temPrecisao(aqui) ? 18 : PERTO });
      if (!temPrecisao(aqui)) setErro("O celular só deu um local aproximado. Arraste o mapa até a porta.");
    } catch {
      setErro((await permissaoDeLocalizacao()) === "denied"
        ? "A localização está bloqueada para este site. Arraste o mapa até o lugar."
        : "Não conseguimos achar sua localização. Arraste o mapa até o lugar.");
    }
  }

  const falta = !perto ? "Aproxime mais o mapa" : !mexeu ? "Arraste até a porta" : "";
  return (
    <Janela espacada titulo={props.titulo} aoFechar={props.aoFechar}>
      <p className="mapa-endereco"><b>{[lugar.rua, lugar.numero].filter(Boolean).join(", ")}</b><span>{props.explica}</span></p>
      {estado === "falhou" ? (
        <p className="faixa" role="alert">O mapa não abriu. {props.aoPular ? "Dá para seguir sem marcar." : "Confira a internet e tente de novo."}</p>
      ) : (
        <div className={`mapa ${estado}`} data-gesto="">
          <div ref={quadro} className="mapa-quadro" role="region" aria-label="Mapa. Use as setas para mover e mais ou menos para aproximar." />
          {estado === "pronto" ? <MapPin className="pino" aria-hidden /> : <p role="status">Abrindo o mapa...</p>}
          {estado === "pronto" && temLocalizacao() && <BotaoAcao classe="secundario" acao={irAteMim}><LocateFixed aria-hidden /> Estou aqui agora</BotaoAcao>}
        </div>
      )}
      {estado === "pronto" && (
        <small role="status" className={erro ? "erro" : undefined}>
          {erro || (longeDaRua ? `O pino está longe da ${rua.current!.nomes[0]}. Confira antes de confirmar.`
            : !achou ? "Não achamos essa rua no mapa. Arraste até a porta ou toque nela."
              : "Arraste o mapa até o pino ficar em cima da casa.")}
        </small>
      )}
      <div className="acoes">
        {estado !== "falhou" && (
          <BotaoAcao classe="principal" desligado={estado !== "pronto" || Boolean(falta)} acao={async () => {
            const { lat, lng } = mapa.current!.getCenter();
            await props.aoMarcar([Number(lat.toFixed(5)), Number(lng.toFixed(5))]);
          }}>{estado === "pronto" && falta ? falta : props.confirmar ?? "Confirmar local"}</BotaoAcao>
        )}
        {props.aoPular && <button type="button" className={`botao ${estado === "falhou" ? "principal" : "texto"}`} onClick={props.aoPular}>{props.semMarcar ?? "Seguir sem marcar"}</button>}
      </div>
    </Janela>
  );
}
