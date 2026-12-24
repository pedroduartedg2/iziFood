import type { ReactNode } from "react";
import { Link } from "react-router";
import { enderecoDo, type NomeApp } from "../lib/apps";

/** Link que pode sair deste app para outro dos nossos. */
export function Ir({ app, to, ...resto }: {
  app: NomeApp; to: string; className?: string; target?: string; onClick?: () => void; children: ReactNode;
}) {
  const endereco = enderecoDo(app);
  return endereco === window.location.origin ? <Link to={to} {...resto} /> : <a href={endereco + to} {...resto} />;
}
