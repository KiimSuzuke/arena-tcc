import { Link, useLocation } from "react-router";

const LINKS = [
  { para: "/tft", rotulo: "Unidades" },
  { para: "/tft?aba=tracos", rotulo: "Traços" },
  { para: "/tft?aba=itens", rotulo: "Itens" },
  { para: "/tft/montador", rotulo: "Montador" },
  { para: "/torneios/tft/classificacao", rotulo: "Torneios e ranking" },
  { para: "/torneios/tft/inscricao", rotulo: "Inscrição" },
];

// Cabeçalho comum das páginas de TFT, com o nome do set atual.
export default function CabecalhoTft({ titulo, descricao, conjunto }) {
  const { pathname, search } = useLocation();
  const atual = pathname + search;

  const ativo = (para) => {
    if (para === "/tft") return pathname === "/tft" && !search.includes("aba=");
    if (para.startsWith("/tft/montador")) return pathname.startsWith("/tft/montador") || pathname.startsWith("/tft/composicoes");
    return atual === para || (para.includes("?") ? false : pathname === para);
  };

  return (
    <div className="tft-cabecalho">
      <div className="titulo-pagina">
        <p className="categoria">
          TEAMFIGHT TACTICS{conjunto ? ` · ${conjunto.nome}` : ""}
        </p>
        <h1>{titulo}</h1>
        {descricao && <p>{descricao}</p>}
      </div>

      <nav className="tft-navegacao" aria-label="Seções do TFT">
        {LINKS.map((link) => (
          <Link key={link.para} to={link.para} aria-current={ativo(link.para) ? "page" : undefined}>
            {link.rotulo}
          </Link>
        ))}
      </nav>
    </div>
  );
}
