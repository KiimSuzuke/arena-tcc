import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { mensagemErro } from "../services/api";
import {
  abrirDraft,
  consultarSerie,
  criarJogo,
  registrarResultadoJogo,
} from "../services/DraftService";
import EstatisticasPartida from "../components/EstatisticasPartida";
import "../LolArena.css";
import "../components/ClassificacaoTorneio.css";

const STATUS_DRAFT = {
  preparando: "Draft em preparação",
  em_andamento: "Draft ao vivo",
  pausado: "Draft pausado",
  concluido: "Draft concluído",
};

function formatarData(valor) {
  if (!valor) return "Horário não informado";
  return new Date(valor).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export default function PartidaArena() {
  const { id, partidaId } = useParams();
  const navigate = useNavigate();

  const [serie, setSerie] = useState(null);
  const [erro, setErro] = useState("");
  const [erroAcao, setErroAcao] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [ladoAzul, setLadoAzul] = useState("");
  const [segundos, setSegundos] = useState("30");

  const carregar = useCallback(
    async (signal) => {
      try {
        const resposta = await consultarSerie(id, partidaId, signal);
        setSerie(resposta);
        setErro("");
      } catch (error) {
        if (!signal?.aborted) setErro(mensagemErro(error));
      }
    },
    [id, partidaId]
  );

  useEffect(() => {
    const controller = new AbortController();

    consultarSerie(id, partidaId, controller.signal)
      .then((resposta) => {
        setSerie(resposta);
        setErro("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, [id, partidaId]);

  async function executar(acao, sucesso) {
    setOcupado(true);
    setErroAcao("");
    setMensagem("");

    try {
      const resposta = await acao();
      setMensagem(resposta?.mensagem ?? sucesso);
      await carregar();
      return resposta;
    } catch (error) {
      setErroAcao(mensagemErro(error));
      return null;
    } finally {
      setOcupado(false);
    }
  }

  if (erro) {
    return (
      <main className="lol-pagina">
        <p className="lol-erro" role="alert">{erro}</p>
      </main>
    );
  }

  if (!serie) {
    return (
      <main className="lol-pagina">
        <p role="status">Carregando partida...</p>
      </main>
    );
  }

  const { partida, campeonato, jogos } = serie.dados;
  const equipes = { [partida.equipeA.id]: partida.equipeA, [partida.equipeB.id]: partida.equipeB };
  const vitorias = (equipeId) => jogos.filter((j) => j.vencedoraId === equipeId).length;
  const finalizada = partida.status === "finalizada";
  const jogoPendente = jogos.find((j) => j.status === "pendente");
  const podeCriarJogo =
    serie.podeGerenciar && !finalizada && !jogoPendente && jogos.length < serie.jogosMaximos;

  // Sugestão de lado: no jogo seguinte, quem perdeu escolhe o lado; por padrão
  // a equipe A começa no azul. O organizador pode mudar.
  const sugestaoAzul =
    jogos.length === 0
      ? partida.equipeA.id
      : jogos[jogos.length - 1].vencedoraId === partida.equipeA.id
        ? partida.equipeB.id
        : partida.equipeA.id;

  return (
    <main className="lol-pagina">
      <div className="titulo-pagina">
        <p className="categoria">
          {campeonato.nome.toUpperCase()} · RODADA {partida.rodada}
        </p>
        <h1>
          {partida.equipeA.nome} × {partida.equipeB.nome}
        </h1>
        <p>
          Série {partida.formatoSerie} · {formatarData(partida.inicioEm)} ·{" "}
          {finalizada
            ? `Vencedora: ${equipes[partida.vencedoraId]?.nome ?? "—"}`
            : `Vence quem fizer ${serie.vitoriasNecessarias} ${serie.vitoriasNecessarias === 1 ? "vitória" : "vitórias"}`}
        </p>
      </div>

      <header className="dr-cabecalho">
        <div className="dr-equipe-titulo azul">
          <span className="dr-sigla">{partida.equipeA.sigla}</span>
          <div>
            <small>EQUIPE A</small>
            <strong>{partida.equipeA.nome}</strong>
          </div>
        </div>

        <div className="dr-centro">
          <span className="dr-fase">PLACAR DA SÉRIE</span>
          <span className="dr-relogio">
            {vitorias(partida.equipeA.id)} – {vitorias(partida.equipeB.id)}
          </span>
          <span className="dr-vez neutro">{finalizada ? "Série finalizada" : "Em disputa"}</span>
        </div>

        <div className="dr-equipe-titulo vermelho">
          <span className="dr-sigla">{partida.equipeB.sigla}</span>
          <div>
            <small>EQUIPE B</small>
            <strong>{partida.equipeB.nome}</strong>
          </div>
        </div>
      </header>

      {mensagem && <p className="lol-sucesso" role="status" style={{ marginTop: 16 }}>{mensagem}</p>}
      {erroAcao && <p className="lol-erro" role="alert" style={{ marginTop: 16 }}>{erroAcao}</p>}

      <section style={{ marginTop: 20 }} aria-labelledby="titulo-jogos">
        <h2 id="titulo-jogos">Jogos</h2>

        {jogos.length === 0 && (
          <p className="estado-vazio">
            Nenhum jogo criado ainda.
            {serie.podeGerenciar ? " Crie o jogo 1 para abrir o Draft." : ""}
          </p>
        )}

        <div className="dr-historico">
          {jogos.map((jogo) => {
            const azul = equipes[jogo.equipeAzulId];
            const vermelho = equipes[jogo.equipeVermelhaId];

            return (
              <article key={jogo.id} className="dr-historico-item" style={{ cursor: "default" }}>
                <div className="dr-historico-lado">
                  <span className="dr-vez azul">{azul.sigla}</span>
                  <strong>{azul.nome}</strong>
                </div>

                <div className="dr-historico-meio">
                  <strong>Jogo {jogo.numero}</strong>
                  {jogo.vencedoraId
                    ? `Vitória: ${equipes[jogo.vencedoraId].sigla}`
                    : jogo.draft
                      ? STATUS_DRAFT[jogo.draft.status]
                      : "Sem Draft"}

                  <div className="lol-linha-acoes" style={{ justifyContent: "center", marginTop: 8 }}>
                    {jogo.draft ? (
                      <Link className="botao-secundario" to={`/drafts/${jogo.draft.id}`}>
                        {jogo.draft.status === "concluido" ? "Ver Draft" : "Abrir Draft"}
                      </Link>
                    ) : (
                      serie.podeGerenciar &&
                      jogo.status === "pendente" && (
                        <>
                          <label className="lol-sr" htmlFor={`seg-${jogo.id}`}>Segundos por ação</label>
                          <input
                            id={`seg-${jogo.id}`}
                            className="lol-select"
                            style={{ width: 90 }}
                            type="number"
                            min="10"
                            max="300"
                            value={segundos}
                            onChange={(e) => setSegundos(e.target.value)}
                            title="Segundos por ação"
                          />
                          <button
                            type="button"
                            className="botao-primario"
                            disabled={ocupado}
                            onClick={async () => {
                              const resposta = await executar(
                                () => abrirDraft(id, partidaId, jogo.numero, segundos),
                                "Draft criado."
                              );
                              if (resposta?.id) navigate(`/drafts/${resposta.id}`);
                            }}
                          >
                            Criar Draft
                          </button>
                        </>
                      )
                    )}
                  </div>

                  {serie.podeGerenciar && jogo.status === "pendente" && !finalizada && (
                    <div className="lol-linha-acoes" style={{ justifyContent: "center", marginTop: 8 }}>
                      <small>Vencedor:</small>
                      {[azul, vermelho].map((equipe) => (
                        <button
                          key={equipe.id}
                          type="button"
                          className="botao-secundario"
                          disabled={ocupado || (jogo.draft && jogo.draft.status !== "concluido")}
                          title={
                            jogo.draft && jogo.draft.status !== "concluido"
                              ? "Conclua o Draft antes de registrar o vencedor."
                              : undefined
                          }
                          onClick={() => {
                            if (window.confirm(`Confirmar ${equipe.nome} como vencedora do jogo ${jogo.numero}?`)) {
                              executar(
                                () => registrarResultadoJogo(id, partidaId, jogo.numero, equipe.id),
                                "Resultado registrado."
                              );
                            }
                          }}
                        >
                          {equipe.sigla}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="dr-historico-lado vermelho">
                  <strong>{vermelho.nome}</strong>
                  <span className="dr-vez vermelho">{vermelho.sigla}</span>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {podeCriarJogo && (
        <section className="dr-roteiro" style={{ marginTop: 20 }}>
          <h3>Criar jogo {jogos.length + 1}</h3>
          <div className="lol-linha-acoes">
            <label htmlFor="lado-azul">Lado azul:</label>
            <select
              id="lado-azul"
              className="lol-select"
              value={ladoAzul || String(sugestaoAzul)}
              onChange={(e) => setLadoAzul(e.target.value)}
            >
              <option value={partida.equipeA.id}>{partida.equipeA.nome}</option>
              <option value={partida.equipeB.id}>{partida.equipeB.nome}</option>
            </select>
            <button
              type="button"
              className="botao-primario"
              disabled={ocupado}
              onClick={async () => {
                await executar(
                  () => criarJogo(id, partidaId, ladoAzul || sugestaoAzul),
                  `Jogo ${jogos.length + 1} criado.`
                );
                setLadoAzul("");
              }}
            >
              Criar jogo
            </button>
          </div>
        </section>
      )}

      {serie.podeGerenciar && finalizada && (
        <section className="arena-liga" style={{ marginTop: 24 }} aria-label="Estatísticas da partida">
          <EstatisticasPartida key={partida.id} campeonatoId={id} partida={partida} />
        </section>
      )}

      {serie.podeGerenciar && !finalizada && (
        <p className="dr-aviso" style={{ marginTop: 20 }}>
          As estatísticas individuais (campeão, lane e K/D/A) ficam disponíveis aqui
          quando a série for finalizada.
        </p>
      )}

      {!serie.podeGerenciar && (
        <p className="dr-aviso" style={{ marginTop: 20 }}>
          Consulta pública. Jogos, Drafts e resultados são registrados pelos organizadores do campeonato.
        </p>
      )}

      <div className="lol-linha-acoes" style={{ marginTop: 24 }}>
        <Link to="/torneios/lol/classificacao" className="botao-secundario">
          Classificação e estatísticas
        </Link>
        <Link to={`/campeonatos/${id}`} className="botao-secundario">
          Página do campeonato
        </Link>
        <Link to={`/drafts?campeonatoId=${id}`} className="botao-secundario">
          Drafts do campeonato
        </Link>
      </div>
    </main>
  );
}
