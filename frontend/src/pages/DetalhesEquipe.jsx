import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { buscarEquipe } from "../services/EquipesService";
import {
  consultarCandidaturas,
  candidatar,
  responderCandidatura,
} from "../services/CandidaturasService";
import { useConta } from "../context/ContaContext";
import EquipeCompetitivo from "../components/EquipeCompetitivo";

export default function DetalhesEquipe() {
  const { id } = useParams();

  return <PaginaEquipe key={id} id={id} />;
}

function PaginaEquipe({ id }) {
  const {
    usuario,
    setUsuario,
    carregando: carregandoConta,
    erroSessao,
  } = useConta();

  const [equipe, setEquipe] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function carregarEquipe() {
      setCarregando(true);
      setErro("");

      try {
        const dados = await buscarEquipe(id, controller.signal);

        if (!controller.signal.aborted) {
          setEquipe(dados);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setErro(
            error instanceof TypeError
              ? "Não foi possível conectar à API. Confira se o backend está rodando."
              : error.message
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregando(false);
        }
      }
    }

    carregarEquipe();

    return () => controller.abort();
  }, [id, tentativa]);

  return (
    <main className="conteudo pagina-detalhes-equipe">
      <Link
        to="/equipes"
        className="botao-secundario botao-voltar"
      >
        ← Voltar aos times
      </Link>

      {carregando && <p role="status">Carregando time...</p>}

      {erro && (
        <div className="equipes-erro">
          <p className="mensagem-erro" role="alert">
            {erro}
          </p>

          <button
            type="button"
            className="botao-secundario"
            onClick={() => setTentativa((valor) => valor + 1)}
          >
            Tentar novamente
          </button>
        </div>
      )}

      {!erro && equipe && (
        <>
          <div className="equipe-apresentacao">
            <span className="equipe-sigla">{equipe.sigla}</span>

            <div className="titulo-pagina">
              <p className="categoria">TIME ARENA</p>
              <h1>{equipe.nome}</h1>
              <p>Capitão: {equipe.capitaoNome}</p>
            </div>
          </div>

          {usuario?.id === equipe.capitaoId && (
            <p className="equipe-aviso-capitao">
              Você é o capitão deste time.
            </p>
          )}

          {carregandoConta ? (
            <p role="status">Verificando sua sessão...</p>
          ) : erroSessao ? (
            <p className="mensagem-erro" role="alert">
              {erroSessao}
            </p>
          ) : usuario ? (
            <PainelCandidaturas
              key={usuario.id}
              equipeId={id}
              aoExpirar={() => setUsuario(null)}
              aoAtualizarEquipe={() =>
                setTentativa((valor) => valor + 1)
              }
            />
          ) : (
            <section className="painel-candidaturas">
              <h2>Quer fazer parte deste time?</h2>
              <p>Entre na sua conta para enviar uma candidatura.</p>

              <Link
                to="/login"
                className="botao-primario"
              >
                Entrar para se candidatar
              </Link>
            </section>
          )}

          <section
            className="painel-detalhes"
            aria-labelledby="titulo-integrantes"
          >
            <h2 id="titulo-integrantes">
              Integrantes ({equipe.quantidadeIntegrantes})
            </h2>

            {equipe.integrantes.length === 0 ? (
              <p className="estado-vazio">
                Este time ainda não possui integrantes.
              </p>
            ) : (
              <ul className="lista-integrantes">
                {equipe.integrantes.map((integrante) => (
                  <li
                    className="integrante-item"
                    key={integrante.id}
                  >
                    <div className="integrante-identidade">
                      <span
                        className="integrante-avatar"
                        aria-hidden="true"
                      >
                        {integrante.nome
                          .trim()
                          .slice(0, 1)
                          .toUpperCase()}
                      </span>

                      <span className="integrante-nome">
                        <Link to={`/jogadores/${integrante.id}`}>{integrante.nome}</Link>

                        {usuario?.id === integrante.id && (
                          <span className="integrante-voce">
                            {" "}(você)
                          </span>
                        )}
                      </span>
                    </div>

                    <span
                      className={
                        integrante.capitao
                          ? "integrante-funcao capitao"
                          : "integrante-funcao"
                      }
                    >
                      {integrante.capitao ? "Capitão" : "Integrante"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <EquipeCompetitivo
            equipe={{ ...equipe, id: Number(id) }}
            usuario={usuario}
            onAlterado={() => setTentativa((valor) => valor + 1)}
          />
        </>
      )}
    </main>
  );
}

function PainelCandidaturas({
  equipeId,
  aoExpirar,
  aoAtualizarEquipe,
}) {
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [erroAcao, setErroAcao] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const bloqueado = useRef(false);
  const ativo = useRef(false);

  useEffect(() => {
    ativo.current = true;

    return () => {
      ativo.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function carregar() {
      setCarregando(true);
      setErro("");

      try {
        const resultado = await consultarCandidaturas(
          equipeId,
          controller.signal
        );

        if (!controller.signal.aborted) {
          setDados(resultado);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setErro(
            error instanceof TypeError
              ? "Não foi possível carregar as candidaturas. Verifique sua conexão."
              : error.message
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregando(false);
        }
      }
    }

    carregar();

    return () => controller.abort();
  }, [equipeId, tentativa]);

  async function executar(acao, textoSucesso) {
    if (bloqueado.current) return;

    bloqueado.current = true;
    setSalvando(true);
    setErroAcao("");
    setMensagem("");

    try {
      await acao();

      if (!ativo.current) return;

      setMensagem(textoSucesso);
      setTentativa((valor) => valor + 1);
      aoAtualizarEquipe();
    } catch (error) {
      if (!ativo.current) return;

      if (error.status === 401) {
        aoExpirar();
        return;
      }

      setErroAcao(
        error instanceof TypeError
          ? "Não foi possível confirmar a operação. Atualize para conferir o resultado."
          : error.message
      );

      setTentativa((valor) => valor + 1);
    } finally {
      bloqueado.current = false;

      if (ativo.current) {
        setSalvando(false);
      }
    }
  }

  return (
    <section
      className="painel-candidaturas"
      aria-label="Candidaturas ao time"
      aria-busy={carregando || salvando}
    >
      <div className="candidaturas-cabecalho">
        <h2>
          {dados?.capitao
            ? "Candidaturas ao time"
            : "Participar do time"}
        </h2>

        <button
          type="button"
          className="botao-secundario"
          disabled={carregando || salvando}
          onClick={() => setTentativa((valor) => valor + 1)}
        >
          Atualizar
        </button>
      </div>

      {mensagem && (
        <p className="candidatura-sucesso" role="status">
          {mensagem}
        </p>
      )}

      {erroAcao && (
        <p className="mensagem-erro" role="alert">
          {erroAcao}
        </p>
      )}

      {carregando && (
        <p role="status">Carregando candidaturas...</p>
      )}

      {erro && (
        <p className="mensagem-erro" role="alert">
          {erro}
        </p>
      )}

      {!carregando && !erro && dados && (
        <>
          {dados.capitao ? (
            dados.candidaturas.length === 0 ? (
              <p>Nenhuma candidatura pendente.</p>
            ) : (
              <ul className="lista-candidaturas">
                {dados.candidaturas.map((candidatura) => (
                  <li
                    key={candidatura.usuarioId}
                    className="candidatura-item"
                  >
                    <span>{candidatura.nome}</span>

                    <div className="candidatura-acoes">
                      <button
                        type="button"
                        className="botao-primario"
                        disabled={salvando}
                        aria-label={"Aceitar " + candidatura.nome}
                        onClick={() =>
                          executar(
                            () =>
                              responderCandidatura(
                                equipeId,
                                candidatura.usuarioId,
                                "aceitar"
                              ),
                            "Jogador aceito no time."
                          )
                        }
                      >
                        Aceitar
                      </button>

                      <button
                        type="button"
                        className="botao-secundario"
                        disabled={salvando}
                        aria-label={"Recusar " + candidatura.nome}
                        onClick={() =>
                          executar(
                            () =>
                              responderCandidatura(
                                equipeId,
                                candidatura.usuarioId,
                                "recusar"
                              ),
                            "Candidatura recusada."
                          )
                        }
                      >
                        Recusar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : dados.integrante ? (
            <p>Você já faz parte deste time.</p>
          ) : dados.minhaCandidatura === "pendente" ? (
            <p role="status">
              Candidatura pendente. Aguarde a resposta do capitão.
            </p>
          ) : dados.minhaCandidatura === "recusada" ? (
            <p>Sua candidatura foi recusada pelo capitão.</p>
          ) : dados.minhaCandidatura === "aceita" ? (
            <p>Sua candidatura foi aceita.</p>
          ) : (
            <>
              <p>
                Envie sua candidatura para o capitão avaliar.
                Você entrará no time após a aprovação.
              </p>

              <button
                type="button"
                className="botao-primario"
                disabled={salvando}
                onClick={() =>
                  executar(
                    () => candidatar(equipeId),
                    "Candidatura enviada! Aguarde a resposta do capitão."
                  )
                }
              >
                {salvando
                  ? "Enviando..."
                  : "Candidatar-se ao time"}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}