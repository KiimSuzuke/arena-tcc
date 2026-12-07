import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import GradeCampeoes from "../../components/lol/GradeCampeoes";
import { mensagemErro, requisitar } from "../../services/api";
import { POSICOES, listarCampeoesArena } from "../../services/CampeoesService";
import { acaoDraft, consultarDraft } from "../../services/DraftService";
import "../../styles/LolArena.css";

const LADOS = ["AZUL", "VERMELHO"];
const NOME_POSICAO = Object.fromEntries(POSICOES.map((p) => [p.codigo, p.nome]));
const INTERVALO_ATUALIZACAO = 2000;

const urlRetrato = (id) =>
  `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${id}_0.jpg`;

function ladoCss(lado) {
  return lado === "AZUL" ? "azul" : "vermelho";
}

export default function DraftArena() {
  const { id } = useParams();
  return <PaginaDraft key={id} draftId={id} />;
}

function PaginaDraft({ draftId }) {
  const navigate = useNavigate();
  const [estado, setEstado] = useState(null);
  const [campeoes, setCampeoes] = useState([]);
  const [erro, setErro] = useState("");
  const [erroAcao, setErroAcao] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [selecionado, setSelecionado] = useState(null);
  const [posicaoPick, setPosicaoPick] = useState("");
  const [diferencaRelogio, setDiferencaRelogio] = useState(0);
  const [agora, setAgora] = useState(() => Date.now());
  const ultimoPrazoVencido = useRef(null);

  const aplicarEstado = useCallback((resposta) => {
    setEstado(resposta);
    setDiferencaRelogio(new Date(resposta.draft.servidorAgora).getTime() - Date.now());
  }, []);

  const atualizar = useCallback(
    async (signal) => {
      try {
        aplicarEstado(await consultarDraft(draftId, signal));
        setErro("");
      } catch (error) {
        if (!signal?.aborted) setErro(mensagemErro(error));
      }
    },
    [draftId, aplicarEstado]
  );

  // Catálogo (uma vez) e estado inicial.
  useEffect(() => {
    const controller = new AbortController();

    listarCampeoesArena(controller.signal)
      .then((resposta) => setCampeoes(resposta.campeoes))
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    consultarDraft(draftId, controller.signal)
      .then(aplicarEstado)
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, [draftId, aplicarEstado]);

  const status = estado?.draft.status;
  const jogoPendente = estado?.draft.jogo.status === "pendente";

  // Acompanhamento ao vivo enquanto o Draft não termina.
  useEffect(() => {
    if (!status || (status === "concluido" && !jogoPendente)) return undefined;

    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") atualizar(controller.signal);
    }, INTERVALO_ATUALIZACAO);

    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [status, jogoPendente, atualizar]);

  // Relógio local (ajustado ao horário do servidor).
  useEffect(() => {
    if (status !== "em_andamento") return undefined;
    const timer = window.setInterval(() => setAgora(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [status]);

  const draft = estado?.draft;
  const sequencia = useMemo(() => estado?.sequencia ?? [], [estado]);
  const etapa =
    draft && draft.acaoAtual <= sequencia.length ? sequencia[draft.acaoAtual - 1] : null;

  const prazo = draft?.prazoEm ? new Date(draft.prazoEm).getTime() : null;
  const restante =
    prazo && status === "em_andamento"
      ? Math.max(0, Math.ceil((prazo - (agora + diferencaRelogio)) / 1000))
      : null;

  // Quando o tempo acaba, o servidor aplica a regra na próxima consulta.
  useEffect(() => {
    if (restante === 0 && draft?.prazoEm && ultimoPrazoVencido.current !== draft.prazoEm) {
      ultimoPrazoVencido.current = draft.prazoEm;
      const timer = window.setTimeout(() => atualizar(), 400);
      return () => window.clearTimeout(timer);
    }

    return undefined;
  }, [restante, draft?.prazoEm, atualizar]);

  const acoes = useMemo(() => draft?.acoes ?? [], [draft]);

  const usos = useMemo(
    () =>
      Object.fromEntries(
        acoes.filter((a) => a.campeaoId).map((a) => [a.campeaoId, a.tipo === "BAN" ? "ban" : "pick"])
      ),
    [acoes]
  );

  const picks = useMemo(() => {
    const mapa = { AZUL: {}, VERMELHO: {} };
    acoes.filter((a) => a.tipo === "PICK").forEach((a) => (mapa[a.lado][a.posicao] = a));
    return mapa;
  }, [acoes]);

  const posicoesLivres = etapa?.tipo === "PICK"
    ? POSICOES.map((p) => p.codigo).filter((p) => !picks[etapa.lado][p])
    : [];

  // Organizador conduz tudo; cada capitão escolhe na vez do próprio lado.
  const ladosCapitao = estado?.ladosCapitao ?? [];
  const podeEscolher = Boolean(estado?.podeGerenciar || ladosCapitao.length > 0);
  const podeAgir =
    Boolean(estado?.podeGerenciar || (etapa && ladosCapitao.includes(etapa.lado))) &&
    status === "em_andamento" && Boolean(etapa) && !ocupado;

  async function executar(acao, corpo) {
    setOcupado(true);
    setErroAcao("");

    try {
      aplicarEstado(await acaoDraft(draftId, acao, corpo));
      return true;
    } catch (error) {
      setErroAcao(mensagemErro(error));
      atualizar();
      return false;
    } finally {
      setOcupado(false);
    }
  }

  function escolher(campeao) {
    setSelecionado(campeao);

    if (etapa?.tipo === "PICK") {
      const livres = POSICOES.map((p) => p.codigo).filter((p) => !picks[etapa.lado][p]);
      setPosicaoPick(livres.find((p) => campeao.posicoes.includes(p)) ?? livres[0] ?? "");
    }
  }

  async function confirmar() {
    if (!selecionado || !etapa) return;

    const ok = await executar("acoes", {
      ordem: draft.acaoAtual,
      campeaoId: selecionado.id,
      posicao: etapa.tipo === "PICK" ? posicaoPick : null,
    });

    if (ok) {
      setSelecionado(null);
      setPosicaoPick("");
    }
  }

  if (erro && !estado) {
    return (
      <main className="lol-pagina">
        <p className="lol-erro" role="alert">{erro}</p>
        <Link to="/drafts" className="botao-secundario">Ver Drafts</Link>
      </main>
    );
  }

  if (!estado) {
    return (
      <main className="lol-pagina">
        <p role="status">Carregando Draft...</p>
      </main>
    );
  }

  const linkPartida = `/campeonatos/${draft.campeonato.id}/partidas/${draft.partida.id}`;
  const equipe = { AZUL: draft.azul, VERMELHO: draft.vermelho };

  return (
    <main className="lol-pagina">
      <div className="titulo-pagina">
        <p className="categoria">
          CHAMPION SELECT · {draft.campeonato.nome.toUpperCase()}
        </p>
        <h1>
          {draft.azul.sigla} × {draft.vermelho.sigla} — Jogo {draft.jogo.numero}
        </h1>
        <p>
          Rodada {draft.partida.rodada} · Série {draft.partida.formatoSerie} ·{" "}
          <Link to={linkPartida}>voltar à partida</Link>
        </p>
      </div>

      {erro && <p className="lol-erro" role="alert">{erro}</p>}

      <Cabecalho draft={draft} etapa={etapa} restante={restante} />

      {status === "preparando" ? (
        <Preparacao
          draft={draft}
          podeGerenciar={estado.podeGerenciar}
          ocupado={ocupado}
          erroAcao={erroAcao}
          executar={executar}
          regra={estado.regraExpiracao}
        />
      ) : (
        <>
          <Bans sequencia={sequencia} acoes={acoes} acaoAtual={status === "concluido" ? 0 : draft.acaoAtual} />

          {status === "concluido" ? (
            <Resumo
              draft={draft}
              picks={picks}
              equipe={equipe}
              acoes={acoes}
              podeTrocar={estado.podeGerenciar && jogoPendente}
              ocupado={ocupado}
              executar={executar}
              erroAcao={erroAcao}
              linkPartida={linkPartida}
            />
          ) : (
            <>
              <div className="dr-mesa">
                <Time
                  lado="AZUL"
                  draft={draft}
                  picks={picks}
                  etapa={etapa}
                  posicaoDestacada={etapa?.lado === "AZUL" ? posicaoPick : ""}
                />

                <section className="dr-centro-mesa" aria-label="Seleção de campeões">
                  {status === "pausado" && (
                    <p className="dr-aviso" role="status">
                      <strong>Draft pausado.</strong> {draft.motivoPausa}
                    </p>
                  )}

                  {podeEscolher ? (
                    <>
                      {!estado.podeGerenciar && etapa && !ladosCapitao.includes(etapa.lado) && (
                        <p className="dr-aviso" role="status">
                          Vez do time {equipe[etapa.lado].sigla}. Você escolhe quando for a vez do seu lado.
                        </p>
                      )}
                      {etapa && (estado.podeGerenciar || ladosCapitao.includes(etapa.lado)) && (
                        <div className="dr-confirmacao" aria-live="polite">
                          {selecionado ? (
                            <img src={selecionado.imagem} alt="" />
                          ) : null}

                          <div className="dr-confirmacao-texto">
                            <strong>
                              {etapa.tipo === "BAN" ? "Ban" : "Pick"} do lado{" "}
                              {etapa.lado === "AZUL" ? "azul" : "vermelho"} ({equipe[etapa.lado].sigla})
                            </strong>
                            <small>
                              {selecionado
                                ? selecionado.nome
                                : "Escolha um campeão na lista abaixo."}
                            </small>
                          </div>

                          {etapa.tipo === "PICK" && (
                            <>
                              <label className="lol-sr" htmlFor="dr-posicao">Posição do pick</label>
                              <select
                                id="dr-posicao"
                                className="lol-select"
                                value={posicaoPick}
                                onChange={(evento) => setPosicaoPick(evento.target.value)}
                              >
                                <option value="">Posição</option>
                                {posicoesLivres.map((p) => (
                                  <option key={p} value={p}>{NOME_POSICAO[p]}</option>
                                ))}
                              </select>
                            </>
                          )}

                          <button
                            type="button"
                            className="botao-primario"
                            disabled={
                              !podeAgir ||
                              !selecionado ||
                              (etapa.tipo === "PICK" && !posicaoPick)
                            }
                            onClick={confirmar}
                          >
                            {ocupado ? "Salvando..." : etapa.tipo === "BAN" ? "Confirmar ban" : "Confirmar pick"}
                          </button>
                        </div>
                      )}

                      {erroAcao && <p className="lol-erro" role="alert">{erroAcao}</p>}
                    </>
                  ) : (
                    <p className="dr-aviso">
                      Acompanhando ao vivo. Os capitães (ou o organizador) fazem os bans e
                      picks, e eles aparecem aqui automaticamente.
                    </p>
                  )}

                  <GradeCampeoes
                    campeoes={campeoes}
                    usos={usos}
                    selecionadoId={selecionado?.id}
                    onEscolher={escolher}
                    bloqueada={!podeAgir}
                  />
                </section>

                <Time
                  lado="VERMELHO"
                  draft={draft}
                  picks={picks}
                  etapa={etapa}
                  posicaoDestacada={etapa?.lado === "VERMELHO" ? posicaoPick : ""}
                />
              </div>

              {estado.podeGerenciar && (
                <div className="dr-controles">
                  {status === "em_andamento" ? (
                    <button type="button" className="botao-secundario" disabled={ocupado} onClick={() => executar("pausar")}>
                      Pausar
                    </button>
                  ) : (
                    <button type="button" className="botao-primario" disabled={ocupado} onClick={() => executar("retomar")}>
                      Retomar
                    </button>
                  )}

                  <button
                    type="button"
                    className="botao-secundario"
                    disabled={ocupado || draft.acaoAtual <= 1}
                    onClick={() => {
                      if (window.confirm("Desfazer a última ação? O Draft ficará pausado.")) {
                        executar("desfazer");
                      }
                    }}
                  >
                    Desfazer última ação
                  </button>

                  <button
                    type="button"
                    className="botao-perigo"
                    disabled={ocupado}
                    onClick={async () => {
                      if (!window.confirm("Cancelar este Draft? Os bans e picks feitos serão descartados.")) return;
                      try {
                        const r = await requisitar(`/drafts/${draftId}/cancelar`, { metodo: "POST", corpo: {} });
                        navigate(`/campeonatos/${r.campeonatoId}/partidas/${r.partidaId}`);
                      } catch (error) {
                        setErroAcao(mensagemErro(error));
                      }
                    }}
                  >
                    Cancelar Draft
                  </button>

                  <small style={{ alignSelf: "center", color: "#b5b7c5" }}>{estado.regraExpiracao}</small>
                </div>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}

function Cabecalho({ draft, etapa, restante }) {
  const textoVez =
    draft.status === "concluido"
      ? "Draft concluído"
      : draft.status === "preparando"
        ? "Preparação"
        : etapa
          ? `${etapa.tipo === "BAN" ? "Ban" : "Pick"} · lado ${etapa.lado === "AZUL" ? "azul" : "vermelho"}`
          : "";

  const classeVez =
    draft.status === "em_andamento" || draft.status === "pausado"
      ? ladoCss(etapa?.lado)
      : "neutro";

  return (
    <header className="dr-cabecalho">
      <div className="dr-equipe-titulo azul">
        <span className="dr-sigla">{draft.azul.sigla}</span>
        <div>
          <small>LADO AZUL</small>
          <strong>{draft.azul.nome}</strong>
        </div>
      </div>

      <div className="dr-centro">
        <span className="dr-fase">
          {draft.status === "em_andamento" || draft.status === "pausado"
            ? `${etapa?.fase ?? ""} · ${draft.acaoAtual}/20`
            : `Tempo por ação: ${draft.segundosPorAcao}s`}
        </span>

        <span
          className="dr-relogio"
          data-urgente={restante !== null && restante <= 5}
          role="timer"
          aria-live="off"
        >
          {draft.status === "em_andamento" && restante !== null
            ? `${Math.floor(restante / 60)}:${String(restante % 60).padStart(2, "0")}`
            : draft.status === "pausado"
              ? "⏸"
              : draft.status === "concluido"
                ? "✓"
                : "—"}
        </span>

        <span className={`dr-vez ${classeVez}`}>{textoVez}</span>
      </div>

      <div className="dr-equipe-titulo vermelho">
        <span className="dr-sigla">{draft.vermelho.sigla}</span>
        <div>
          <small>LADO VERMELHO</small>
          <strong>{draft.vermelho.nome}</strong>
        </div>
      </div>
    </header>
  );
}

function Bans({ sequencia, acoes, acaoAtual }) {
  const porOrdem = Object.fromEntries(acoes.map((a) => [a.ordem, a]));

  return (
    <div className="dr-bans" aria-label="Bans">
      {LADOS.map((lado) => (
        <div key={lado} className="dr-bans-lado" aria-label={`Bans do lado ${lado === "AZUL" ? "azul" : "vermelho"}`}>
          {sequencia
            .filter((e) => e.tipo === "BAN" && e.lado === lado)
            .map((e) => {
              const acao = porOrdem[e.ordem];

              return (
                <span
                  key={e.ordem}
                  className="dr-ban"
                  data-preenchido={Boolean(acao?.campeaoId)}
                  data-atual={e.ordem === acaoAtual}
                  title={acao ? (acao.campeaoNome ?? "Sem ban (tempo esgotado)") : `Ban ${e.ordem}`}
                >
                  {acao?.imagem ? (
                    <img src={acao.imagem} alt={acao.campeaoNome} />
                  ) : acao?.expirou ? (
                    "—"
                  ) : null}
                </span>
              );
            })}
        </div>
      ))}
    </div>
  );
}

function Time({ lado, draft, picks, etapa, posicaoDestacada }) {
  return (
    <section className={`dr-time ${ladoCss(lado)}`} aria-label={`Time ${lado === "AZUL" ? "azul" : "vermelho"}`}>
      {POSICOES.map(({ codigo, nome }) => {
        const jogador = draft.jogadores.find((j) => j.lado === lado && j.posicao === codigo);
        const pick = picks[lado][codigo];
        const atual =
          etapa?.tipo === "PICK" && etapa.lado === lado && !pick &&
          (posicaoDestacada ? posicaoDestacada === codigo : false);

        return (
          <article key={codigo} className="dr-slot" data-atual={atual}>
            {pick && (
              <span
                className="dr-slot-fundo"
                style={{ backgroundImage: `url(${urlRetrato(pick.campeaoId)})` }}
              />
            )}

            <span className="dr-slot-retrato">
              {pick ? <img src={pick.imagem} alt="" /> : codigo}
            </span>

            <div>
              <span className="dr-slot-posicao">{nome.toUpperCase()}</span>
              <span className="dr-slot-jogador">{jogador?.nome ?? "Sem jogador"}</span>
              <span className="dr-slot-campeao">{pick?.campeaoNome ?? "—"}</span>
            </div>
          </article>
        );
      })}
    </section>
  );
}

function Preparacao({ draft, podeGerenciar, ocupado, erroAcao, executar, regra }) {
  const [segundos, setSegundos] = useState(String(draft.segundosPorAcao));

  if (!podeGerenciar) {
    return (
      <p className="dr-aviso" style={{ marginTop: 16 }}>
        Aguardando o organizador escalar os jogadores e iniciar o Draft.
        Esta página atualiza sozinha.
      </p>
    );
  }

  return (
    <>
      <div className="dr-preparo">
        {LADOS.map((lado) => {
          const time = lado === "AZUL" ? draft.azul : draft.vermelho;
          const elenco = draft.elencos[lado];

          return (
            <section key={lado} className={`dr-preparo-lado ${ladoCss(lado)}`}>
              <h3>{time.nome}</h3>

              {elenco.length === 0 && (
                <p className="estado-vazio">Esta equipe ainda não tem integrantes ativos.</p>
              )}

              {POSICOES.map(({ codigo, nome }) => {
                const vaga = draft.jogadores.find((j) => j.lado === lado && j.posicao === codigo);

                return (
                  <label key={codigo} className="dr-preparo-linha">
                    <span>{nome.toUpperCase()}</span>
                    <select
                      className="lol-select"
                      disabled={ocupado}
                      value={vaga?.usuarioId ?? ""}
                      onChange={(evento) =>
                        executar("jogadores", {
                          lado,
                          posicao: codigo,
                          usuarioId: evento.target.value ? Number(evento.target.value) : null,
                        })
                      }
                    >
                      <option value="">Sem jogador</option>
                      {elenco.map((membro) => (
                        <option key={membro.usuarioId} value={membro.usuarioId}>
                          {membro.nome}
                          {membro.posicao ? ` (${membro.posicao})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </section>
          );
        })}
      </div>

      <div className="dr-controles">
        <label className="dr-preparo-linha" style={{ gridTemplateColumns: "auto 120px" }}>
          <span>SEGUNDOS POR AÇÃO</span>
          <input
            className="lol-select"
            type="number"
            min="10"
            max="300"
            value={segundos}
            onChange={(evento) => setSegundos(evento.target.value)}
            onBlur={() => {
              if (Number(segundos) !== draft.segundosPorAcao) {
                executar("configurar", { segundosPorAcao: Number(segundos) });
              }
            }}
          />
        </label>

        <button
          type="button"
          className="botao-primario"
          disabled={ocupado}
          onClick={() => executar("iniciar")}
        >
          Iniciar Draft
        </button>
      </div>

      <p className="dr-aviso" style={{ marginTop: 12 }}>
        <strong>Regra de tempo:</strong> {regra}
      </p>

      {erroAcao && <p className="lol-erro" role="alert">{erroAcao}</p>}
    </>
  );
}

function Resumo({ draft, picks, equipe, acoes, podeTrocar, ocupado, executar, erroAcao, linkPartida }) {
  const [troca, setTroca] = useState({ lado: "AZUL", a: "TOP", b: "JGL" });
  const [copiado, setCopiado] = useState("");

  const roteiro = acoes
    .map(
      (a) =>
        `${a.ordem}. ${a.tipo === "BAN" ? "Ban" : "Pick"} ${equipe[a.lado].sigla} (${a.lado === "AZUL" ? "azul" : "vermelho"}): ` +
        (a.campeaoNome ?? "sem ban") +
        (a.posicao ? ` — ${NOME_POSICAO[a.posicao]}` : "")
    )
    .join("\n");

  async function copiar() {
    try {
      await navigator.clipboard.writeText(
        `ARENA · ${draft.campeonato.nome} · ${draft.azul.sigla} x ${draft.vermelho.sigla} · Jogo ${draft.jogo.numero}\n${roteiro}`
      );
      setCopiado("Roteiro copiado.");
    } catch {
      setCopiado("Não foi possível copiar automaticamente. Selecione o texto da lista.");
    }
  }

  return (
    <div className="dr-resumo">
      <div className="dr-resumo-times">
        {LADOS.map((lado) => (
          <section key={lado} className={`dr-resumo-time ${ladoCss(lado)}`}>
            <h3>
              {equipe[lado].nome} <small>· lado {lado === "AZUL" ? "azul" : "vermelho"}</small>
            </h3>

            <div className="dr-cartas">
              {POSICOES.map(({ codigo, nome }) => {
                const pick = picks[lado][codigo];
                const jogador = draft.jogadores.find((j) => j.lado === lado && j.posicao === codigo);

                return (
                  <figure key={codigo} className="dr-carta">
                    {pick && <img src={urlRetrato(pick.campeaoId)} alt="" loading="lazy" />}
                    <figcaption title={nome}>
                      <span>{codigo === "AD" ? "ADC" : codigo}</span>
                      <strong>{pick?.campeaoNome ?? "—"}</strong>
                      {jogador?.nome ?? "Sem jogador"}
                    </figcaption>
                  </figure>
                );
              })}
            </div>

            <div className="dr-resumo-bans">
              Bans:
              {acoes
                .filter((a) => a.tipo === "BAN" && a.lado === lado)
                .map((a) => (
                  <span key={a.ordem} className="dr-ban" data-preenchido={Boolean(a.campeaoId)} title={a.campeaoNome ?? "Sem ban"}>
                    {a.imagem ? <img src={a.imagem} alt={a.campeaoNome} /> : "—"}
                  </span>
                ))}
            </div>
          </section>
        ))}
      </div>

      <section className="dr-roteiro">
        <h3>Ordem do Draft (para reproduzir no cliente do LoL)</h3>
        <ol>
          {acoes.map((a) => (
            <li key={a.ordem}>
              {a.tipo === "BAN" ? "Ban" : "Pick"}{" "}
              <span className={ladoCss(a.lado)}>{equipe[a.lado].sigla}</span>:{" "}
              {a.campeaoNome ?? "sem ban (tempo esgotado)"}
              {a.posicao ? ` — ${NOME_POSICAO[a.posicao]}` : ""}
            </li>
          ))}
        </ol>

        <div className="lol-linha-acoes" style={{ marginTop: 12 }}>
          <button type="button" className="botao-secundario" onClick={copiar}>
            Copiar roteiro
          </button>
          <Link to={linkPartida} className="botao-primario">
            Voltar à partida
          </Link>
          {copiado && <span role="status">{copiado}</span>}
        </div>
      </section>

      {podeTrocar && (
        <section className="dr-roteiro">
          <h3>Trocar posições (troca de rotas)</h3>
          <div className="lol-linha-acoes">
            <select className="lol-select" value={troca.lado} onChange={(e) => setTroca({ ...troca, lado: e.target.value })}>
              <option value="AZUL">Lado azul</option>
              <option value="VERMELHO">Lado vermelho</option>
            </select>
            {["a", "b"].map((campo) => (
              <select
                key={campo}
                className="lol-select"
                value={troca[campo]}
                onChange={(e) => setTroca({ ...troca, [campo]: e.target.value })}
              >
                {POSICOES.map((p) => (
                  <option key={p.codigo} value={p.codigo}>{p.nome}</option>
                ))}
              </select>
            ))}
            <button
              type="button"
              className="botao-secundario"
              disabled={ocupado || troca.a === troca.b}
              onClick={() =>
                executar("trocar-posicoes", { lado: troca.lado, posicaoA: troca.a, posicaoB: troca.b })
              }
            >
              Trocar
            </button>
            <button
              type="button"
              className="botao-secundario"
              disabled={ocupado}
              onClick={() => {
                if (window.confirm("Reabrir o Draft desfazendo o último pick?")) executar("desfazer");
              }}
            >
              Desfazer último pick
            </button>
          </div>
          {erroAcao && <p className="lol-erro" role="alert">{erroAcao}</p>}
        </section>
      )}
    </div>
  );
}
