import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import ConfrontosTorneio from "./ConfrontosTorneio";
import { listarConfrontos } from "../services/ConfrontosService";
import "./ClassificacaoTorneio.css";

import { API_URL } from "../services/api";
const DIVISOES = ["S", "A", "B", "C", "D"];

async function consultarLista(caminho, signal) {
  const resposta = await fetch(`${API_URL}${caminho}`, {
    signal,
    credentials: "include",
    cache: "no-store",
  });

  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    throw new Error(
      dados?.mensagem ||
        `Não foi possível carregar os dados (HTTP ${resposta.status}).`
    );
  }

  if (!Array.isArray(dados)) {
    throw new Error("O servidor não retornou uma lista válida.");
  }

  return dados;
}

function mensagemErro(error) {
  if (error instanceof TypeError) {
    return "Não foi possível conectar ao backend.";
  }

  return error instanceof Error
    ? error.message
    : "Não foi possível carregar os dados.";
}

function IconeTrofeu() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 3h8v6a4 4 0 0 1-8 0V3Z" />
      <path d="M8 5H5v2a4 4 0 0 0 4 4" />
      <path d="M16 5h3v2a4 4 0 0 1-4 4" />
      <path d="M12 13v5M8 21h8M10 18h4v3h-4z" />
    </svg>
  );
}

function agruparEquipes(equipes) {
  const grupos = new Map();

  for (const equipe of equipes) {
    const valor = String(equipe.divisao ?? "")
      .trim()
      .toUpperCase();

    const divisao = DIVISOES.includes(valor) ? valor : "GERAL";

    if (!grupos.has(divisao)) {
      grupos.set(divisao, []);
    }

    grupos.get(divisao).push(equipe);
  }

  return [...DIVISOES, "GERAL"]
    .filter((divisao) => grupos.has(divisao))
    .map((divisao) => ({
      divisao,
      equipes: grupos.get(divisao),
    }));
}

function HistoricoResultados({ resultados }) {
  const historico = Array.isArray(resultados)
    ? resultados
        .map((resultado) => String(resultado).toUpperCase())
        .filter((resultado) => resultado === "V" || resultado === "D")
        .slice(-6)
    : [];

  if (historico.length === 0) {
    return (
      <span className="arena-liga-sem-historico">
        Sem histórico
      </span>
    );
  }

  return (
    <div
      className="arena-liga-resultados"
      aria-label="Últimos resultados, do mais antigo ao mais recente"
    >
      {historico.map((resultado, indice) => (
        <span
          key={`${indice}-${resultado}`}
          className={`arena-liga-resultado ${
            resultado === "V"
              ? "resultado-vitoria"
              : "resultado-derrota"
          }`}
          title={resultado === "V" ? "Vitória" : "Derrota"}
          aria-label={resultado === "V" ? "Vitória" : "Derrota"}
        >
          {resultado}
        </span>
      ))}
    </div>
  );
}

