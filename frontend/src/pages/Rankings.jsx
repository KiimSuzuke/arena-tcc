import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { mensagemErro } from "../services/api";
import { consultarScore, definirDivisaoEquipe } from "../services/PlataformaService";
import { consultarStatusAdmin } from "../services/JogadoresService";
import "../GestaoArena.css";
import "../PlataformaArena.css";

const ROTAS = [
  ["", "ALL"],
  ["TOP", "TOP"],
  ["MID", "MID"],
  ["JGL", "JUNGLE"],
  ["AD", "ADC"],
  ["SUP", "SUPORT"],
];

const NOME_ROTA = { TOP: "Top", JGL: "Jungle", MID: "Mid", AD: "ADC", SUP: "Suporte" };
const POR_PAGINA = 25;
const EIXOS = [
  ["combate", "Combate"],
  ["dano", "Dano"],
  ["farm", "Farm"],
  ["visao", "Visão"],
  ["objetivos", "Objetivos"],
];

function Divisao({ valor }) {
  if (!valor) return <span className="rk2-div vazia">—</span>;
  return <span className={`rk2-div div-${valor.toLowerCase()}`}>{valor}</span>;
}

function Posicao({ n }) {
  if (n <= 3) {
    return (
      <span className={`rk2-medalha m${n}`} role="img" aria-label={`${n}º lugar`}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 2h4l1 5-3 2zM17 2h-4l-1 5 3 2z" fill="currentColor" opacity=".7" />
          <circle cx="12" cy="15" r="6.5" fill="currentColor" />
          <text x="12" y="18.2" textAnchor="middle" fontSize="8" fontWeight="900" fill="#141020">{n}</text>
        </svg>
      </span>
    );
  }
  return <span className="rk2-numero">{n}</span>;
}

function Avatar({ nome }) {
  const ini = nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  return <span className="rk2-avatar" aria-hidden="true">{ini}</span>;
}

