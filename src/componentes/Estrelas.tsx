import { Star } from "lucide-react";

export const Estrelas = ({ nota }: { nota: number }) => (
  <span className="estrelas" role="img" aria-label={nota === 1 ? "1 estrela" : `${nota} estrelas`}>
    {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={n <= nota ? "cheia" : ""} aria-hidden />)}
  </span>
);
