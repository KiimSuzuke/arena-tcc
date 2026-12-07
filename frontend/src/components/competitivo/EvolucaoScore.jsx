import { useEffect, useId, useRef, useState } from "react";

const ALTURA = 190;
const MARGEM = { topo: 14, direita: 14, base: 26, esquerda: 34 };

const dataCurta = (dia) => {
  const [, mes, d] = dia.split("-");
  return `${d}/${mes}`;
};

const numero = (v) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 }));

// Evolução diária do Score (uma série, uma escala). Passar o mouse mostra o
// dia; a tabela logo abaixo traz os mesmos dados para leitores de tela.
export default function EvolucaoScore({ historico }) {
  const idTabela = useId();
  const pontos = historico.filter((h) => h.score != null);
  const temGrafico = pontos.length >= 2;
  const [foco, setFoco] = useState(null);
  // Desenha na largura real da tela (o texto fica sempre do mesmo tamanho).
  const caixa = useRef(null);
  const [LARGURA, setLargura] = useState(560);
  useEffect(() => {
    const elemento = caixa.current;
    if (!elemento || typeof ResizeObserver === "undefined") return undefined;
    const observador = new ResizeObserver(([entrada]) => {
      setLargura(Math.max(260, Math.round(entrada.contentRect.width)));
    });
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [temGrafico]);
  if (!temGrafico) {
    return (
      <p className="sa-vazio">
        A evolução aparece a partir do segundo dia no ranking. O ARENA registra a posição de todos uma vez por dia.
      </p>
    );
  }

  const valores = pontos.map((p) => Number(p.score));
  let min = Math.max(0, Math.floor((Math.min(...valores) - 5) / 5) * 5);
  let max = Math.min(100, Math.ceil((Math.max(...valores) + 5) / 5) * 5);
  if (max - min < 10) {
    min = Math.max(0, min - 5);
    max = Math.min(100, max + 5);
  }

  const largura = LARGURA - MARGEM.esquerda - MARGEM.direita;
  const altura = ALTURA - MARGEM.topo - MARGEM.base;
  const x = (i) => MARGEM.esquerda + (pontos.length === 1 ? largura / 2 : (i * largura) / (pontos.length - 1));
  const y = (v) => MARGEM.topo + altura - ((v - min) / (max - min)) * altura;
  const linhas = [0, 0.5, 1].map((f) => Math.round(min + f * (max - min)));
  const caminho = pontos.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(Number(p.score)).toFixed(1)}`).join(" ");
  const faixa = largura / Math.max(pontos.length - 1, 1);

  const primeiro = valores[0];
  const ultimo = valores.at(-1);
  const diferenca = ultimo - primeiro;
  const ativo = foco == null ? null : pontos[foco];

  return (
    <figure className="sa-evolucao">
      <figcaption>
        Evolução do Score nos últimos {pontos.length} dias:{" "}
        <strong className={diferenca > 0 ? "sobe" : diferenca < 0 ? "desce" : ""}>
          {diferenca > 0 ? "+" : ""}{numero(diferenca)} ponto(s)
        </strong>{" "}
        ({numero(primeiro)} → {numero(ultimo)}).
      </figcaption>

      <div className="sa-grafico" ref={caixa}>
        <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} aria-hidden="true" onMouseLeave={() => setFoco(null)}>
          {linhas.map((v) => (
            <g key={v}>
              <line className="sa-grade" x1={MARGEM.esquerda} x2={LARGURA - MARGEM.direita} y1={y(v)} y2={y(v)} />
              <text className="sa-eixo" x={MARGEM.esquerda - 6} y={y(v) + 3} textAnchor="end">{v}</text>
            </g>
          ))}
          <text className="sa-eixo" x={x(0)} y={ALTURA - 6} textAnchor="start">{dataCurta(pontos[0].dia)}</text>
          <text className="sa-eixo" x={x(pontos.length - 1)} y={ALTURA - 6} textAnchor="end">
            {dataCurta(pontos.at(-1).dia)}
          </text>

          {ativo && (
            <line className="sa-guia" x1={x(foco)} x2={x(foco)} y1={MARGEM.topo} y2={MARGEM.topo + altura} />
          )}
          <path className="sa-linha" d={caminho} />
          {pontos.map((p, i) => (
            <circle
              key={p.dia}
              className={`sa-ponto${foco === i ? " ativo" : ""}`}
              cx={x(i)}
              cy={y(Number(p.score))}
              r={foco === i ? 5 : pontos.length > 30 ? 0 : 4}
            />
          ))}
          {pontos.map((p, i) => (
            <rect
              key={`a-${p.dia}`}
              className="sa-alvo"
              x={x(i) - faixa / 2}
              y={MARGEM.topo}
              width={faixa}
              height={altura}
              onMouseEnter={() => setFoco(i)}
            />
          ))}
        </svg>

        {ativo && (
          <div
            className="sa-dica"
            style={{ left: `${(x(foco) / LARGURA) * 100}%`, top: `${(y(Number(ativo.score)) / ALTURA) * 100}%` }}
          >
            <strong>{dataCurta(ativo.dia)}</strong>
            <span>Score {numero(ativo.score)}</span>
            <span>{ativo.posicao}º lugar</span>
          </div>
        )}
      </div>

      <details className="sa-tabela">
        <summary aria-controls={idTabela}>Ver em tabela</summary>
        <table id={idTabela}>
          <caption className="sr-only">Score e posição por dia</caption>
          <thead>
            <tr><th scope="col">Dia</th><th scope="col" className="numero">Score</th><th scope="col" className="numero">Posição</th></tr>
          </thead>
          <tbody>
            {[...pontos].reverse().map((p) => (
              <tr key={p.dia}>
                <td>{new Date(`${p.dia}T12:00:00`).toLocaleDateString("pt-BR")}</td>
                <td className="numero">{numero(p.score)}</td>
                <td className="numero">{p.posicao}º</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
