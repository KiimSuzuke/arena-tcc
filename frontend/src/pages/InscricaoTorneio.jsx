import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  carregarDadosInscricao,
  inscreverEquipe,
  buscarInformacoesTorneio,
} from "../services/InscricoesService";
import "./Torneios.css";

function formatarData(valor) {
  if (!valor) return "A divulgar";

  const data = new Date(valor);

  if (Number.isNaN(data.getTime())) {
    return "Data indisponível";
  }

  return (
    new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(data) + " — horário de Brasília"
  );
}

export default function InscricaoTorneio() {
  const [usuario, setUsuario] = useState(null);
  const [campeonatos, setCampeonatos] = useState([]);
  const [equipes, setEquipes] = useState([]);

  const [campeonatoId, setCampeonatoId] = useState("");
  const [equipeId, setEquipeId] = useState("");

  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erroCarga, setErroCarga] = useState("");
  const [erroEnvio, setErroEnvio] = useState("");
  const [precisaLogin, setPrecisaLogin] = useState(false);

  const [revisando, setRevisando] = useState(false);
  const [confirmacao, setConfirmacao] = useState(null);
  const [tentativa, setTentativa] = useState(0);

  const [informacoesTorneio, setInformacoesTorneio] = useState(null);
  const [erroInformacoes, setErroInformacoes] = useState(null);

  const envioEmAndamento = useRef(false);

  useEffect(() => {
    const controller = new AbortController();

    async function carregar() {
      try {
        const [conta, listaCampeonatos, listaEquipes] =
          await carregarDadosInscricao(controller.signal);

        if (controller.signal.aborted) return;

        if (
          !conta?.id ||
          !Array.isArray(listaCampeonatos) ||
          !Array.isArray(listaEquipes)
        ) {
          throw new Error("O servidor retornou dados inesperados.");
        }

        setUsuario(conta);

        setCampeonatos(
          listaCampeonatos.filter(
            (item) =>
              item.jogo?.trim().toLowerCase() === "league of legends"
          )
        );

        setEquipes(
          listaEquipes.filter(
            (item) => Number(item.capitaoId) === Number(conta.id)
          )
        );
      } catch (error) {
        if (controller.signal.aborted) return;

        setPrecisaLogin(error.status === 401);
        setErroCarga(
          error instanceof TypeError
            ? "Não foi possível conectar à API. Confira se o backend está rodando."
            : error.message
        );
      } finally {
        if (!controller.signal.aborted) {
          setCarregando(false);
        }
      }
    }

    carregar();

    return () => controller.abort();
  }, [tentativa]);

  useEffect(() => {
    if (!campeonatoId) return;

    const controller = new AbortController();

    async function carregarInformacoes() {
      try {
        const dados = await buscarInformacoesTorneio(
          campeonatoId,
          controller.signal
        );

        if (controller.signal.aborted) return;

        if (!dados || Number(dados.id) !== Number(campeonatoId)) {
          throw new Error(
            "O servidor retornou informações inválidas do torneio."
          );
        }

        setInformacoesTorneio(dados);
        setErroInformacoes(null);
      } catch (error) {
        if (controller.signal.aborted) return;

        setErroInformacoes({
          campeonatoId: Number(campeonatoId),
          mensagem:
            error instanceof TypeError
              ? "Não foi possível carregar as informações do torneio."
              : error.message,
        });
      }
    }

    carregarInformacoes();

    return () => controller.abort();
  }, [campeonatoId, tentativa]);

  const campeonato = campeonatos.find(
    (item) => Number(item.id) === Number(campeonatoId)
  );

  const equipe = equipes.find(
    (item) => Number(item.id) === Number(equipeId)
  );

  const informacoesAtuais =
    campeonatoId &&
    Number(informacoesTorneio?.id) === Number(campeonatoId)
      ? informacoesTorneio
      : null;

  const erroInformacoesAtual =
    erroInformacoes?.campeonatoId === Number(campeonatoId)
      ? erroInformacoes.mensagem
      : "";

  const dadosCampeonato = informacoesAtuais ?? campeonato;

  const vagas = dadosCampeonato
    ? Math.max(
        0,
        dadosCampeonato.limiteEquipes -
          dadosCampeonato.equipesInscritas
      )
    : 0;

  const inscricoesAbertas =
    dadosCampeonato?.status?.trim().toLowerCase() ===
    "inscrições abertas";

  function atualizarDados() {
    setErroCarga("");
    setErroEnvio("");
    setErroInformacoes(null);
    setInformacoesTorneio(null);
    setPrecisaLogin(false);
    setRevisando(false);
    setCarregando(true);
    setTentativa((atual) => atual + 1);
  }

  function selecionarCampeonato(evento) {
    setCampeonatoId(evento.target.value);
    setInformacoesTorneio(null);
    setErroInformacoes(null);
    setErroEnvio("");
    setRevisando(false);
  }

  function revisar(evento) {
    evento.preventDefault();
    setErroEnvio("");

    if (!campeonato || !equipe) {
      setErroEnvio("Selecione o campeonato e a equipe.");
      return;
    }

    if (!informacoesAtuais || erroInformacoesAtual) {
      setErroEnvio(
        "Aguarde o carregamento das informações do torneio."
      );
      return;
    }

    if (!inscricoesAbertas || vagas === 0) {
      setErroEnvio(
        "Este campeonato não está disponível para inscrição."
      );
      return;
    }

    setRevisando(true);
  }

  async function confirmarInscricao() {
    if (envioEmAndamento.current) return;

    if (!campeonato || !equipe) {
      setErroEnvio(
        "Confira o campeonato e a equipe selecionados."
      );
      return;
    }

    envioEmAndamento.current = true;
    setEnviando(true);
    setErroEnvio("");

    try {
      const resultado = await inscreverEquipe(
        Number(campeonatoId),
        Number(equipeId)
      );

      if (!resultado?.protocolo) {
        throw new Error(
          "O servidor não confirmou a inscrição. Tente novamente para consultar a confirmação."
        );
      }

      setConfirmacao(resultado);
    } catch (error) {
      setErroEnvio(
        error instanceof TypeError
          ? "A conexão falhou. Tente novamente: uma inscrição já salva não ocupará outra vaga."
          : error.message
      );
    } finally {
      envioEmAndamento.current = false;
      setEnviando(false);
    }
  }

  return (
    <main className="tr-pagina">
      <Link to="/torneios" className="tr-voltar">
        ← Voltar aos torneios
      </Link>

      <header className="tr-titulo">
        <h1>Inscrição no torneio</h1>
        <p>
          League of Legends · Escolha a competição e confirme sua equipe.
        </p>
      </header>

      {carregando ? (
        <section className="tr-informacoes">
          <p role="status">Carregando dados da inscrição...</p>
        </section>
      ) : erroCarga ? (
        <section className="tr-informacoes">
          <h2>
            {precisaLogin
              ? "Entre na sua conta"
              : "Não foi possível carregar"}
          </h2>

          <p role="alert">{erroCarga}</p>

          <div className="ins-acoes">
            {precisaLogin && (
              <Link
                to="/login"
                target="_blank"
                rel="noopener noreferrer"
                className="botao-primario"
              >
                Entrar em outra aba ↗
              </Link>
            )}

            <button
              type="button"
              className="botao-secundario"
              onClick={atualizarDados}
            >
              {precisaLogin
                ? "Já entrei — atualizar"
                : "Tentar novamente"}
            </button>
          </div>
        </section>
      ) : confirmacao ? (
        <section
          className="tr-informacoes ins-confirmacao"
          role="status"
        >
          <span className="ins-confirmacao-icone" aria-hidden="true">
            ✓
          </span>

          <h2>
            {confirmacao.jaInscrita
              ? "Sua equipe já está inscrita!"
              : "Inscrição confirmada!"}
          </h2>

          <p>
            <strong>{confirmacao.equipe}</strong> está inscrita em{" "}
            <strong>{confirmacao.campeonato}</strong>.
          </p>

          <p className="ins-protocolo">
            Protocolo: {confirmacao.protocolo}
          </p>

          <Link
            to={`/campeonatos/${campeonatoId}`}
            className="botao-primario"
          >
            Ver campeonato
          </Link>
        </section>
      ) : (
        <div className="tr-inscricao-grade">
          <aside className="tr-informacoes">
            <span className="ins-etiqueta">
              LEAGUE OF LEGENDS
            </span>

            <h2>Informações do torneio</h2>

            {!campeonato ? (
              <p>
                Selecione um campeonato no formulário para consultar
                as informações.
              </p>
            ) : erroInformacoesAtual ? (
              <>
                <p role="alert">{erroInformacoesAtual}</p>

                <button
                  type="button"
                  className="botao-secundario"
                  onClick={atualizarDados}
                >
                  Atualizar informações
                </button>
              </>
            ) : !informacoesAtuais ? (
              <p role="status">
                Carregando informações do torneio...
              </p>
            ) : (
              <>
                <h3>{informacoesAtuais.nome}</h3>

                {informacoesAtuais.descricao && (
                  <p className="ins-texto-torneio">
                    {informacoesAtuais.descricao}
                  </p>
                )}

                <dl className="tr-ficha">
                  <div>
                    <dt>Jogo</dt>
                    <dd>{informacoesAtuais.jogo}</dd>
                  </div>

                  <div>
                    <dt>Situação</dt>
                    <dd>{informacoesAtuais.status}</dd>
                  </div>

                  <div>
                    <dt>Formato</dt>
                    <dd>
                      {informacoesAtuais.formato || "A divulgar"}
                    </dd>
                  </div>

                  <div>
                    <dt>Início do torneio</dt>
                    <dd>
                      {formatarData(informacoesAtuais.inicioEm)}
                    </dd>
                  </div>

                  <div>
                    <dt>Premiação</dt>
                    <dd>
                      {informacoesAtuais.premiacao || "A divulgar"}
                    </dd>
                  </div>

                  <div>
                    <dt>Equipes inscritas</dt>
                    <dd>
                      {informacoesAtuais.equipesInscritas} de{" "}
                      {informacoesAtuais.limiteEquipes}
                    </dd>
                  </div>

                  <div>
                    <dt>Vagas disponíveis</dt>
                    <dd>{vagas}</dd>
                  </div>
                </dl>

                <details className="ins-regulamento">
                  <summary>Consultar regulamento</summary>

                  <p className="ins-texto-torneio">
                    {informacoesAtuais.regulamento ||
                      "O regulamento ainda não foi publicado."}
                  </p>
                </details>
              </>
            )}

            <p className="tr-aviso">
              Somente o capitão pode inscrever a equipe.
              Cada time pode se inscrever uma vez por campeonato.
              A vaga será conferida novamente na confirmação.
            </p>
          </aside>

          <section className="tr-formulario">
            <ol
              className="ins-etapas"
              aria-label="Etapas da inscrição"
            >
              <li aria-current={!revisando ? "step" : undefined}>
                1. Escolher
              </li>

              <li aria-current={revisando ? "step" : undefined}>
                2. Confirmar
              </li>
            </ol>

            {campeonatos.length === 0 ? (
              <>
                <h2>Nenhum campeonato disponível</h2>
                <p>
                  Ainda não há campeonatos de League of Legends
                  cadastrados.
                </p>
              </>
            ) : equipes.length === 0 ? (
              <>
                <h2>Você precisa ser capitão</h2>
                <p>
                  Sua conta ainda não é capitã de nenhuma equipe.
                  Crie um time para continuar.
                </p>

                <div className="ins-acoes">
                  <Link
                    to="/equipes/nova"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="botao-primario"
                  >
                    Criar time ↗
                  </Link>

                  <button
                    type="button"
                    className="botao-secundario"
                    onClick={atualizarDados}
                  >
                    Atualizar equipes
                  </button>
                </div>
              </>
            ) : revisando ? (
              <div aria-busy={enviando}>
                <h2>Confira sua inscrição</h2>

                <dl className="tr-ficha">
                  <div>
                    <dt>Campeonato</dt>
                    <dd>{dadosCampeonato?.nome}</dd>
                  </div>

                  <div>
                    <dt>Equipe</dt>
                    <dd>
                      [{equipe?.sigla}] {equipe?.nome}
                    </dd>
                  </div>

                  <div>
                    <dt>Capitão</dt>
                    <dd>{usuario?.nome}</dd>
                  </div>

                  <div>
                    <dt>Integrantes atuais</dt>
                    <dd>{equipe?.quantidadeIntegrantes}</dd>
                  </div>
                </dl>

                <p className="tr-aviso">
                  Ao confirmar, a inscrição será enviada ao ARENA.
                  Aguarde o protocolo antes de fechar esta página.
                </p>

                {erroEnvio && (
                  <p className="mensagem-erro" role="alert">
                    {erroEnvio}
                  </p>
                )}

                <div className="ins-acoes">
                  <button
                    type="button"
                    className="botao-secundario"
                    disabled={enviando}
                    onClick={() => {
                      setRevisando(false);
                      setErroEnvio("");
                    }}
                  >
                    Voltar e editar
                  </button>

                  <button
                    type="button"
                    className="botao-primario"
                    disabled={enviando}
                    onClick={confirmarInscricao}
                  >
                    {enviando
                      ? "Enviando inscrição..."
                      : "Confirmar inscrição"}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h2>Dados da inscrição</h2>

                <form onSubmit={revisar}>
                  <label htmlFor="ins-capitao">Capitão</label>
                  <input
                    id="ins-capitao"
                    value={usuario?.nome ?? ""}
                    readOnly
                  />

                  <label htmlFor="ins-campeonato">
                    Campeonato
                  </label>
                  <select
                    id="ins-campeonato"
                    value={campeonatoId}
                    onChange={selecionarCampeonato}
                    required
                  >
                    <option value="">
                      Selecione o campeonato
                    </option>

                    {campeonatos.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nome} — {item.status}
                      </option>
                    ))}
                  </select>

                  <label htmlFor="ins-equipe">
                    Sua equipe
                  </label>
                  <select
                    id="ins-equipe"
                    value={equipeId}
                    onChange={(evento) => {
                      setEquipeId(evento.target.value);
                      setErroEnvio("");
                    }}
                    required
                  >
                    <option value="">
                      Selecione sua equipe
                    </option>

                    {equipes.map((item) => (
                      <option key={item.id} value={item.id}>
                        [{item.sigla}] {item.nome}
                      </option>
                    ))}
                  </select>

                  {equipe && (
                    <p className="ins-ajuda">
                      Integrantes atuais:{" "}
                      {equipe.quantidadeIntegrantes}.
                    </p>
                  )}

                  {informacoesAtuais &&
                    (!inscricoesAbertas || vagas === 0) && (
                      <p className="tr-aviso">
                        {!inscricoesAbertas
                          ? "As inscrições deste campeonato estão fechadas."
                          : "Este campeonato está sem vagas."}
                      </p>
                    )}

                  {erroEnvio && (
                    <p className="mensagem-erro" role="alert">
                      {erroEnvio}
                    </p>
                  )}

                  <button
                    type="submit"
                    className="botao-primario"
                    disabled={
                      !campeonato ||
                      !equipe ||
                      !informacoesAtuais ||
                      Boolean(erroInformacoesAtual) ||
                      !inscricoesAbertas ||
                      vagas === 0
                    }
                  >
                    Revisar inscrição →
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}