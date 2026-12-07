import "./RadarScore.css";

const EIXOS = [
  ["combate", "Combate"],
  ["dano", "Dano"],
  ["farm", "Farm"],
  ["visao", "Visão"],
  ["objetivos", "Objetivos"],
];

// Radar de 5 eixos (0–100). Eixo sem dado fica no centro e com aviso.
export default function Radar({ valores }) {
  const tamanho = 220;
  const centro = tamanho / 2;
  const raio = 78;
  const ponto = (i, v) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / EIXOS.length;
    return [centro + Math.cos(ang) * raio * v, centro + Math.sin(ang) * raio * v];
  };
  const pontos = EIXOS.map(([k], i) => ponto(i, (valores?.[k] ?? 0) / 100));

  return (
    <svg className="rk2-radar" viewBox={`0 0 ${tamanho} ${tamanho}`} role="img"
      aria-label={EIXOS.map(([k, n]) => `${n}: ${valores?.[k] ?? "sem dados"}`).join(", ")}>
      {[0.25, 0.5, 0.75, 1].map((n) => (
        <polygon key={n} className="rk2-radar-grade" points={EIXOS.map((_, i) => ponto(i, n).join(",")).join(" ")} />
      ))}
      {EIXOS.map((_, i) => {
        const [x, y] = ponto(i, 1);
        return <line key={i} className="rk2-radar-grade" x1={centro} y1={centro} x2={x} y2={y} />;
      })}
      <polygon className="rk2-radar-area" points={pontos.map((p) => p.join(",")).join(" ")} />
      {pontos.map(([x, y], i) => <circle key={i} className="rk2-radar-ponto" cx={x} cy={y} r="3" />)}
      {EIXOS.map(([k, n], i) => {
        const [x, y] = ponto(i, 1.22);
        return (
          <text key={k} x={x} y={y + 3} textAnchor="middle" className="rk2-radar-rotulo">
            {n}{valores?.[k] === null || valores?.[k] === undefined ? "*" : ""}
          </text>
        );
      })}
    </svg>
  );
}

