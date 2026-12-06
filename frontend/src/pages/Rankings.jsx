import { useEffect, useState } from "react";
import { Link } from "react-router";
import { mensagemErro } from "../services/api";
import { consultarRankings } from "../services/JogadoresService";
import "../GestaoArena.css";

// Rankings calculados a partir dos resultados, estatísticas e Drafts reais.
export default function Rankings() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    consultarRankings(controller.signal)
      .then(setDados)
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, []);

  return (
    <main className="conteudo">
      <div className="titulo-pagina">
        <p className="categoria">RANKINGS &amp; STATS</p>
        <h1>Rankings do ARENA</h1>
        <p>Calculados a partir das partidas finalizadas, das estatísticas e dos Drafts registrados.</p>
      </div>

      {erro && <p className="mensagem-erro" role="alert">{erro}</p>}
      {!dados && !erro && <p role="status">Carregando rankings...</p>}

      {dados && (
        <>
          <section className="gs-secao">
            <h2>Equipes</h2>
            {dados.equipes.length === 0 ? (
              <p className="estado-vazio">Ainda não há partidas finalizadas.</p>
            ) : (
              <div className="gs-tabela-envoltorio">
                <table className="gs-tabela">
                  <thead>
                    <tr>
                      <th className="numero">#</th>
                      <th>Equipe</th>
                      <th className="numero">Partidas</th>
                      <th className="numero">Vitórias</th>
                      <th className="numero">Derrotas</th>
                      <th className="numero">Aproveitamento</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.equipes.map((e, i) => (
                      <tr key={e.id}>
                        <td className="numero">{i + 1}</td>
                        <td><Link to={`/equipes/${e.id}`}>[{e.sigla}] {e.nome}</Link></td>
                        <td className="numero">{e.partidas}</td>
                        <td className="numero">{e.vitorias}</td>
                        <td className="numero">{e.derrotas}</td>
                        <td className="numero">{Math.round((e.vitorias / Math.max(e.partidas, 1)) * 100)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="gs-grade-2 gs-secao">
            <section>
              <h2>Jogadores por KDA</h2>
              {dados.jogadores.length === 0 ? (
                <p className="estado-vazio">Nenhuma estatística registrada.</p>
              ) : (
                <div className="gs-tabela-envoltorio">
                  <table className="gs-tabela">
                    <thead>
                      <tr>
                        <th>Jogador</th>
                        <th className="numero">Partidas</th>
                        <th className="numero">K/D/A</th>
                        <th className="numero">KDA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dados.jogadores.map((j) => (
                        <tr key={j.id}>
                          <td><Link to={`/jogadores/${j.id}`}>{j.nome}</Link></td>
                          <td className="numero">{j.partidas}</td>
                          <td className="numero">{j.abates}/{j.mortes}/{j.assistencias}</td>
                          <td className="numero">{Number(j.kda).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section>
              <h2>Campeões mais disputados nos Drafts</h2>
              {dados.campeoesDraft.length === 0 ? (
                <p className="estado-vazio">Nenhum Draft registrado.</p>
              ) : (
                <div className="gs-tabela-envoltorio">
                  <table className="gs-tabela">
                    <thead>
                      <tr>
                        <th>Campeão</th>
                        <th className="numero">Picks</th>
                        <th className="numero">Bans</th>
                        <th className="numero">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dados.campeoesDraft.map((c) => (
                        <tr key={c.campeaoId}>
                          <td><img src={c.imagem} alt="" />{c.nome}</td>
                          <td className="numero">{c.picks}</td>
                          <td className="numero">{c.bans}</td>
                          <td className="numero">{c.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
