import { useLayoutEffect } from "react";
import { Link } from "react-router";
import ClassificacaoTorneio from "../components/ClassificacaoTorneio";
import "./ClassificacaoLiga.css";

export default function ClassificacaoLiga() {
  useLayoutEffect(() => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });
  }, []);

  return (
    <main className="pagina-classificacao-liga">
      <div className="pagina-classificacao-liga-voltar">
        <Link
          to="/torneios"
          state={{ reabrirDetalhes: true }}
        >
          <span aria-hidden="true">←</span>
          Voltar aos torneios
        </Link>
      </div>

      <ClassificacaoTorneio />
    </main>
  );
}