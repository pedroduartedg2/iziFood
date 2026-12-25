import { ClipboardList, House, Search, UserRound } from "lucide-react";
import { Link, useLocation } from "react-router";

export const ID_BUSCA = "busca";

/** Embaixo no celular, no alto no computador. Não aparece na página da loja, que é só dela. */
export function NavCliente({ andando = 0, base = "" }: { andando?: number; base?: string }) {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Principal">
      {([
        [base || "/", "Início", House],
        [`${base}/buscar`, "Buscar", Search],
        ...(base ? [] : [["/pedidos", "Pedidos", ClipboardList], ["/perfil", "Perfil", UserRound]] as const),
      ] as const)
        .map(([para, nome, Icone]) => (
          <Link key={para} to={para} aria-current={pathname === para || (para === "/pedidos" && pathname.startsWith("/pedido/")) ? "page" : undefined}
            onClick={() => {
              window.scrollTo(0, 0);
              // Ainda dentro do toque, senão o iPhone não abre o teclado.
              if (nome === "Buscar") document.getElementById(ID_BUSCA)?.focus();
            }}>
            <Icone /> {nome}
            {para === "/pedidos" && andando > 0 && <em>{andando}<span className="so-leitor"> em andamento</span></em>}
          </Link>
        ))}
    </nav>
  );
}

