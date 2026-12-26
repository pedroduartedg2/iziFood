import { Utensils } from "lucide-react";
import { useEffect, useState } from "react";
import { urlDaFoto } from "../lib/supabase";

export const Foto = ({ caminho }: { caminho: string | null }) => (
  <span className="foto">
    {caminho ? <img src={urlDaFoto(caminho)} alt="" loading="lazy" /> : <Utensils aria-hidden />}
  </span>
);

export function EscolherFoto(props: { atual: string | null; arquivo: File | null; aoEscolher: (f: File | null) => void; nome: string }) {
  const { arquivo } = props;
  const [previa, setPrevia] = useState("");
  useEffect(() => {
    if (!arquivo) return setPrevia("");
    const url = URL.createObjectURL(arquivo);
    setPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [arquivo]);
  return (
    <label className="escolher-foto">
      {previa ? <span className="foto"><img src={previa} alt="" /></span> : <Foto caminho={props.atual} />}
      <span>{previa || props.atual ? "Trocar" : "Adicionar"} {props.nome}</span>
      <input type="file" accept="image/*" onChange={(e) => props.aoEscolher(e.target.files?.[0] ?? null)} />
    </label>
  );
}
