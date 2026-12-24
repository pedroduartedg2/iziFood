import { Star } from "lucide-react";

export const Estrelas = ({ nota }: { nota: number }) => (
  <span className="estrelas" role="img" aria-label={nota === 1 ? "1 estrela" : `${nota} estrelas`}>
    {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={n <= nota ? "cheia" : ""} aria-hidden />)}
  </span>
);

export const media = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1 });

/** "★ 4,6 (12)" */
export const Media = ({ nota, total }: { nota: number; total?: number }) => (
  <span className="nota">
    <Star aria-hidden /> {media(nota)}<span className="so-leitor"> de 5</span>
    {total !== undefined && <> ({total}<span className="so-leitor"> avaliações</span>)</>}
  </span>
);
