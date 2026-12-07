import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useConta } from "../../context/ContaContext";
import { mensagemErro } from "../../services/api";
import { POSICOES } from "../../services/CampeoesService";
import { consultarAnalise, consultarAnaliseJogador, formatarData } from "../../services/PlataformaService";
import "../../styles/GestaoArena.css";
import "../../styles/PlataformaArena.css";

const nomePosicao = (codigo) => POSICOES.find((p) => p.codigo === codigo)?.nome ?? codigo;
const pct = (parte, total) => (total ? `${Math.round((100 * parte) / total)}%` : "—");

// Linha única de KDA por partida. Vitória = marcador cheio, derrota = vazado,
// sem resultado = losango: o resultado nunca depende só da cor.
function GraficoKda({ pontos }) {
  const [foco, setFoco] = useState(null);
  const largura = 640;
  const altura = 220;
  const margem = { esquerda: 36, direita: 12, topo: 14, base: 26 };
  const maximo = Math.max(2, ...pontos.map((p) => p.kda));
  const teto = Math.ceil(maximo);
  const x = (i) =>
    margem.esquerda + (pontos.length === 1 ? 0.5 : i / (pontos.length - 1)) * (largura - margem.esquerda - margem.direita);
  const y = (v) => margem.topo + (1 - v / teto) * (altura - margem.topo - margem.base);
  const marcas = [0, teto / 2, teto].map((v) => Math.round(v * 10) / 10);
  const caminho = pontos.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.kda).toFixed(1)}`).join(" ");
  const atual = foco === null ? null : pontos[foco];

  return (
    <figure className="an-grafico">
      <svg viewBox={`0 0 ${largura} ${altura}`} role="group" aria-label="KDA por partida, da mais antiga para a mais recente">
        {marcas.map((v) => (
          <g key={v}>
            <line x1={margem.esquerda} x2={largura - margem.direita} y1={y(v)} y2={y(v)} className="an-grade" />
            <text x={margem.esquerda - 8} y={y(v) + 4} textAnchor="end" className="an-eixo">{v}</text>
          </g>
        ))}
        <path d={caminho} className="an-linha" />
        {atual && <line x1={x(foco)} x2={x(foco)} y1={margem.topo} y2={altura - margem.base} className="an-mira" />}
        {pontos.map((p, i) => (
          <g key={p.partidaId}>
            {p.vitoria === null ? (
              <rect x={x(i) - 4.5} y={y(p.kda) - 4.5} width="9" height="9" transform={`rotate(45 ${x(i)} ${y(p.kda)})`} className="an-ponto neutro" />
            ) : (
              <circle cx={x(i)} cy={y(p.kda)} r="4.5" className={`an-ponto ${p.vitoria ? "vitoria" : "derrota"}`} />
            )}
            <rect
              x={x(i) - 14}
              y={margem.topo}
              width="28"
              height={altura - margem.topo - margem.base}
              fill="transparent"
              tabIndex={0}
              role="img"
              aria-label={`Partida ${i + 1}: ${p.campeao}, KDA ${p.kda}`}
              onPointerEnter={() => setFoco(i)}
              onPointerLeave={() => setFoco(null)}
              onFocus={() => setFoco(i)}
              onBlur={() => setFoco(null)}
            />
          </g>
        ))}
        <text x={margem.esquerda} y={altura - 6} className="an-eixo">mais antiga</text>
        <text x={largura - margem.direita} y={altura - 6} textAnchor="end" className="an-eixo">mais recente</text>
      </svg>
      {atual && (
        <div className="an-dica" style={{ left: `${(100 * x(foco)) / largura}%` }} role="status">
          <strong>{atual.campeao}</strong>
          <span>{atual.abates}/{atual.mortes}/{atual.assistencias} · KDA {atual.kda}</span>
          <span>{atual.vitoria === null ? "Sem resultado" : atual.vitoria ? "Vitória" : "Derrota"}{atual.data && ` · ${formatarData(atual.data)}`}</span>
        </div>
      )}
      <figcaption className="an-legenda">
        <span><i className="an-chave vitoria" /> Vitória</span>
        <span><i className="an-chave derrota" /> Derrota</span>
        <span><i className="an-chave neutro" /> Sem resultado</span>
      </figcaption>
    </figure>
  );
}

function Barras({ itens, rotulo, valor, formato = (v) => v }) {
  const maximo = Math.max(...itens.map(valor), 1);
  return (
    <ul className="an-barras">
      {itens.map((item) => (
        <li key={rotulo(item)}>
          <span className="an-barras-rotulo">{rotulo(item)}</span>
          <span className="an-barras-trilho">
            <span style={{ width: `${(100 * valor(item)) / maximo}%` }} />
          </span>
          <span className="an-barras-valor">{formato(valor(item))}</span>
        </li>
      ))}
    </ul>
  );
}

function PainelJogador({ id }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [tabela, setTabela] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    consultarAnaliseJogador(id, controller.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
      })
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, [id]);

  if (erro) return <p className="gs-erro" role="alert">{erro}</p>;
  if (!dados) return <p role="status">Calculando...</p>;

  const r = dados.resumo;

  if (r.partidas === 0) {
    return (
      <section className="gs-painel">
        <h2>{dados.jogador.nome}</h2>
        <p>
          Ainda não há partidas com estatísticas registradas. Os números aparecem quando o organizador lança o
          K/D/A das partidas dos campeonatos do ARENA.
        </p>
      </section>
    );
  }

  const tendencia =
    r.kdaAnterior === null ? null : r.kdaRecente > r.kdaAnterior ? "subindo" : r.kdaRecente < r.kdaAnterior ? "caindo" : "estável";

  return (
    <>
      <section className="gs-painel">
        <h2>
          <Link to={`/jogadores/${dados.jogador.id}`}>{dados.jogador.nome}</Link>
        </h2>
        <div className="gs-numeros">
          {[
            ["PARTIDAS", r.partidas],
            ["VITÓRIAS", `${r.vitorias} (${pct(r.vitorias, r.decididas)})`],
            ["KDA", r.kda],
            ["K / D / A", `${r.abates}/${r.mortes}/${r.assistencias}`],
            ["ÚLTIMAS 5", r.kdaRecente],
          ].map(([rotulo, valor]) => (
            <div key={rotulo} className="gs-numero">
              <span>{rotulo}</span>
              <strong>{valor}</strong>
            </div>
          ))}
        </div>
        {tendencia && (
          <p className="an-tendencia" data-tendencia={tendencia}>
            KDA das últimas 5 partidas ({r.kdaRecente}) {tendencia === "estável" ? "igual" : tendencia === "subindo" ? "acima" : "abaixo"} das
            anteriores ({r.kdaAnterior}).
          </p>
        )}
      </section>

      <section className="gs-painel">
        <div className="bl-editor-topo">
          <h2>Evolução do KDA</h2>
          <button type="button" className="lol-chip" aria-pressed={tabela} onClick={() => setTabela(!tabela)}>
            {tabela ? "Ver gráfico" : "Ver tabela"}
          </button>
        </div>
        {tabela ? (
          <div className="gs-tabela-envoltorio" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal">
            <table className="gs-tabela">
              <thead>
                <tr><th>#</th><th>Campeão</th><th>K/D/A</th><th>KDA</th><th>Resultado</th><th>Partida</th></tr>
              </thead>
              <tbody>
                {dados.evolucao.map((p, i) => (
                  <tr key={p.partidaId}>
                    <td>{i + 1}</td>
                    <td>{p.campeao}</td>
                    <td>{p.abates}/{p.mortes}/{p.assistencias}</td>
                    <td>{p.kda}</td>
                    <td>{p.vitoria === null ? "—" : p.vitoria ? "Vitória" : "Derrota"}</td>
                    <td><Link to={`/campeonatos/${p.campeonatoId}/partidas/${p.partidaId}`}>Rodada {p.rodada}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <GraficoKda pontos={dados.evolucao} />
        )}
      </section>

      <div className="an-duas">
        <section className="gs-painel">
          <h2>Campeões</h2>
          <ul className="gs-lista">
            {dados.porCampeao.map((c) => (
              <li key={c.id} className="gs-item">
                {c.imagem && <img className="gs-avatar" src={c.imagem} alt="" width="40" height="40" loading="lazy" />}
                <div className="gs-item-info">
                  <strong>{c.nome}</strong>
                  <small>
                    {c.partidas} partida(s) · {pct(c.vitorias, c.decididas)} de vitórias · {c.abates}/{c.mortes}/{c.assistencias} em média
                  </small>
                </div>
                <strong className="an-kda">KDA {c.kda}</strong>
              </li>
            ))}
          </ul>
        </section>

        <section className="gs-painel">
          <h2>Posições</h2>
          <p>Comparado com a média de todos os jogadores do ARENA na mesma posição.</p>
          <ul className="gs-lista">
            {dados.porPosicao.map((p) => (
              <li key={p.posicao} className="gs-item">
                <div className="gs-item-info">
                  <strong>{nomePosicao(p.posicao)} · {p.partidas} partida(s)</strong>
                  <small>
                    KDA {p.kda} (média {p.mediaPlataforma.kda}) · mortes por jogo {p.mortes} (média{" "}
                    {p.mediaPlataforma.mortes})
                  </small>
                </div>
                <span className="an-selo" data-acima={p.kda >= p.mediaPlataforma.kda}>
                  {p.kda >= p.mediaPlataforma.kda ? "▲ acima" : "▼ abaixo"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

export default function Analise() {
  const { id } = useParams();
  const { usuario } = useConta();
  const navigate = useNavigate();
  const [geral, setGeral] = useState(null);
  const [campeonato, setCampeonato] = useState("");
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    consultarAnalise(campeonato, controller.signal)
      .then(setGeral)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, [campeonato]);

  const jogadorId = id ?? (usuario ? String(usuario.id) : null);
  const drafts = geral?.drafts;

  return (
    <main className="conteudo">
      <div className="titulo-pagina">
        <p className="categoria">ANÁLISE DE DESEMPENHO</p>
        <h1>Seu jogo em números</h1>
        <p>Calculado só com as partidas e os Drafts registrados nos campeonatos do ARENA.</p>
      </div>

      {erro && <p className="gs-erro" role="alert">{erro}</p>}

      {geral && (
        <div className="gs-acoes an-filtros">
          <label className="gs-campo">
            <span>Jogador</span>
            <select value={jogadorId ?? ""} onChange={(e) => navigate(e.target.value ? `/analise/${e.target.value}` : "/analise")}>
              <option value="">{usuario ? "Eu" : "Escolha um jogador"}</option>
              {geral.jogadores.map((j) => (
                <option key={j.id} value={j.id}>{j.nome} ({j.partidas})</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {jogadorId ? (
        <PainelJogador key={jogadorId} id={jogadorId} />
      ) : (
        <p className="ch-intro">
          <Link to="/login">Entre</Link> para ver a sua análise, ou escolha um jogador na lista.
        </p>
      )}

      {drafts && (
        <section className="gs-painel">
          <div className="bl-editor-topo">
            <h2>Meta dos Drafts</h2>
            <select className="lol-select" aria-label="Campeonato" value={campeonato} onChange={(e) => setCampeonato(e.target.value)}>
              <option value="">Todos os campeonatos</option>
              {geral.campeonatos.map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </select>
          </div>

          {drafts.jogos === 0 ? (
            <p>Nenhum Draft concluído {campeonato ? "neste campeonato" : "ainda"}.</p>
          ) : (
            <>
              <p>
                {drafts.jogos} Draft(s) concluído(s). Lado azul venceu {drafts.lados.vitoriasAzul} e o vermelho{" "}
                {drafts.lados.vitoriasVermelho} de {drafts.lados.jogos} jogo(s) com resultado (
                {pct(drafts.lados.vitoriasAzul, drafts.lados.jogos)} azul).
              </p>
              <h3>Presença (picks + bans por jogo)</h3>
              <Barras
                itens={drafts.campeoes.slice(0, 12)}
                rotulo={(c) => c.nome}
                valor={(c) => Number(c.presenca)}
                formato={(v) => `${v}%`}
              />
              <div className="gs-tabela-envoltorio" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal">
                <table className="gs-tabela">
                  <thead>
                    <tr><th>Campeão</th><th>Picks</th><th>Bans</th><th>Vitórias com pick</th><th>Presença</th></tr>
                  </thead>
                  <tbody>
                    {drafts.campeoes.map((c) => (
                      <tr key={c.id}>
                        <td>{c.nome}</td>
                        <td>{c.picks}</td>
                        <td>{c.bans}</td>
                        <td>{c.picks ? `${c.vitorias} (${pct(c.vitorias, c.picks)})` : "—"}</td>
                        <td>{c.presenca}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}
