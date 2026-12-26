import { Maximize2, X } from "lucide-react";
import { type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { travarFundo } from "../lib/gestosDaJanela";
import { urlDaFoto } from "../lib/supabase";
import { despedir } from "./Base";
import { Foto } from "./Foto";

/** A foto do item: um toque abre em tela cheia. */
export function FotoQueAbre({ caminho, nome }: { caminho: string; nome: string }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <button type="button" className="abre-foto" aria-label={`Ver a foto de ${nome} em tela cheia`} onClick={() => setAberta(true)}>
        <Foto caminho={caminho} />
        <Maximize2 aria-hidden />
      </button>
      {aberta && <FotoInteira caminho={caminho} nome={nome} aoFechar={() => setAberta(false)} />}
    </>
  );
}

const MAIS = 4;
interface Ponto { x: number; y: number }

/** Um toque ou puxar para baixo fecha, dois toques aproximam, e dois dedos dão zoom. O zoom é daqui porque o da página fica desligado. */
function FotoInteira({ caminho, nome, aoFechar }: { caminho: string; nome: string; aoFechar: () => void }) {
  const janela = useRef<HTMLDialogElement>(null);
  const foto = useRef<HTMLImageElement>(null);
  const vista = useRef({ zoom: 1, x: 0, y: 0 });
  const dedos = useRef(new Map<number, Ponto>());
  const gesto = useRef({ andou: false, ultimo: 0, espera: 0, puxada: 0 });

  useLayoutEffect(() => {
    const d = janela.current!;
    const g = gesto.current;
    d.showModal();
    const destravar = travarFundo();
    return () => {
      destravar();
      clearTimeout(g.espera);
      const lugar = d.parentNode;
      d.close();
      queueMicrotask(() => despedir(d, lugar, 0));
    };
  }, []);

  /** Aproxima mantendo parado o ponto que está sob o dedo, sem deixar a foto fugir da tela. */
  function mostrar(zoom: number, em: Ponto, anda: Ponto = { x: 0, y: 0 }, suave = false) {
    const antes = vista.current;
    const novo = Math.min(MAIS, Math.max(1, zoom));
    const [cx, cy] = [em.x - innerWidth / 2, em.y - innerHeight / 2];
    const lado = Math.min(innerWidth, innerHeight);
    const prende = (v: number, tela: number) => {
      const folga = Math.max(0, (lado * novo - tela) / 2);
      return Math.min(folga, Math.max(-folga, v));
    };
    vista.current = {
      zoom: novo,
      x: prende(cx - ((cx - antes.x) * novo) / antes.zoom + anda.x, innerWidth),
      y: prende(cy - ((cy - antes.y) * novo) / antes.zoom + anda.y, innerHeight),
    };
    const { x, y } = vista.current;
    foto.current!.style.transition = suave ? "transform .2s" : "none";
    foto.current!.style.transform = `translate(${x}px, ${y}px) scale(${novo})`;
  }

  /** Sem zoom, a foto acompanha o dedo para baixo e o fundo clareia. */
  function puxar(y: number, suave = false) {
    const d = janela.current!;
    gesto.current.puxada = y;
    d.style.transition = suave ? "translate .2s, opacity .2s" : "none";
    d.style.translate = y ? `0 ${y}px` : "";
    d.style.opacity = y ? String(1 - Math.min(.6, y / innerHeight)) : "";
  }

  const medir = () => {
    const [a, b = a] = [...dedos.current.values()] as [Ponto, Ponto?];
    return { meio: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, longe: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  function tocar(e: PointerEvent) {
    // Dois dedos nunca contam como toque.
    gesto.current.andou = dedos.current.size > 0;
    if (gesto.current.puxada) puxar(0);
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    foto.current!.setPointerCapture(e.pointerId);
  }

  function mexer(e: PointerEvent) {
    const antes = dedos.current.get(e.pointerId);
    if (!antes) return;
    if (!gesto.current.andou && Math.hypot(e.clientX - antes.x, e.clientY - antes.y) < 8) return;
    gesto.current.andou = true;
    if (dedos.current.size === 1 && vista.current.zoom === 1) {
      dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return puxar(Math.max(0, gesto.current.puxada + e.clientY - antes.y));
    }
    const de = medir();
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const para = medir();
    mostrar(vista.current.zoom * (de.longe && para.longe ? para.longe / de.longe : 1), de.meio, { x: para.meio.x - de.meio.x, y: para.meio.y - de.meio.y });
  }

  function soltar(e: PointerEvent) {
    const largou = dedos.current.delete(e.pointerId);
    if (largou && gesto.current.puxada) return gesto.current.puxada > 110 && e.type !== "pointercancel" ? aoFechar() : puxar(0, true);
    if (!largou || dedos.current.size || gesto.current.andou || e.type === "pointercancel") return;
    const g = gesto.current;
    clearTimeout(g.espera);
    if (e.timeStamp - g.ultimo < 280) {
      g.ultimo = 0;
      return mostrar(vista.current.zoom > 1 ? 1 : 2.5, { x: e.clientX, y: e.clientY }, undefined, true);
    }
    g.ultimo = e.timeStamp;
    // Espera para saber se vem o segundo toque. Aproximada, um toque só não fecha.
    if (vista.current.zoom === 1) g.espera = window.setTimeout(aoFechar, 290);
  }

  return (
    <dialog ref={janela} className="foto-inteira" aria-label={`Foto de ${nome}`} onCancel={(e) => { e.preventDefault(); aoFechar(); }}>
      <button type="button" className="icone" aria-label="Fechar foto" onClick={aoFechar}><X /></button>
      <img ref={foto} src={urlDaFoto(caminho)} alt={nome} draggable={false} onPointerDown={tocar} onPointerMove={mexer} onPointerUp={soltar} onPointerCancel={soltar} />
    </dialog>
  );
}
