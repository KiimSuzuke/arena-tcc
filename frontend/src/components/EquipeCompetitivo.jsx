import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { mensagemErro } from "../services/api";
import { POSICOES } from "../services/CampeoesService";
import {
  consultarPerfilEquipe,
  editarEquipe,
  excluirEquipe,
  removerIntegrante,
  sairDaEquipe,
  salvarPosicoesElenco,
  transferirCapitao,
} from "../services/GestaoService";
import "../GestaoArena.css";

const NOME_POSICAO = Object.fromEntries(POSICOES.map((p) => [p.codigo, p.nome]));

// Perfil competitivo do time (elenco com posições, resultados e campeonatos)
// e, para o capitão, a gestão do time.
export default function EquipeCompetitivo({ equipe, usuario, onAlterado }) {
  const [perfil, setPerfil] = useState(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(
    async (signal) => {
      try {
        setPerfil(await consultarPerfilEquipe(equipe.id, signal));
        setErro("");
      } catch (error) {
        if (!signal?.aborted) setErro(mensagemErro(error));
      }
    },
    [equipe.id]
  );

  useEffect(() => {
    const controller = new AbortController();

    consultarPerfilEquipe(equipe.id, controller.signal)
      .then((dados) => {
        setPerfil(dados);
        setErro("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, [equipe.id, equipe.quantidadeIntegrantes, equipe.capitaoId]);

  if (erro) return <p className="gs-erro">{erro}</p>;
  if (!perfil) return null;

  const capitao = usuario?.id === equipe.capitaoId;
  const integrante = perfil.integrantes.some((i) => i.usuarioId === usuario?.id);

  async function atualizado() {
    await carregar();
    onAlterado?.();
  }

  return (
    <>
      <section className="gs-secao" aria-labelledby="titulo-elenco">
        <h2 id="titulo-elenco">Elenco titular</h2>

        <div className="gs-tabela-envoltorio">
          <table className="gs-tabela">
            <thead>
              <tr>
                <th>Posição</th>
                <th>Jogador</th>
                <th>Função</th>
              </tr>
            </thead>
            <tbody>
              {perfil.integrantes.map((membro) => (
                <tr key={membro.usuarioId}>
                  <td>{membro.posicao ? NOME_POSICAO[membro.posicao] : "Reserva"}</td>
                  <td>
                    <Link to={`/jogadores/${membro.usuarioId}`}>{membro.nome}</Link>
                  </td>
                  <td>{membro.capitao ? "Capitão" : "Integrante"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="gs-secao" aria-labelledby="titulo-competitivo">
        <h2 id="titulo-competitivo">Histórico competitivo</h2>

        <div className="gs-numeros">
          <div className="gs-numero"><span>PARTIDAS</span><strong>{perfil.resumo.partidas}</strong></div>
          <div className="gs-numero"><span>VITÓRIAS</span><strong>{perfil.resumo.vitorias}</strong></div>
          <div className="gs-numero"><span>DERROTAS</span><strong>{perfil.resumo.derrotas}</strong></div>
          <div className="gs-numero"><span>CAMPEONATOS</span><strong>{perfil.campeonatos.length}</strong></div>
        </div>

        {perfil.historico.length === 0 ? (
          <p className="estado-vazio" style={{ marginTop: 16 }}>Nenhuma partida registrada.</p>
        ) : (
          <div className="gs-tabela-envoltorio" style={{ marginTop: 16 }}>
            <table className="gs-tabela">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Campeonato</th>
                  <th>Adversário</th>
                  <th>Série</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {perfil.historico.map((p) => (
                  <tr key={p.partidaId}>
                    <td>{p.inicioEm ? new Date(p.inicioEm).toLocaleDateString("pt-BR") : "—"}</td>
                    <td>{p.campeonato}</td>
                    <td>
                      <Link to={`/campeonatos/${p.campeonatoId}/partidas/${p.partidaId}`}>
                        [{p.adversario.sigla}] {p.adversario.nome}
                      </Link>
                    </td>
                    <td>{p.formatoSerie}</td>
                    <td>
                      {p.resultado ? (
                        <span className={`gs-resultado ${p.resultado}`}>
                          {p.resultado === "vitoria" ? "Vitória" : "Derrota"}
                        </span>
                      ) : (
                        "Agendada"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p style={{ marginTop: 12 }}>
          <Link to={`/drafts?equipeId=${equipe.id}`} className="botao-secundario">
            Drafts deste time
          </Link>
        </p>
      </section>

      {capitao && (
        <GestaoEquipe
          key={perfil.integrantes.map((m) => m.usuarioId).join("-")}
          equipe={equipe}
          perfil={perfil}
          onAlterado={atualizado}
        />
      )}

      {!capitao && integrante && <SairDoTime equipe={equipe} onAlterado={atualizado} />}
    </>
  );
}

function useEnvio() {
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  async function enviar(acao, aoConcluir) {
    setOcupado(true);
    setMensagem("");
    setErro("");

    try {
      const resposta = await acao();
      setMensagem(resposta?.mensagem ?? "Alterações salvas.");
      await aoConcluir?.();
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setOcupado(false);
    }
  }

  return { ocupado, mensagem, erro, enviar };
}

function GestaoEquipe({ equipe, perfil, onAlterado }) {
  const navigate = useNavigate();
  const { ocupado, mensagem, erro, enviar } = useEnvio();
  const [dados, setDados] = useState({ nome: equipe.nome, sigla: equipe.sigla });
  const [confirmacao, setConfirmacao] = useState("");
  const [posicoes, setPosicoes] = useState(() =>
    Object.fromEntries(perfil.integrantes.map((m) => [m.usuarioId, m.posicao ?? ""]))
  );

  const usadas = Object.values(posicoes).filter(Boolean);
  const repetida = usadas.length !== new Set(usadas).size;

  return (
    <section className="gs-painel" aria-labelledby="gs-equipe-titulo">
      <h2 id="gs-equipe-titulo">Gestão do time</h2>
      <p>Somente o capitão vê este painel.</p>

      {mensagem && <p className="gs-mensagem" role="status">{mensagem}</p>}
      {erro && <p className="gs-erro" role="alert">{erro}</p>}

      <h3>Posições do elenco</h3>
      <p style={{ color: "#b5b7c5", marginTop: 0 }}>
        As posições preenchem automaticamente os jogadores no Draft. Cada posição tem um titular.
      </p>

      <ul className="gs-lista">
        {perfil.integrantes.map((membro) => (
          <li key={membro.usuarioId} className="gs-item">
            <div className="gs-item-info">
              <strong>{membro.nome}</strong>
              <small>{membro.capitao ? "Capitão" : "Integrante"}</small>
            </div>

            <div className="gs-acoes" style={{ gridColumn: "auto" }}>
              <select
                className="lol-select"
                aria-label={`Posição de ${membro.nome}`}
                value={posicoes[membro.usuarioId] ?? ""}
                onChange={(e) => setPosicoes({ ...posicoes, [membro.usuarioId]: e.target.value })}
              >
                <option value="">Reserva</option>
                {POSICOES.map((p) => (
                  <option key={p.codigo} value={p.codigo}>{p.nome}</option>
                ))}
              </select>

              {!membro.capitao && (
                <>
                  <button
                    type="button"
                    className="botao-secundario"
                    disabled={ocupado}
                    onClick={() => {
                      if (window.confirm(`Transferir a capitania para ${membro.nome}? Você deixará de gerenciar o time.`)) {
                        enviar(() => transferirCapitao(equipe.id, membro.usuarioId), onAlterado);
                      }
                    }}
                  >
                    Tornar capitão
                  </button>
                  <button
                    type="button"
                    className="botao-secundario"
                    disabled={ocupado}
                    onClick={() => {
                      if (window.confirm(`Remover ${membro.nome} do time?`)) {
                        enviar(() => removerIntegrante(equipe.id, membro.usuarioId), onAlterado);
                      }
                    }}
                  >
                    Remover
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      <div className="gs-acoes" style={{ marginTop: 12 }}>
        <button
          type="button"
          className="botao-primario"
          disabled={ocupado || repetida}
          onClick={() =>
            enviar(
              () =>
                salvarPosicoesElenco(
                  equipe.id,
                  Object.entries(posicoes).map(([usuarioId, posicao]) => ({
                    usuarioId: Number(usuarioId),
                    posicao: posicao || null,
                  }))
                ),
              onAlterado
            )
          }
        >
          Salvar posições
        </button>
        {repetida && <small style={{ color: "#ffb3bf" }}>Há posições repetidas.</small>}
      </div>

      <h3 style={{ marginTop: 28 }}>Dados do time</h3>
      <form
        className="gs-formulario"
        onSubmit={(evento) => {
          evento.preventDefault();
          enviar(() => editarEquipe(equipe.id, dados), onAlterado);
        }}
      >
        <div className="gs-campo">
          <label htmlFor="gs-eq-nome">Nome</label>
          <input id="gs-eq-nome" value={dados.nome} minLength={3} maxLength={80} required onChange={(e) => setDados({ ...dados, nome: e.target.value })} />
        </div>
        <div className="gs-campo">
          <label htmlFor="gs-eq-sigla">Sigla</label>
          <input id="gs-eq-sigla" value={dados.sigla} minLength={2} maxLength={5} required onChange={(e) => setDados({ ...dados, sigla: e.target.value.toUpperCase() })} />
        </div>
        <div className="gs-acoes">
          <button type="submit" className="botao-primario" disabled={ocupado}>Salvar dados</button>
        </div>
      </form>

      <div className="gs-perigo">
        <h3>Excluir time</h3>
        <p>
          Só é possível excluir times sem inscrições, partidas ou estatísticas.
          Digite o nome do time para confirmar.
        </p>
        <div className="gs-acoes">
          <input
            className="lol-select"
            aria-label="Nome do time para confirmar"
            placeholder={equipe.nome}
            value={confirmacao}
            onChange={(e) => setConfirmacao(e.target.value)}
          />
          <button
            type="button"
            className="botao-perigo"
            disabled={ocupado || confirmacao !== equipe.nome}
            onClick={() => enviar(() => excluirEquipe(equipe.id, confirmacao), () => navigate("/equipes"))}
          >
            Excluir time
          </button>
        </div>
      </div>
    </section>
  );
}

function SairDoTime({ equipe, onAlterado }) {
  const { ocupado, erro, enviar } = useEnvio();

  return (
    <section className="gs-secao">
      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      <button
        type="button"
        className="botao-secundario"
        disabled={ocupado}
        onClick={() => {
          if (window.confirm(`Sair do time ${equipe.nome}?`)) {
            enviar(() => sairDaEquipe(equipe.id), onAlterado);
          }
        }}
      >
        Sair do time
      </button>
    </section>
  );
}
