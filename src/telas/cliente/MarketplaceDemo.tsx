import { Check, ChevronDown, MapPin } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, Outlet } from "react-router";
import { Janela, Marca, Rodape } from "../../componentes/Base";
import { enderecoDo } from "../../lib/apps";
import { comCodigo } from "../../lib/indicacao";
import { chaveDe, cidadeDaDemo, cidadesDaDemo, nomeDe, trocarCidadeDaDemo } from "../../lib/cidadeDemo";
import { chaveCidade } from "../../lib/cidades";
import { TIPOS_DEMO } from "../../lib/demonstracao";
import { cardapioAtual } from "../../lib/estadoDemo";
import { acha } from "../../lib/texto";
import type { Cardapio, ItemAchado, LojaResumo } from "../../lib/tipos";
import type { AreaCliente } from "./AreaDoCliente";
import { BarraSacola } from "./BarraSacola";
import { NavCliente } from "./NavCliente";

const semAcao = async () => {};

const resumo = (l: Cardapio): LojaResumo => ({
  slug: l.slug, nome: l.nome, descricao: l.descricao, categoria: l.categoria, taxa_centavos: Math.min(...l.bairros.map((b) => b.preco_centavos), l.taxa_centavos),
  taxa_varia: new Set(l.bairros.map((b) => b.preco_centavos)).size > 1, aberta: l.aberta, abre: l.abre, cidade: l.cidade, uf: l.uf,
  cidade_chave: chaveCidade(l.cidade, l.uf), cidades: l.cidades, foto: l.logo, avaliacao: l.avaliacao,
});

const itensDe = (l: Cardapio, texto: string): ItemAchado[] => l.produtos.filter((p) => acha(texto, `${p.nome} ${p.categoria} ${p.descricao ?? ""}`)).map((p) => ({
  id: p.id, nome: p.nome, descricao: p.descricao, preco_centavos: p.preco_centavos, varia: p.tamanhos.length > 1, foto: p.foto,
  loja: l.nome, loja_slug: l.slug, loja_cidade: l.cidade, aberta: l.aberta, abre: l.abre,
}));

/** O iziFood como quem pede vê, com todas as lojas de demonstração. São as telas de verdade: só as lojas são de exemplo. */
export function MarketplaceDemo() {
  const [cidade, setCidade] = useState(() => chaveDe(cidadeDaDemo()));
  const [escolhendo, setEscolhendo] = useState(false);
  const area = useMemo((): AreaCliente => {
    const cardapios = TIPOS_DEMO.map((tipo) => cardapioAtual(tipo)!);
    const lojas = cardapios.map(resumo);
    const daqui = cidadeDaDemo();
    return {
      base: "/demo", lojas, erroLojas: "", carregarLojas: semAcao, cidades: [[cidade, nomeDe(daqui)]], cidade: "", origem: null, escolherCidade: semAcao,
      nomeCidade: daqui.cidade, pedidos: [], recarregar: semAcao, usuario: null, conta: null, recarregarConta: semAcao, entrar: semAcao,
      buscarItens: async (texto) => cardapios.flatMap((l) => itensDe(l, texto)).slice(0, 40),
    };
  }, [cidade]);
  const cidades = [...cidadesDaDemo()].sort((a, b) => a.cidade.localeCompare(b.cidade, "pt-BR"));
  useEffect(() => {
    document.title = "iziFood, demonstração";
    return () => void (document.title = "iziFood");
  }, []);
  return (
    <div className="painel com-nav">
      <header className="topo">
        <Link className="logo" to="/demo"><Marca /></Link>
        <NavCliente base="/demo" />
        <div className="cantos">
          {cidades.length > 1 ? (
            <button className="onde" onClick={() => setEscolhendo(true)}>
              <MapPin aria-hidden /> <b><span className="so-leitor">Cidade: </span>{area.nomeCidade}</b> <ChevronDown aria-hidden />
            </button>
          ) : <span className="onde"><MapPin aria-hidden /> <b>{area.nomeCidade}</b></span>}
        </div>
      </header>
      <Outlet context={area} />
      <div className="aviso-demo">
        <p><b>Demonstração.</b> As lojas são de exemplo, e nenhum pedido é enviado.</p>
        <a className="botao secundario pequeno" href={comCodigo(`${enderecoDo("loja")}/?criar=loja`)}>Quero minha loja aqui</a>
      </div>
      <Rodape />
      <BarraSacola demo />
      {escolhendo && (
        <Janela espacada titulo="Mostrar em qual cidade?" aoFechar={() => setEscolhendo(false)}>
          <ul className="linhas">
            {cidades.map((l) => (
              <li key={chaveDe(l)}>
                <button className="linha" aria-pressed={chaveDe(l) === cidade} onClick={() => {
                  trocarCidadeDaDemo(chaveDe(l));
                  setCidade(chaveDe(l));
                  setEscolhendo(false);
                }}>
                  <div><b>{nomeDe(l)}</b></div>{chaveDe(l) === cidade && <Check aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
        </Janela>
      )}
    </div>
  );
}
