import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { mensagemErro } from "../services/api";
import { listarCampeoesArena, POSICOES } from "../services/CampeoesService";
import { consultarRankings } from "../services/JogadoresService";
import "../GestaoArena.css";
import "../PlataformaArena.css";

const nomePosicao = (codigo) => POSICOES.find((p) => p.codigo === codigo)?.nome ?? codigo ?? "—";
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);

function Iniciais({ nome }) {
  const texto = nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  return <span className="rk-avatar" aria-hidden="true">{texto}</span>;
}

// Pódio dos três primeiros (2º, 1º, 3º, como num pódio de verdade).
function Podio({ itens, render }) {
  const ordem = [itens[1], itens[0], itens[2]].filter(Boolean);
  return (
    <ol className="rk-podio">
      {ordem.map((item) => {
        const lugar = itens.indexOf(item) + 1;
        return (
          <li key={lugar} className={`rk-lugar rk-lugar-${lugar}`}>
            <span className="rk-medalha">{lugar}º</span>
            {render(item)}
          </li>
        );
      })}
    </ol>
  );
}

// Rankings calculados a partir dos resultados, estatísticas e Drafts reais.
export default function Rankings() {
  const [dados, setDados] = useState(null);
  const [faixa, setFaixa] = useState([]);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState("jogadores");
  const [busca, setBusca] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    consultarRankings(controller.signal)
      .then(setDados)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));

    // Faixa decorativa com campeões do catálogo.
    listarCampeoesArena(controller.signal)
      .then((r) => setFaixa(r.campeoes.slice(0, 160).filter((_, i) => i % 13 === 0).slice(0, 12)))
      .catch(() => null);

    return () => controller.abort();
  }, []);

  const jogadores = useMemo(
    () => (dados?.jogadores ?? []).filter((j) => j.nome.toLowerCase().includes(busca.trim().toLowerCase())),
    [dados, busca]
  );

  const equipes = useMemo(
    () => (dados?.equipes ?? []).filter((e) => `${e.nome} ${e.sigla}`.toLowerCase().includes(busca.trim().toLowerCase())),
    [dados, busca]
  );

  return (
    <main className="rk-pagina">
      {faixa.length > 0 && (
        <div className="rk-faixa" aria-hidden="true">
          {faixa.map((c) => <img key={c.id} src={c.imagem} alt="" />)}
        </div>
      )}

      <header className="rk-topo">
        <span className="rk-icone" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 21V11M12 21V4M16 21v-7M4 21h16" />
          </svg>
        </span>
        <h1>Rankings &amp; Estatísticas</h1>
        <p>Calculados com as partidas finalizadas, as estatísticas e os Drafts dos campeonatos do ARENA.</p>
      </header>

      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {!dados && !erro && <p role="status" className="rk-carregando">Carregando rankings...</p>}

      {dados && (
        <>
          <div className="rk-controles">
            <div className="rk-abas" role="tablist">
              {[
                ["jogadores", "Jogadores"],
                ["equipes", "Equipes"],
                ["campeoes", "Campeões"],
              ].map(([id, rotulo]) => (
                <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)}>
                  {rotulo}
                </button>
              ))}
            </div>
            {aba !== "campeoes" && (
              <input
                type="search"
                className="rk-busca"
                placeholder={aba === "jogadores" ? "Buscar jogador" : "Buscar equipe"}
                aria-label="Buscar"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            )}
          </div>

          {aba === "jogadores" && (
            jogadores.length === 0 ? (
              <p className="rk-vazio">Nenhuma estatística registrada ainda.</p>
            ) : (
              <>
                {!busca && jogadores.length >= 3 && (
                  <Podio
                    itens={jogadores.slice(0, 3)}
                    render={(j) => (
                      <Link to={`/jogadores/${j.id}`} className="rk-podio-card">
                        {j.principal ? <img src={j.principal.imagem} alt="" /> : <Iniciais nome={j.nome} />}
                        <strong>{j.nome}</strong>
                        <span>{j.equipe ? `[${j.equipe.sigla}] ` : ""}{nomePosicao(j.lane)}</span>
                        <em>KDA {Number(j.kda).toFixed(2)}</em>
                      </Link>
                    )}
                  />
                )}

                <div className="rk-tabela-envoltorio">
                  <table className="rk-tabela">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Jogador</th>
                        <th>Posição</th>
                        <th>Main</th>
                        <th className="numero">Partidas</th>
                        <th className="numero">Win rate</th>
                        <th className="numero">K / D / A</th>
                        <th className="numero">KDA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jogadores.map((j) => {
                        const posicao = dados.jogadores.indexOf(j) + 1;
                        const wr = pct(j.vitorias, j.decididas);
                        return (
                          <tr key={j.id}>
                            <td><span className="rk-posicao" data-top={posicao <= 3}>{posicao}</span></td>
                            <td>
                              <Link to={`/jogadores/${j.id}`} className="rk-jogador">
                                <Iniciais nome={j.nome} />
                                <span>
                                  <strong>{j.nome}</strong>
                                  {j.equipe && <small>[{j.equipe.sigla}] {j.equipe.nome}</small>}
                                </span>
                              </Link>
                            </td>
                            <td>{nomePosicao(j.lane)}</td>
                            <td>{j.principal && <img className="rk-main" src={j.principal.imagem} alt={j.principal.nome} title={j.principal.nome} />}</td>
                            <td className="numero">{j.partidas}</td>
                            <td className="numero">
                              <span className="rk-wr" data-alto={wr >= 50}>{j.decididas ? `${wr}%` : "—"}</span>
                            </td>
                            <td className="numero">{j.abates} / {j.mortes} / {j.assistencias}</td>
                            <td className="numero"><strong>{Number(j.kda).toFixed(2)}</strong></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )
          )}

          {aba === "equipes" && (
            equipes.length === 0 ? (
              <p className="rk-vazio">Ainda não há partidas finalizadas.</p>
            ) : (
              <>
                {!busca && equipes.length >= 3 && (
                  <Podio
                    itens={equipes.slice(0, 3)}
                    render={(e) => (
                      <Link to={`/equipes/${e.id}`} className="rk-podio-card">
                        <span className="rk-avatar rk-sigla">{e.sigla}</span>
                        <strong>{e.nome}</strong>
                        <span>{e.vitorias}V · {e.derrotas}D</span>
                        <em>{pct(e.vitorias, e.partidas)}% de vitórias</em>
                      </Link>
                    )}
                  />
                )}
                <div className="rk-tabela-envoltorio">
                  <table className="rk-tabela">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Equipe</th>
                        <th className="numero">Partidas</th>
                        <th className="numero">Vitórias</th>
                        <th className="numero">Derrotas</th>
                        <th className="numero">Win rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {equipes.map((e) => {
                        const posicao = dados.equipes.indexOf(e) + 1;
                        const wr = pct(e.vitorias, e.partidas);
                        return (
                          <tr key={e.id}>
                            <td><span className="rk-posicao" data-top={posicao <= 3}>{posicao}</span></td>
                            <td>
                              <Link to={`/equipes/${e.id}`} className="rk-jogador">
                                <span className="rk-avatar rk-sigla">{e.sigla}</span>
                                <strong>{e.nome}</strong>
                              </Link>
                            </td>
                            <td className="numero">{e.partidas}</td>
                            <td className="numero">{e.vitorias}</td>
                            <td className="numero">{e.derrotas}</td>
                            <td className="numero"><span className="rk-wr" data-alto={wr >= 50}>{wr}%</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )
          )}

          {aba === "campeoes" && (
            dados.campeoesDraft.length === 0 ? (
              <p className="rk-vazio">Nenhum Draft registrado.</p>
            ) : (
              <div className="rk-tabela-envoltorio">
                <table className="rk-tabela">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Campeão</th>
                      <th className="numero">Picks</th>
                      <th className="numero">Bans</th>
                      <th className="numero">Presença</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.campeoesDraft.map((c, i) => (
                      <tr key={c.campeaoId}>
                        <td><span className="rk-posicao" data-top={i < 3}>{i + 1}</span></td>
                        <td>
                          <span className="rk-jogador">
                            <img className="rk-main" src={c.imagem} alt="" />
                            <strong>{c.nome}</strong>
                          </span>
                        </td>
                        <td className="numero">{c.picks}</td>
                        <td className="numero">{c.bans}</td>
                        <td className="numero">{c.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          <p className="rk-rodape">
            Quer ver a sua evolução? Abra a <Link to="/analise">Análise de Desempenho</Link>.
          </p>
        </>
      )}
    </main>
  );
}