function TabelaDivisao({ divisao, equipes, possuiDivisoes }) {
  const geral = divisao === "GERAL";

  const titulo = geral
    ? possuiDivisoes
      ? "Equipes sem divisão"
      : "Classificação geral"
    : `Divisão ${divisao}`;

  return (
    <section
      className="arena-liga-divisao"
      data-divisao={divisao.toLowerCase()}
      aria-label={titulo}
    >
      <header className="arena-liga-divisao-cabecalho">
        <div className="arena-liga-divisao-identidade">
          <span
            className="arena-liga-divisao-emblema"
            aria-hidden="true"
          >
            {geral ? <IconeTrofeu /> : divisao}
          </span>

          <div>
            <h4>{titulo}</h4>
            <p>League of Legends · ARENA</p>
          </div>
        </div>

        <span className="arena-liga-quantidade">
          {equipes.length}{" "}
          {equipes.length === 1 ? "time" : "times"}
        </span>
      </header>

      <div
        className="arena-liga-tabela-rolagem"
        role="region"
        aria-label={`Tabela de ${titulo}`}
        tabIndex={0}
      >
        <table className="arena-liga-tabela">
          <caption className="arena-liga-sr">
            {titulo}. Posições e pontos calculados pelas
            partidas finalizadas.
          </caption>

          <thead>
            <tr>
              <th scope="col" className="arena-liga-col-posicao">
                #
              </th>
              <th scope="col">Time</th>
              <th scope="col">Últimas 6</th>
              <th scope="col">
                <abbr title="Jogos">J</abbr>
              </th>
              <th scope="col">
                <abbr title="Vitórias">V</abbr>
              </th>
              <th scope="col">
                <abbr title="Derrotas">D</abbr>
              </th>
              <th scope="col">
                <abbr title="Pontos">PTS</abbr>
              </th>
            </tr>
          </thead>

          <tbody>
            {equipes.map((equipe) => {
              const lider =
                equipe.posicao === 1 && equipe.jogos > 0;

              const sigla =
                equipe.sigla ||
                String(equipe.nome ?? "").slice(0, 3).toUpperCase();

              return (
                <tr
                  key={equipe.equipeId}
                  className={lider ? "arena-liga-lider" : undefined}
                >
                  <td className="arena-liga-posicao">
                    {equipe.posicao ?? "—"}
                  </td>

                  <td>
                    <Link
                      className="arena-liga-time"
                      to={`/equipes/${equipe.equipeId}`}
                      aria-label={`Ver equipe ${equipe.nome}`}
                    >
                      <span
                        className="arena-liga-time-emblema"
                        aria-hidden="true"
                      >
                        {sigla.slice(0, 3)}
                      </span>

                      <span className="arena-liga-time-nome">
                        {equipe.nome}
                      </span>

                      <span className="arena-liga-time-sigla">
                        {sigla}
                      </span>
                    </Link>
                  </td>

                  <td>
                    <HistoricoResultados
                      resultados={equipe.ultimosResultados}
                    />
                  </td>

                  <td className="arena-liga-numero">
                    {equipe.jogos}
                  </td>

                  <td className="arena-liga-numero arena-liga-vitorias">
                    {equipe.vitorias}
                  </td>

                  <td className="arena-liga-numero arena-liga-derrotas">
                    {equipe.derrotas}
                  </td>

                  <td className="arena-liga-numero">
                    <span className="arena-liga-pontos">
                      {equipe.pontos}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <footer className="arena-liga-divisao-rodape">
        <span>Vitória: 3 pontos</span>
        <span>Derrota: 0 pontos</span>
      </footer>
    </section>
  );
}

export default function ClassificacaoTorneio() {
  const selectId = useId();

  const [campeonatos, setCampeonatos] = useState([]);
  const [campeonatoId, setCampeonatoId] = useState("");
  const [aba, setAba] = useState("classificacao");

  const [carregandoLista, setCarregandoLista] = useState(true);
  const [erroLista, setErroLista] = useState("");
  const [tentativaLista, setTentativaLista] = useState(0);

  const [classificacao, setClassificacao] = useState([]);
  const [confrontos, setConfrontos] = useState([]);
  const [podeGerenciar, setPodeGerenciar] = useState(false);

  const [carregandoDados, setCarregandoDados] = useState(false);
  const [erroDados, setErroDados] = useState("");
  const [tentativaDados, setTentativaDados] = useState(0);
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function carregar() {
      try {
        const dados = await consultarLista(
          "/campeonatos",
          controller.signal
        );

        if (controller.signal.aborted) return;

        setCampeonatos(
          dados.filter(
            (item) =>
              typeof item.jogo === "string" &&
              item.jogo.trim().toLowerCase() === "league of legends"
          )
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          setErroLista(mensagemErro(error));
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregandoLista(false);
        }
      }
    }

    carregar();

    return () => controller.abort();
  }, [tentativaLista]);

  useEffect(() => {
    if (!campeonatoId) return;

    const controller = new AbortController();

    async function carregar() {
      try {
        const [equipes, respostaConfrontos] = await Promise.all([
          consultarLista(
            `/campeonatos/${encodeURIComponent(
              campeonatoId
            )}/classificacao`,
            controller.signal
          ),
          listarConfrontos(campeonatoId, controller.signal),
        ]);

        if (controller.signal.aborted) return;

        if (
          !Array.isArray(respostaConfrontos?.partidas) ||
          typeof respostaConfrontos?.podeGerenciar !== "boolean"
        ) {
          throw new Error(
            "A API retornou confrontos em formato inválido."
          );
        }

        setClassificacao(equipes);
        setConfrontos(respostaConfrontos.partidas);
        setPodeGerenciar(respostaConfrontos.podeGerenciar);
      } catch (error) {
        if (!controller.signal.aborted) {
          setErroDados(mensagemErro(error));
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregandoDados(false);
        }
      }
    }

    carregar();

    return () => controller.abort();
  }, [campeonatoId, tentativaDados]);

  function selecionar(evento) {
    const id = evento.target.value;

    setCampeonatoId(id);
    setClassificacao([]);
    setConfrontos([]);
    setPodeGerenciar(false);
    setErroDados("");
    setAviso("");
    setCarregandoDados(Boolean(id));
  }

  function atualizarDados() {
    if (!campeonatoId || carregandoDados) return;

    setErroDados("");
    setCarregandoDados(true);
    setTentativaDados((atual) => atual + 1);
  }

  function aposSalvar(mensagem) {
    setAviso(mensagem);
    atualizarDados();
  }

  function tentarListaNovamente() {
    setErroLista("");
    setCarregandoLista(true);
    setTentativaLista((atual) => atual + 1);
  }

  const campeonato = campeonatos.find(
    (item) => String(item.id) === campeonatoId
  );

  const grupos = agruparEquipes(classificacao);

  const possuiResultados = classificacao.some(
    (equipe) => equipe.jogos > 0
  );

  const possuiDivisoes = grupos.some(
    (grupo) => grupo.divisao !== "GERAL"
  );

  return (
    <section
      className="arena-liga"
      aria-label="Classificação dos torneios"
    >
      <header className="arena-liga-topo">
        <span className="arena-liga-marca">
          ARENA COMPETITIVO
        </span>

        <div className="arena-liga-titulo">
          <span className="arena-liga-trofeu">
            <IconeTrofeu />
          </span>

          <h3>
            {campeonato?.nome || "Classificação dos torneios"}
          </h3>
        </div>

        <p className="arena-liga-subtitulo">
          League of Legends
        </p>

        {campeonato && (
          <div className="arena-liga-etiquetas">
            <span className="arena-liga-etiqueta">
              <span className="arena-liga-status-ponto" />
              {campeonato.status || "Situação não informada"}
            </span>

            {!carregandoDados && !erroDados && (
              <>
                <span className="arena-liga-etiqueta">
                  {classificacao.length} equipes inscritas
                </span>

                {podeGerenciar && (
                  <span className="arena-liga-etiqueta">
                    Organizador
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </header>

      <nav
        className="arena-liga-navegacao"
        aria-label="Áreas da competição"
      >
        <button
          type="button"
          className={`arena-liga-aba ${
            aba === "classificacao" ? "ativa" : ""
          }`}
          aria-pressed={aba === "classificacao"}
          onClick={() => setAba("classificacao")}
        >
          Classificação
        </button>

        <button
          type="button"
          className={`arena-liga-aba ${
            aba === "confrontos" ? "ativa" : ""
          }`}
          aria-pressed={aba === "confrontos"}
          onClick={() => setAba("confrontos")}
        >
          Confrontos
        </button>

        <button
          type="button"
          className="arena-liga-aba"
          disabled
          title="O mata-mata ainda não está disponível"
        >
          Mata-mata
          <small>Em breve</small>
        </button>

        <Link className="arena-liga-aba" to="/equipes">
          Times
        </Link>
      </nav>

      {carregandoLista ? (
        <div className="arena-liga-aviso" role="status">
          Carregando campeonatos...
        </div>
      ) : erroLista ? (
        <div className="arena-liga-aviso erro">
          <p role="alert">{erroLista}</p>

          <button
            type="button"
            className="arena-liga-botao"
            onClick={tentarListaNovamente}
          >
            Tentar novamente
          </button>
        </div>
      ) : campeonatos.length === 0 ? (
        <div className="arena-liga-aviso">
          Ainda não há campeonatos de League of Legends.
        </div>
      ) : (
        <>
          <div className="arena-liga-filtros">
            <div className="arena-liga-campo">
              <label htmlFor={selectId}>
                Campeonato
              </label>

              <select
                id={selectId}
                value={campeonatoId}
                onChange={selecionar}
              >
                <option value="">
                  Selecione um campeonato
                </option>

                {campeonatos.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nome}
                  </option>
                ))}
              </select>
            </div>

            {campeonatoId && (
              <button
                type="button"
                className="arena-liga-botao"
                onClick={atualizarDados}
                disabled={carregandoDados}
              >
                {carregandoDados ? "Atualizando..." : "Atualizar"}
              </button>
            )}
          </div>

          {aviso && (
            <p
              className="arena-liga-observacao"
              role="status"
            >
              {aviso}
            </p>
          )}

          {!campeonatoId ? (
            <div className="arena-liga-aviso">
              Escolha um campeonato para acompanhar a competição.
            </div>
          ) : carregandoDados ? (
            <div className="arena-liga-aviso" role="status">
              Carregando dados do campeonato...
            </div>
          ) : erroDados ? (
            <div
              className="arena-liga-aviso erro"
              role="alert"
            >
              <p>{erroDados}</p>
              <p>Use o botão Atualizar para tentar novamente.</p>
            </div>
          ) : aba === "confrontos" ? (
            <ConfrontosTorneio
              key={campeonatoId}
              campeonatoId={campeonatoId}
              equipes={classificacao}
              partidas={confrontos}
              podeGerenciar={podeGerenciar}
              onSalvo={aposSalvar}
            />
          ) : classificacao.length === 0 ? (
            <div className="arena-liga-aviso">
              <h4>As equipes ainda não chegaram</h4>

              <p>
                Este campeonato ainda não possui inscrições
                registradas.
              </p>

              <Link
                className="arena-liga-botao"
                to="/torneios/lol/inscricao"
              >
                Acessar inscrição →
              </Link>
            </div>
          ) : (
            <>
              {!possuiResultados && (
                <p className="arena-liga-observacao">
                  Aguardando os primeiros resultados. As equipes
                  aparecem sem posição definida.
                </p>
              )}

              <div className="arena-liga-divisoes">
                {grupos.map((grupo) => (
                  <TabelaDivisao
                    key={grupo.divisao}
                    divisao={grupo.divisao}
                    equipes={grupo.equipes}
                    possuiDivisoes={possuiDivisoes}
                  />
                ))}
              </div>

              <p className="arena-liga-observacao">
                Equipes com a mesma pontuação compartilham a posição.
                A ordem alfabética dentro do empate não representa
                desempate esportivo.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}