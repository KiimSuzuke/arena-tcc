import { useEffect, useState } from "react";
import { Link } from "react-router";
import { consultarScoreDe } from "../../services/PlataformaService";
import Radar from "../ui/RadarScore";
import EvolucaoScore from "./EvolucaoScore";
import "./CartaoScore.css";

const NOME_DIVISAO = { S: "Divisão S", A: "Divisão A", B: "Divisão B", C: "Divisão C", D: "Divisão D" };

function Variacao({ atual, temHistorico }) {
  if (!temHistorico) return null;
  if (atual.novo) return <span className="sa-var novo">estreou hoje</span>;
  const v = atual.variacao ?? 0;
  if (v === 0) return <span className="sa-var">manteve a posição desde ontem</span>;
  return (
    <span className={`sa-var ${v > 0 ? "sobe" : "desce"}`}>
      <span aria-hidden="true">{v > 0 ? "▲" : "▼"}</span> {v > 0 ? "subiu" : "desceu"} {Math.abs(v)} desde ontem
    </span>
  );
}

// Score ARENA de um jogador ou de um time: nota, divisão, posição, radar e
// evolução diária. tipo: "jogadores" | "times".
export default function CartaoScore({ tipo, id }) {
  const [dados, setDados] = useState(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    const controle = new AbortController();
    consultarScoreDe(tipo, id, controle.signal)
      .then((resposta) => {
        setDados(resposta);
        setFalhou(false);
      })
      .catch(() => {
        if (!controle.signal.aborted) setFalhou(true);
      });
    return () => controle.abort();
  }, [tipo, id]);

  if (falhou) return null;

  if (!dados) {
    return (
      <section className="sa-cartao gs-secao" aria-busy="true">
        <h2>Score ARENA</h2>
        <p role="status" className="sa-vazio">Carregando Score…</p>
      </section>
    );
  }

  const { atual, posicao, total, temHistorico, historico } = dados;

  if (!atual) {
    return (
      <section className="sa-cartao gs-secao">
        <h2>Score ARENA</h2>
        <p className="sa-vazio">
          Ainda sem Score. Ele aparece depois de partidas com estatísticas registradas.{" "}
          <Link to="/rankings">Ver o ranking</Link>
        </p>
      </section>
    );
  }

  const divisao = atual.divisao;
  const semDados = Object.values(atual.radar ?? {}).some((v) => v == null);

  return (
    <section className="sa-cartao gs-secao" aria-labelledby={`sa-titulo-${tipo}-${id}`}>
      <h2 id={`sa-titulo-${tipo}-${id}`}>Score ARENA</h2>

      <div className="sa-grade-topo">
        <div className="sa-resumo">
          <p className="sa-nota">
            <strong>{atual.score == null ? "—" : Number(atual.score).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</strong>
            <span>de 100</span>
          </p>
          <ul className="sa-fatos">
            {divisao && (
              <li>
                <span className={`sa-divisao div-${divisao.toLowerCase()}`}>{NOME_DIVISAO[divisao] ?? divisao}</span>
              </li>
            )}
            <li>
              <strong>{posicao}º</strong> de {total} {tipo === "times" ? "times" : "jogadores"}
            </li>
            {atual.partidas != null && <li>{atual.partidas} partida(s) com estatísticas</li>}
            {temHistorico && <li><Variacao atual={atual} temHistorico={temHistorico} /></li>}
          </ul>
          <Link className="sa-link" to="/rankings">Ver o ranking completo</Link>
        </div>

        <div className="sa-radar">
          <Radar valores={atual.radar} />
          {semDados && <p className="sa-legenda">Eixos com * ainda não têm dados registrados.</p>}
        </div>
      </div>

      <EvolucaoScore historico={historico} />
    </section>
  );
}