// Radar de 5 eixos (0–100). Eixo sem dado fica no centro e com aviso.
function Radar({ valores }) {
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

function Ordenavel({ campo, ordem, setOrdem, children, numero }) {
  const ativo = ordem.campo === campo;
  return (
    <th className={numero ? "numero" : undefined} aria-sort={ativo ? (ordem.desc ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={() => setOrdem({ campo, desc: ativo ? !ordem.desc : true })}>
        {children} <span aria-hidden="true">{ativo ? (ordem.desc ? "▼" : "▲") : "⇅"}</span>
      </button>
    </th>
  );
}

function ordenar(lista, ordem) {
  const valor = (x) => {
    const v = x[ordem.campo];
    if (ordem.campo === "divisao") return v ? "DCBAS".indexOf(v) : -1;
    return typeof v === "string" ? v.toLowerCase() : v ?? -1;
  };
  return [...lista].sort((a, b) => {
    const va = valor(a);
    const vb = valor(b);
    const r = va < vb ? -1 : va > vb ? 1 : 0;
    return ordem.desc ? -r : r;
  });
}

const LETRAS = ["S", "A", "B", "C", "D"];

function LinhaTime({ time, administrador, divisao, onMover }) {
  return (
    <li className="rk2-div-time">
      <Link to={`/equipes/${time.id}`} className="rk2-div-nome">
        {time.nome}
      </Link>
      {administrador ? (
        <select
          className="rk2-div-mover"
          value={divisao ?? ""}
          aria-label={`Divisão de ${time.nome}`}
          onChange={(e) => onMover(time, e.target.value)}
        >
          {LETRAS.map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
          <option value="">—</option>
        </select>
      ) : null}
      <strong className="rk2-div-score">{time.score === null ? "—" : Math.round(time.score)}</strong>
    </li>
  );
}

// Divisões S → D com a média e os times de cada uma.
function ForcaPorDivisao({ divisoes, semDivisao, administrador, onMover }) {
  const vazias = divisoes.every((d) => d.times.length === 0);

  return (
    <>
      {vazias && (
        <p className="rk2-ajuda">
          Nenhum time tem divisão ainda.{" "}
          {administrador
            ? "Escolha a divisão de cada time nas listas abaixo."
            : "Os organizadores vão distribuir os times em breve."}
        </p>
      )}
      <ul className="rk2-divisoes">
        {divisoes.map((d) => (
          <li key={d.divisao} className="rk2-div-bloco">
            <div className="rk2-div-cabeca">
              <Divisao valor={d.divisao} />
              <span>
                Divisão {d.divisao}
                <small>{d.times.length === 1 ? "1 time" : `${d.times.length} times`}</small>
              </span>
              <strong className={`div-texto-${d.divisao.toLowerCase()}`} title="Score médio dos times">
                {d.score === null ? "—" : Math.round(d.score)}
              </strong>
            </div>
            {d.times.length > 0 && (
              <ul className="rk2-div-times" aria-label={`Times da Divisão ${d.divisao}`}>
                {d.times.map((t) => (
                  <LinhaTime key={t.id} time={t} divisao={d.divisao} administrador={administrador} onMover={onMover} />
                ))}
              </ul>
            )}
          </li>
        ))}
        {semDivisao.length > 0 && (
          <li className="rk2-div-bloco sem">
            <div className="rk2-div-cabeca">
              <span className="rk2-div vazia">—</span>
              <span>
                Sem divisão
                <small>{semDivisao.length === 1 ? "1 time" : `${semDivisao.length} times`}</small>
              </span>
              <strong />
            </div>
            <ul className="rk2-div-times" aria-label="Times sem divisão">
              {semDivisao.map((t) => (
                <LinhaTime key={t.id} time={t} divisao={null} administrador={administrador} onMover={onMover} />
              ))}
            </ul>
          </li>
        )}
      </ul>
    </>
  );
}

export default function Rankings() {
  const [aba, setAba] = useState("jogadores");
  const [split, setSplit] = useState("");
  const [rota, setRota] = useState("");
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [pagina, setPagina] = useState(1);
  const [ordem, setOrdem] = useState({ campo: "score", desc: true });
  const [timeRadar, setTimeRadar] = useState("");
  const [versao, setVersao] = useState(0);
  const [administrador, setAdministrador] = useState(false);
  const [avisoDivisao, setAvisoDivisao] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    consultarStatusAdmin(controller.signal)
      .then((r) => setAdministrador(Boolean(r?.administrador)))
      .catch(() => setAdministrador(false));
    return () => controller.abort();
  }, []);

  async function moverTime(time, divisao) {
    setAvisoDivisao("");
    try {
      await definirDivisaoEquipe(time.id, divisao);
      setAvisoDivisao(divisao ? `${time.nome} agora está na Divisão ${divisao}.` : `${time.nome} ficou sem divisão.`);
      setVersao((v) => v + 1);
    } catch (error) {
      setAvisoDivisao(mensagemErro(error));
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    consultarScore(split, rota, controller.signal)
      .then((r) => {
        setDados(r);
        setErro("");
      })
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, [split, rota, versao]);

  const lista = useMemo(() => {
    if (!dados) return [];
    const base = aba === "jogadores" ? dados.jogadores : aba === "times" ? dados.times : dados.ligas;
    return ordenar(base, ordem);
  }, [dados, aba, ordem]);

  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const atual = Math.min(pagina, paginas);
  const visiveis = lista.slice((atual - 1) * POR_PAGINA, atual * POR_PAGINA);
  const posicaoOriginal = useMemo(() => {
    const base = aba === "jogadores" ? dados?.jogadores : aba === "times" ? dados?.times : dados?.ligas;
    return new Map((base ?? []).map((x, i) => [x.id, i + 1]));
  }, [dados, aba]);

  const time = dados?.times.find((t) => String(t.id) === timeRadar) ?? dados?.times[0];
  const destaques = dados?.destaques;

  function trocarAba(id) {
    setAba(id);
    setPagina(1);
    setOrdem({ campo: id === "ligas" ? "score" : "score", desc: true });
  }

  const titulo = { jogadores: "Ranking de Jogadores", times: "Ranking de Times", ligas: "Ligas e Campeonatos" }[aba];
  const rotulo = { jogadores: "jogadores", times: "times", ligas: "ligas" }[aba];

  return (
    <main className="rk2-pagina">
      <div className="rk2-layout">
        <section className="rk2-principal">
          <div className="rk2-abas" role="tablist">
            {[
              ["jogadores", "Jogadores", "M8 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20c0-3.3 2.7-6 6-6s6 2.7 6 6Zm12 0c0-1.5-.4-2.9-1.1-4.1A6 6 0 0 1 22 20Z"],
              ["times", "Times", "M3 21V10l9-6 9 6v11h-6v-6H9v6Z"],
              ["ligas", "Ligas", "M7 3h10v3a5 5 0 0 1-10 0Zm-4 1h3v2a3 3 0 0 1-3-2Zm15 0h3a3 3 0 0 1-3 2ZM10 14h4v3h3v4H7v-4h3Z"],
            ].map(([id, nome, icone]) => (
              <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => trocarAba(id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={icone} /></svg>
                {nome}
              </button>
            ))}
          </div>

          <h1 className="rk2-titulo">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M7 3h10v3a5 5 0 0 1-10 0Zm-4 1h3v2a3 3 0 0 1-3-2Zm15 0h3a3 3 0 0 1-3 2ZM10 14h4v3h3v4H7v-4h3Z" />
            </svg>
            {titulo}
          </h1>

          <div className="rk2-filtros">
            <span className="rk2-rotulo">SPLIT</span>
            <button type="button" aria-pressed={split === ""} onClick={() => { setSplit(""); setPagina(1); }}>Todos</button>
            {dados?.splits.map((s) => (
              <button key={s} type="button" aria-pressed={split === s} onClick={() => { setSplit(s); setPagina(1); }}>{s}</button>
            ))}
            {aba !== "ligas" && (
              <>
                <span className="rk2-rotulo">ROLE</span>
                {ROTAS.map(([id, nome]) => (
                  <button key={nome} type="button" aria-pressed={rota === id} onClick={() => { setRota(id); setPagina(1); }}>{nome}</button>
                ))}
              </>
            )}
          </div>

          {erro && <p className="gs-erro" role="alert">{erro}</p>}
          {!dados && !erro && <p className="rk2-vazio" role="status">Carregando rankings...</p>}

          {dados && lista.length === 0 && (
            <p className="rk2-vazio">
              Nenhum dado para estes filtros. O Score aparece quando o organizador lança as estatísticas das partidas.
            </p>
          )}

          {dados && lista.length > 0 && (
            <div className="rk2-tabela-envoltorio" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal">
              <table className="rk2-tabela" data-aba={aba}>
                <thead>
                  {aba === "jogadores" && (
                    <tr>
                      <th>#</th>
                      <Ordenavel campo="nome" ordem={ordem} setOrdem={setOrdem}>JOGADOR</Ordenavel>
                      <th>CAMPEÕES</th>
                      <Ordenavel campo="partidas" ordem={ordem} setOrdem={setOrdem} numero>PARTIDAS</Ordenavel>
                      <Ordenavel campo="divisao" ordem={ordem} setOrdem={setOrdem}>DIVISÃO</Ordenavel>
                      <Ordenavel campo="score" ordem={ordem} setOrdem={setOrdem} numero>SCORE</Ordenavel>
                    </tr>
                  )}
                  {aba === "times" && (
                    <tr>
                      <th>#</th>
                      <Ordenavel campo="nome" ordem={ordem} setOrdem={setOrdem}>TIME</Ordenavel>
                      <Ordenavel campo="partidas" ordem={ordem} setOrdem={setOrdem} numero>PARTIDAS</Ordenavel>
                      <Ordenavel campo="vitorias" ordem={ordem} setOrdem={setOrdem} numero>V - D</Ordenavel>
                      <Ordenavel campo="divisao" ordem={ordem} setOrdem={setOrdem}>DIVISÃO</Ordenavel>
                      <Ordenavel campo="score" ordem={ordem} setOrdem={setOrdem} numero>SCORE</Ordenavel>
                    </tr>
                  )}
                  {aba === "ligas" && (
                    <tr>
                      <Ordenavel campo="nome" ordem={ordem} setOrdem={setOrdem}>LIGA</Ordenavel>
                      <Ordenavel campo="split" ordem={ordem} setOrdem={setOrdem}>SPLIT</Ordenavel>
                      <Ordenavel campo="divisao" ordem={ordem} setOrdem={setOrdem}>DIVISÃO</Ordenavel>
                      <Ordenavel campo="equipes" ordem={ordem} setOrdem={setOrdem} numero>TIMES</Ordenavel>
                      <Ordenavel campo="partidas" ordem={ordem} setOrdem={setOrdem} numero>PARTIDAS</Ordenavel>
                      <th>LÍDER</th>
                      <Ordenavel campo="score" ordem={ordem} setOrdem={setOrdem} numero>SCORE MÉDIO</Ordenavel>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {aba === "jogadores" && visiveis.map((j) => (
                    <tr key={j.id}>
                      <td><Posicao n={posicaoOriginal.get(j.id)} /></td>
                      <td>
                        <Link to={`/jogadores/${j.id}`} className="rk2-jogador">
                          <Avatar nome={j.nome} />
                          <strong>{j.nome}</strong>
                          <small>{j.equipe.nome}{j.divisao && ` · DIV ${j.divisao}`} · {NOME_ROTA[j.lane]}</small>
                        </Link>
                      </td>
                      <td>
                        <span className="rk2-campeoes">
                          {j.campeoes.map((c) => c.imagem && <img key={c.id} src={c.imagem} alt={c.id} title={c.id} />)}
                        </span>
                      </td>
                      <td className="numero">{j.partidas}</td>
                      <td><Divisao valor={j.divisao} /></td>
                      <td className="numero"><strong className="rk2-score">{Math.round(j.score)}</strong></td>
                    </tr>
                  ))}

                  {aba === "times" && visiveis.map((t) => (
                    <tr key={t.id}>
                      <td><Posicao n={posicaoOriginal.get(t.id)} /></td>
                      <td>
                        <Link to={`/equipes/${t.id}`} className="rk2-jogador">
                          <span className="rk2-avatar quadrado">{t.sigla}</span>
                          <strong>{t.nome}</strong>
                        </Link>
                      </td>
                      <td className="numero">{t.partidas}</td>
                      <td className="numero">{t.vitorias} - {t.derrotas}</td>
                      <td><Divisao valor={t.divisao} /></td>
                      <td className="numero"><strong className="rk2-score">{Math.round(t.score)}</strong></td>
                    </tr>
                  ))}

                  {aba === "ligas" && visiveis.map((l) => (
                    <tr key={l.id}>
                      <td><Link to={`/campeonatos/${l.id}`} className="rk2-jogador"><strong>{l.nome}</strong></Link></td>
                      <td>{l.split ?? "—"}</td>
                      <td><Divisao valor={l.divisao} /></td>
                      <td className="numero">{l.equipes}</td>
                      <td className="numero">{l.partidas}</td>
                      <td>{l.lider ? <Link to={`/jogadores/${l.lider.id}`}>{l.lider.nome}</Link> : "—"}</td>
                      <td className="numero"><strong className="rk2-score">{l.score === null ? "—" : Math.round(l.score)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {dados && lista.length > 0 && (
            <nav className="rk2-paginacao" aria-label="Páginas">
              <button type="button" disabled={atual === 1} onClick={() => setPagina(atual - 1)}>← Anterior</button>
              <span>Página {atual} de {paginas} ({lista.length} {rotulo})</span>
              <button type="button" disabled={atual === paginas} onClick={() => setPagina(atual + 1)}>Próxima →</button>
            </nav>
          )}

          <details className="rk2-como">
            <summary>Como o Score é calculado?</summary>
            <p>
              Cada partida recebe uma nota de 0 a 100 comparando o jogador com todos que jogaram na mesma rota:
              Combate (KDA e participação em abates) 40%, Vitória 20%, Dano 15%, Farm 10%, Visão 10% e Objetivos 5%.
              Quando a partida não tem algum dado (por exemplo, dano), o peso dele é redistribuído. O Score é a média
              das notas. Só entram partidas reais lançadas pelos organizadores.
            </p>
          </details>
        </section>

        <aside className="rk2-lateral">
          <section className="rk2-caixa">
            <h2>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 21V10h4v11Zm6 0V3h4v18Zm6 0v-7h4v7Z" /></svg>
              Força Média por Divisão
            </h2>
            {dados && (
              <ForcaPorDivisao
                divisoes={dados.divisoes}
                semDivisao={dados.semDivisao ?? []}
                administrador={administrador}
                onMover={moverTime}
              />
            )}
            {avisoDivisao && <p className="rk2-ajuda" role="status">{avisoDivisao}</p>}
          </section>

          <section className="rk2-caixa">
            <h2>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /></svg>
              Análise por Time
            </h2>
            {dados?.times.length ? (
              <>
                <select className="rk2-select" value={time ? String(time.id) : ""} onChange={(e) => setTimeRadar(e.target.value)} aria-label="Escolher time">
                  {dados.times.map((t) => (
                    <option key={t.id} value={t.id}>{t.nome.toUpperCase()}{t.divisao ? ` — DIV ${t.divisao}` : ""}</option>
                  ))}
                </select>
                {time && (
                  <>
                    <p className="rk2-ajuda centro">
                      {time.nome}{time.divisao && ` · Divisão ${time.divisao}`} · {time.partidas} partidas
                    </p>
                    <Radar valores={time.radar} />
                    {!dados.temDadosExtras && (
                      <p className="rk2-ajuda">* Sem dados de dano, farm, visão e objetivos ainda: preencha-os nas estatísticas das partidas.</p>
                    )}
                  </>
                )}
              </>
            ) : (
              <p className="rk2-ajuda">Sem partidas com estatísticas.</p>
            )}
          </section>

          <section className="rk2-caixa">
            <h2>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6Z" /></svg>
              Destaques
            </h2>
            {destaques?.melhorMedia ? (
              <ul className="rk2-destaques">
                {[
                  ["Melhor Média", destaques.melhorMedia && `${destaques.melhorMedia.nome} (${destaques.melhorMedia.valor})`],
                  ["Melhor Nota", destaques.melhorNota && `${destaques.melhorNota.nome} (${destaques.melhorNota.valor})`],
                  ["Melhor Time", destaques.melhorTime && `${destaques.melhorTime.nome} (${destaques.melhorTime.valor})`],
                  ["Melhor Role", destaques.melhorRota && `${(NOME_ROTA[destaques.melhorRota.rota] ?? destaques.melhorRota.rota).toUpperCase()} (${destaques.melhorRota.valor})`],
                  ["Mais Consistente", destaques.maisConsistente && destaques.maisConsistente.nome],
                ].map(([nome, valor]) => valor && (
                  <li key={nome}>
                    <span>{nome}</span>
                    <strong>{valor}</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rk2-ajuda">Os destaques aparecem com as primeiras partidas.</p>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
