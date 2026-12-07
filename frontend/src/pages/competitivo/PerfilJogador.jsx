import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { mensagemErro } from "../../services/api";
import { POSICOES } from "../../services/CampeoesService";
import { consultarJogador } from "../../services/JogadoresService";
import CartaoScore from "../../components/competitivo/CartaoScore";
import Compartilhar from "../../components/ui/Compartilhar";
import "../../styles/GestaoArena.css";

const NOME_POSICAO = Object.fromEntries(POSICOES.map((p) => [p.codigo, p.nome]));

export default function PerfilJogador() {
  const { id } = useParams();
  const [jogador, setJogador] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    consultarJogador(id, controller.signal)
      .then((dados) => {
        setJogador(dados);
        setErro("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, [id]);

  if (erro) {
    return (
      <main className="conteudo">
        <p className="mensagem-erro" role="alert">{erro}</p>
      </main>
    );
  }

  if (!jogador) {
    return (
      <main className="conteudo">
        <p role="status">Carregando perfil...</p>
      </main>
    );
  }

  const r = jogador.resumo;
  const kda = ((r.abates + r.assistencias) / Math.max(r.mortes, 1)).toFixed(2);
  const iniciais = jogador.nome.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

  return (
    <main className="conteudo">
      <div className="gs-perfil-topo">
        <span className="gs-avatar">
          {jogador.foto ? <img src={jogador.foto} alt="" /> : iniciais}
        </span>

        <div className="titulo-pagina">
          <p className="categoria">JOGADOR ARENA</p>
          <h1>{jogador.nome}</h1>
          <p>
            {jogador.riotId ? `Riot ID: ${jogador.riotId}` : "Riot ID não informado"}
          </p>
          <Compartilhar titulo={jogador.nome} texto={`Perfil de ${jogador.nome} no ARENA`} />
        </div>
      </div>

      {jogador.bio && <p style={{ color: "#b5b7c5", maxWidth: 760 }}>{jogador.bio}</p>}

      <div className="gs-numeros">
        <div className="gs-numero"><span>PARTIDAS</span><strong>{r.partidas}</strong></div>
        <div className="gs-numero"><span>VITÓRIAS</span><strong>{r.vitorias}</strong></div>
        <div className="gs-numero"><span>K / D / A</span><strong>{r.abates}/{r.mortes}/{r.assistencias}</strong></div>
        <div className="gs-numero"><span>KDA</span><strong>{r.partidas ? kda : "—"}</strong></div>
      </div>

      <CartaoScore tipo="jogadores" id={id} />

      <div className="gs-grade-2 gs-secao">
        <section>
          <h2>Times</h2>
          {jogador.equipes.length === 0 ? (
            <p className="estado-vazio">Não participa de nenhum time.</p>
          ) : (
            <ul className="gs-lista">
              {jogador.equipes.map((e) => (
                <li key={e.id} className="gs-item">
                  <div className="gs-item-info">
                    <strong><Link to={`/equipes/${e.id}`}>[{e.sigla}] {e.nome}</Link></strong>
                    <small>
                      {e.posicao ? NOME_POSICAO[e.posicao] : "Reserva"}
                      {e.capitao ? " · Capitão" : ""}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2>Campeões mais jogados</h2>
          {jogador.campeoes.length === 0 ? (
            <p className="estado-vazio">Sem estatísticas registradas.</p>
          ) : (
            <ul className="gs-lista">
              {jogador.campeoes.map((c) => (
                <li key={c.campeaoId} className="gs-item">
                  <div className="gs-item-info" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {c.imagem && <img src={c.imagem} alt="" width="36" height="36" style={{ borderRadius: 6 }} />}
                    <strong>{c.nome}</strong>
                  </div>
                  <small>{c.partidas} partida(s) · {c.vitorias} vitória(s)</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="gs-secao">
        <h2>Histórico de partidas</h2>
        {jogador.historico.length === 0 ? (
          <p className="estado-vazio">Nenhuma partida com estatísticas registradas.</p>
        ) : (
          <div className="gs-tabela-envoltorio" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal">
            <table className="gs-tabela">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Campeonato</th>
                  <th>Time</th>
                  <th>Campeão</th>
                  <th>Lane</th>
                  <th className="numero">K/D/A</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {jogador.historico.map((h) => (
                  <tr key={h.partidaId}>
                    <td>{h.inicioEm ? new Date(h.inicioEm).toLocaleDateString("pt-BR") : "—"}</td>
                    <td>
                      <Link to={`/campeonatos/${h.campeonatoId}/partidas/${h.partidaId}`}>{h.campeonato}</Link>
                    </td>
                    <td>{h.equipe.sigla}</td>
                    <td>
                      {h.imagem && <img src={h.imagem} alt="" />}
                      {h.campeaoNome}
                    </td>
                    <td>{NOME_POSICAO[h.lane] ?? h.lane}</td>
                    <td className="numero">{h.abates}/{h.mortes}/{h.assistencias}</td>
                    <td>
                      <span className={`gs-resultado ${h.vitoria ? "vitoria" : "derrota"}`}>
                        {h.vitoria ? "Vitória" : "Derrota"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {jogador.campeonatos.length > 0 && (
        <section className="gs-secao">
          <h2>Campeonatos</h2>
          <ul className="gs-lista">
            {jogador.campeonatos.map((c) => (
              <li key={c.id} className="gs-item">
                <strong><Link to={`/campeonatos/${c.id}`}>{c.nome}</Link></strong>
                <small>{c.status}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
