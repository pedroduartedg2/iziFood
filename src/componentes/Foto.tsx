import { Utensils } from "lucide-react";
import { urlDaFoto } from "../lib/supabase";

export const Foto = ({ caminho }: { caminho: string | null }) => (
  <span className="foto">
    {caminho ? <img src={urlDaFoto(caminho)} alt="" loading="lazy" /> : <Utensils aria-hidden />}
  </span>
);
