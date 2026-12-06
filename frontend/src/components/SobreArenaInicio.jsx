import { Link } from "react-router";
import { IconeArena } from "./IdentidadeArena";
import "./InicioExtras.css";

export default function SobreArenaInicio() {
  return (
    <section
      id="sobre-arena"
      className="in-sobre"
      aria-labelledby="in-sobre-titulo"
    >
      <div className="in-sobre-ilustracao" aria-hidden="true">
        <span className="in-orbita in-orbita-externa" />
        <span className="in-orbita in-orbita-interna" />

        <span className="in-sobre-simbolo">
          <IconeArena nome="trofeu" width="64" height="64" />
        </span>
      </div>

      <div className="in-sobre-texto">
        <p className="in-eyebrow">NOSSO PRÓXIMO NÍVEL</p>
        <h2 id="in-sobre-titulo">Sobre o ARENA</h2>

        <p>
          O ARENA reúne jogadores, equipes e organizadores
          de campeonatos de League of Legends em um só lugar.
        </p>

        <p>
          Crie sua conta, encontre um time, participe de
          competições e acompanhe os resultados registrados
          na plataforma. Nosso objetivo é facilitar a
          organização do cenário competitivo amador.
        </p>

        <Link to="/time" className="in-conhecer-equipe">
          <IconeArena nome="grupo" />
          Conheça a nossa equipe
          <span aria-hidden="true">→</span>
        </Link>
      </div>
    </section>
  );
}