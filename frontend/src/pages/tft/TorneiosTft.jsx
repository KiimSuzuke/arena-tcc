import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import CabecalhoTft from "../../components/tft/CabecalhoTft";
import { useConta } from "../../context/ContaContext";
import { mensagemErro } from "../../services/api";
import { consultarConta } from "../../services/ContaService";
import {
  cancelarInscricaoTft,
  consultarRankingTft,
  consultarTorneioTft,
  excluirRodadaTft,
  gerarRodadaTft,
  inscreverTft,
  listarTorneiosTft,
  pontosTft,
  registrarResultadoTft,
  removerJogadorTft,
} from "../../services/TftService";
import "../../styles/LolArena.css";
import "../../styles/TftArena.css";

const dataHora = (valor) =>
  valor
    ? new Date(valor).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
    : "a definir";

function Colocacao({ valor }) {
  return (
    <span className="tft-colocacao" data-top4={valor <= 4} data-vitoria={valor === 1} title={`${valor}º lugar`}>
      {valor}
    </span>
  );
}

// -------------------------------------------------------------------------
// Torneio de TFT completo (página do campeonato): inscrição, classificação,
// rodadas com lobbies e, para organizadores, a gestão das rodadas.
// -------------------------------------------------------------------------
export function TorneioTft({ campeonatoId, versao = 0, onAlterado }) {
  const [torneio, setTorneio] = useState(null);
  const [erro, setErro] = useState("");
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    consultarTorneioTft(campeonatoId, controle.signal)
      .then((dados) => {
        setTorneio(dados);
        setErro("");
      })
      .catch((error) => {
        if (!controle.signal.aborted) setErro(mensagemErro(error));
      });
    return () => controle.abort();
  }, [campeonatoId, versao, recarga]);

  const recarregar = useCallback(() => {
    setRecarga((n) => n + 1);
    onAlterado?.();
  }, [onAlterado]);

  if (erro) return <p className="lol-erro" role="alert">{erro}</p>;
  if (!torneio) return <p role="status">Carregando torneio…</p>;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 22 }}>
      <Inscricao torneio={torneio} onAlterado={recarregar} />
      <Classificacao torneio={torneio} onAlterado={recarregar} />
      <Rodadas torneio={torneio} onAlterado={recarregar} />
      <Regras />
    </div>
  );
}

function Inscricao({ torneio, onAlterado }) {
  const { usuario } = useConta();
  const [riotId, setRiotId] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [enviando, setEnviando] = useState(false);
  const abertas = torneio.status === "Inscrições abertas";
  const vagas = torneio.limite - torneio.classificacao.length;

  useEffect(() => {
    if (!usuario || torneio.inscrito) return undefined;
    const controle = new AbortController();
    consultarConta(controle.signal)
      .then((conta) => setRiotId((atual) => atual || conta?.perfil?.riotId || conta?.riotId || ""))
      .catch(() => null);
    return () => controle.abort();
  }, [usuario, torneio.inscrito]);

  async function inscrever(evento) {
    evento.preventDefault();
    setEnviando(true);
    setMensagem("");
    try {
      const resposta = await inscreverTft(torneio.id, riotId.trim());
      setMensagem(resposta.mensagem);
      onAlterado();
    } catch (error) {
      setMensagem(mensagemErro(error));
    } finally {
      setEnviando(false);
    }
  }

  async function cancelar() {
    setEnviando(true);
    setMensagem("");
    try {
      const resposta = await cancelarInscricaoTft(torneio.id);
      setMensagem(resposta.mensagem);
      onAlterado();
    } catch (error) {
      setMensagem(mensagemErro(error));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="tft-caixa" aria-labelledby="tft-titulo-inscricao">
      <h2 id="tft-titulo-inscricao">Inscrição</h2>
      <p className="tft-meta" style={{ fontSize: "0.85rem" }}>
        {torneio.status} · {torneio.classificacao.length}/{torneio.limite} jogadores · início {dataHora(torneio.inicioEm)}
      </p>

      {torneio.inscrito ? (
        <div className="lol-linha-acoes" style={{ marginTop: 10 }}>
          <span className="tft-status" data-ok="true">Você está inscrito</span>
          {torneio.rodadas.length === 0 && (
            <button type="button" className="botao-secundario" onClick={cancelar} disabled={enviando}>
              Cancelar inscrição
            </button>
          )}
        </div>
      ) : !usuario ? (
        <p style={{ marginTop: 10 }}>
          <Link to="/login">Entre na sua conta</Link> para se inscrever.
        </p>
      ) : abertas && vagas > 0 ? (
        <form className="tft-formulario" onSubmit={inscrever} style={{ marginTop: 10 }}>
          <label htmlFor={`tft-riot-${torneio.id}`}>Seu Riot ID</label>
          <input
            id={`tft-riot-${torneio.id}`}
            className="lol-busca"
            value={riotId}
            onChange={(e) => setRiotId(e.target.value)}
            placeholder="Nome#BR1"
            required
            minLength={6}
            maxLength={22}
            autoComplete="off"
          />
          <button type="submit" className="botao-primario" disabled={enviando}>
            {enviando ? "Inscrevendo…" : "Inscrever-se"}
          </button>
        </form>
      ) : (
        <p style={{ marginTop: 10 }}>
          {abertas ? "As vagas acabaram." : "As inscrições não estão abertas."}
        </p>
      )}

      {mensagem && <p role="status" style={{ marginTop: 10 }}>{mensagem}</p>}
    </section>
  );
}

function Classificacao({ torneio, onAlterado }) {
  const [mensagem, setMensagem] = useState("");

  async function remover(jogador) {
    setMensagem("");
    try {
      const resposta = await removerJogadorTft(torneio.id, jogador.usuarioId);
      setMensagem(resposta.mensagem);
      onAlterado();
    } catch (error) {
      setMensagem(mensagemErro(error));
    }
  }

  return (
    <section aria-labelledby="tft-titulo-classificacao">
      <h2 id="tft-titulo-classificacao">Classificação</h2>
      {torneio.classificacao.length === 0 ? (
        <p>Nenhum jogador inscrito ainda.</p>
      ) : (
        <div className="tft-tabela-caixa">
          <table className="tft-tabela">
            <caption className="sr-only">
              Classificação por pontos (1º lugar = 8 pontos … 8º = 1). Desempate: top 4, vitórias e última partida.
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Jogador</th>
                <th scope="col" className="numero">Pontos</th>
                <th scope="col" className="numero">Partidas</th>
                <th scope="col" className="numero">Top 4</th>
                <th scope="col" className="numero">Vitórias</th>
                <th scope="col" className="numero">Média</th>
                <th scope="col">Colocações</th>
                {torneio.podeGerenciar && <th scope="col"><span className="sr-only">Ações</span></th>}
              </tr>
            </thead>
            <tbody>
              {torneio.classificacao.map((j) => (
                <tr key={j.usuarioId}>
                  <td>{j.posicao}º</td>
                  <td>
                    <Link to={`/jogadores/${j.usuarioId}`}>{j.nome}</Link>
                    <div className="tft-meta">{j.riotId}</div>
                  </td>
                  <td className="numero"><strong>{j.pontos}</strong></td>
                  <td className="numero">{j.partidas}</td>
                  <td className="numero">{j.top4}</td>
                  <td className="numero">{j.vitorias}</td>
                  <td className="numero">
                    {j.media == null ? "—" : Number(j.media).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}
                  </td>
                  <td>
                    <span className="tft-colocacoes">
                      {j.historico.map((h) => <Colocacao key={h.rodada} valor={h.colocacao} />)}
                    </span>
                  </td>
                  {torneio.podeGerenciar && (
                    <td>
                      {j.partidas === 0 && torneio.rodadas.length === 0 && (
                        <button type="button" className="botao-secundario" onClick={() => remover(j)}>
                          Remover<span className="sr-only"> {j.nome}</span>
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {mensagem && <p role="status">{mensagem}</p>}
    </section>
  );
}

function Rodadas({ torneio, onAlterado }) {
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const ultima = torneio.rodadas.at(-1);
  const pendente = ultima?.lobbies.some((l) => !l.completo);

  async function acao(fn) {
    setOcupado(true);
    setMensagem("");
    try {
      const resposta = await fn();
      setMensagem(resposta.mensagem);
      onAlterado();
    } catch (error) {
      setMensagem(mensagemErro(error));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section aria-labelledby="tft-titulo-rodadas">
      <h2 id="tft-titulo-rodadas">Rodadas e lobbies</h2>

      {torneio.podeGerenciar && (
        <div className="tft-caixa" style={{ marginBottom: 14 }}>
          <h3>Organização</h3>
          <p className="tft-meta" style={{ fontSize: "0.85rem", marginBottom: 10 }}>
            A 1ª rodada sorteia os lobbies (até 8 jogadores cada). As seguintes distribuem os jogadores pela
            classificação, em serpentina, para equilibrar os lobbies. Registre o resultado de todos os lobbies
            antes de gerar a próxima rodada.
          </p>
          <div className="lol-linha-acoes">
            <button
              type="button"
              className="botao-primario"
              disabled={ocupado || pendente || torneio.classificacao.length < 2}
              onClick={() => acao(() => gerarRodadaTft(torneio.id))}
            >
              Gerar rodada {(ultima?.numero ?? 0) + 1}
            </button>
            {ultima && (
              <button
                type="button"
                className="botao-secundario"
                disabled={ocupado}
                onClick={() => acao(() => excluirRodadaTft(torneio.id, ultima.numero))}
              >
                Excluir rodada {ultima.numero}
              </button>
            )}
          </div>
          {mensagem && <p role="status" style={{ marginTop: 10 }}>{mensagem}</p>}
        </div>
      )}

      {torneio.rodadas.length === 0 ? (
        <p>As rodadas aparecem aqui quando a organização gerar os lobbies.</p>
      ) : (
        [...torneio.rodadas].reverse().map((rodada) => (
          <div key={rodada.numero} style={{ marginBottom: 18 }}>
            <h3>Rodada {rodada.numero}</h3>
            <div className="tft-lobbies">
              {rodada.lobbies.map((lobby) => (
                <Lobby
                  key={`${lobby.id}-${lobby.jogadores.map((j) => j.colocacao ?? 0).join(".")}`}
                  lobby={lobby}
                  podeGerenciar={torneio.podeGerenciar}
                  onAlterado={onAlterado}
                />
              ))}
            </div>
          </div>
        ))
      )}
    </section>
  );
}

function Lobby({ lobby, podeGerenciar, onAlterado }) {
  const [editando, setEditando] = useState(false);
  const [ordem, setOrdem] = useState(() => lobby.jogadores.map((j) => j.usuarioId));
  const [mensagem, setMensagem] = useState("");
  const nomes = useMemo(() => new Map(lobby.jogadores.map((j) => [j.usuarioId, j.nome])), [lobby]);

  function mover(indice, passo) {
    setOrdem((atual) => {
      const nova = [...atual];
      const destino = indice + passo;
      [nova[indice], nova[destino]] = [nova[destino], nova[indice]];
      return nova;
    });
  }

  async function salvar() {
    setMensagem("");
    try {
      const resposta = await registrarResultadoTft(lobby.id, ordem);
      setMensagem(resposta.mensagem);
      setEditando(false);
      onAlterado();
    } catch (error) {
      setMensagem(mensagemErro(error));
    }
  }

  return (
    <article className="tft-lobby" aria-label={`Lobby ${lobby.numero}`}>
      <h4>
        Lobby {lobby.numero}
        <span className="tft-status" data-ok={lobby.completo}>{lobby.completo ? "Resultado salvo" : "Aguardando"}</span>
      </h4>

      {editando ? (
        <>
          <p className="tft-meta" style={{ marginBottom: 8 }}>Ordene do 1º ao último lugar.</p>
          <ol>
            {ordem.map((id, i) => (
              <li key={id}>
                <Colocacao valor={i + 1} />
                <span>{nomes.get(id)} <small className="tft-meta">+{pontosTft(i + 1)}</small></span>
                <span className="tft-lobby-ordenar">
                  <button type="button" disabled={i === 0} onClick={() => mover(i, -1)} aria-label={`Subir ${nomes.get(id)}`}>↑</button>
                  <button type="button" disabled={i === ordem.length - 1} onClick={() => mover(i, 1)} aria-label={`Descer ${nomes.get(id)}`}>↓</button>
                </span>
              </li>
            ))}
          </ol>
          <div className="lol-linha-acoes" style={{ marginTop: 10 }}>
            <button type="button" className="botao-primario" onClick={salvar}>Salvar resultado</button>
            <button type="button" className="botao-secundario" onClick={() => setEditando(false)}>Cancelar</button>
          </div>
        </>
      ) : (
        <>
          <ol>
            {lobby.jogadores.map((j) => (
              <li key={j.usuarioId}>
                {j.colocacao ? <Colocacao valor={j.colocacao} /> : <span className="tft-meta">—</span>}
                <span>{j.nome}</span>
                <span className="tft-meta">{j.pontos != null ? `+${j.pontos}` : ""}</span>
              </li>
            ))}
          </ol>
          {podeGerenciar && (
            <button type="button" className="botao-secundario" style={{ marginTop: 10 }} onClick={() => setEditando(true)}>
              {lobby.completo ? "Corrigir resultado" : "Registrar resultado"}
            </button>
          )}
        </>
      )}
      {mensagem && <p role="status" className="tft-meta">{mensagem}</p>}
    </article>
  );
}

function Regras() {
  return (
    <section className="tft-caixa" aria-labelledby="tft-titulo-regras">
      <h2 id="tft-titulo-regras">Como funciona</h2>
      <ul className="tft-texto" style={{ paddingLeft: 18, whiteSpace: "normal" }}>
        <li>Inscrição individual com o seu Riot ID. Cada partida é um lobby de até 8 jogadores.</li>
        <li>Pontos por colocação: 1º = 8, 2º = 7, 3º = 6, 4º = 5, 5º = 4, 6º = 3, 7º = 2, 8º = 1.</li>
        <li>Desempate: mais vezes no top 4, depois mais vitórias, depois a melhor colocação na última partida.</li>
        <li>A 1ª rodada é sorteada; nas seguintes os lobbies são montados pela classificação (serpentina).</li>
        <li>Resultados são lançados pela organização; prints da tela final podem ser pedidos para conferência.</li>
      </ul>
    </section>
  );
}

// -------------------------------------------------------------------------
// /torneios/tft/classificacao — torneios de TFT e ranking geral
// -------------------------------------------------------------------------
export default function ClassificacaoTft() {
  const [torneios, setTorneios] = useState(null);
  const [ranking, setRanking] = useState(null);
  const [erro, setErro] = useState("");
  const [parametros, setParametros] = useSearchParams();

  useEffect(() => {
    const controle = new AbortController();
    Promise.all([listarTorneiosTft(controle.signal), consultarRankingTft(controle.signal)])
      .then(([lista, geral]) => {
        setTorneios(lista);
        setRanking(geral);
      })
      .catch((error) => {
        if (!controle.signal.aborted) setErro(mensagemErro(error));
      });
    return () => controle.abort();
  }, []);

  const escolhido = Number(parametros.get("torneio")) || torneios?.[0]?.id || null;

  return (
    <main className="lol-pagina">
      <CabecalhoTft
        titulo="Torneios de TFT"
        descricao="Classificação por pontos, lobbies de cada rodada e o ranking geral de quem já jogou no ARENA."
      />

      {erro && <p className="lol-erro" role="alert">{erro}</p>}
      {!torneios && !erro && <p role="status">Carregando…</p>}

      {torneios && torneios.length === 0 && (
        <div className="tft-caixa">
          <p>Ainda não há torneios de TFT. Organizadores podem criar um em “Novo campeonato”, escolhendo Teamfight Tactics.</p>
          <p style={{ marginTop: 8 }}>
            <Link className="botao-primario" to="/campeonatos/novo?jogo=tft">Criar torneio de TFT</Link>
          </p>
        </div>
      )}

      {torneios && torneios.length > 0 && (
        <>
          <div className="lol-filtros">
            <label htmlFor="tft-escolha-torneio" style={{ fontWeight: 700 }}>Torneio</label>
            <select
              id="tft-escolha-torneio"
              className="lol-select"
              value={escolhido ?? ""}
              onChange={(e) => setParametros({ torneio: e.target.value })}
            >
              {torneios.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome} — {t.status} ({t.inscritos}/{t.limite})
                </option>
              ))}
            </select>
            {escolhido && (
              <Link className="botao-secundario" to={`/campeonatos/${escolhido}`}>Página do torneio</Link>
            )}
          </div>
          {escolhido && <TorneioTft key={escolhido} campeonatoId={escolhido} />}
        </>
      )}

      {ranking && (
        <section id="ranking" aria-labelledby="tft-titulo-ranking" style={{ marginTop: 30 }}>
          <h2 id="tft-titulo-ranking">Ranking geral de TFT</h2>
          {ranking.length === 0 ? (
            <p>O ranking aparece depois das primeiras partidas registradas.</p>
          ) : (
            <div className="tft-tabela-caixa">
              <table className="tft-tabela">
                <caption className="sr-only">Ranking geral por pontos em todos os torneios de TFT</caption>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Jogador</th>
                    <th scope="col" className="numero">Pontos</th>
                    <th scope="col" className="numero">Torneios</th>
                    <th scope="col" className="numero">Partidas</th>
                    <th scope="col" className="numero">Top 4</th>
                    <th scope="col" className="numero">Vitórias</th>
                    <th scope="col" className="numero">Média</th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.map((j, i) => (
                    <tr key={j.id}>
                      <td>{i + 1}º</td>
                      <td><Link to={`/jogadores/${j.id}`}>{j.nome}</Link></td>
                      <td className="numero"><strong>{j.pontos}</strong></td>
                      <td className="numero">{j.torneios}</td>
                      <td className="numero">{j.partidas}</td>
                      <td className="numero">
                        {j.top4} ({Math.round((j.top4 / Math.max(j.partidas, 1)) * 100)}%)
                      </td>
                      <td className="numero">{j.vitorias}</td>
                      <td className="numero">
                        {Number(j.media).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

// -------------------------------------------------------------------------
// /torneios/tft/inscricao — torneios com inscrições abertas
// -------------------------------------------------------------------------
export function InscricaoTft() {
  const [torneios, setTorneios] = useState(null);
  const [erro, setErro] = useState("");
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    listarTorneiosTft(controle.signal)
      .then(setTorneios)
      .catch((error) => {
        if (!controle.signal.aborted) setErro(mensagemErro(error));
      });
    return () => controle.abort();
  }, [versao]);

  const abertos = torneios?.filter((t) => t.status === "Inscrições abertas") ?? [];
  const meus = torneios?.filter((t) => t.inscrito && t.status !== "Inscrições abertas") ?? [];

  return (
    <main className="lol-pagina">
      <CabecalhoTft
        titulo="Inscrição no TFT"
        descricao="No TFT a inscrição é individual: escolha o torneio, informe o seu Riot ID e pronto."
      />

      {erro && <p className="lol-erro" role="alert">{erro}</p>}
      {!torneios && !erro && <p role="status">Carregando torneios…</p>}

      {torneios && abertos.length === 0 && (
        <div className="tft-caixa">
          <p>Nenhum torneio de TFT com inscrições abertas agora.</p>
          <p style={{ marginTop: 8 }}>
            <Link to="/torneios/tft/classificacao">Ver torneios e ranking</Link>
          </p>
        </div>
      )}

      <div className="tft-torneios">
        {abertos.map((t) => (
          <article key={t.id} className="tft-torneio">
            <h2 style={{ margin: 0, fontSize: "1.1rem" }}>{t.nome}</h2>
            <p className="tft-meta" style={{ fontSize: "0.85rem" }}>
              {t.inscritos}/{t.limite} jogadores · início {dataHora(t.inicioEm)}
              {t.formato ? ` · ${t.formato}` : ""}
            </p>
            {t.premiacao && <p className="tft-texto">Premiação: {t.premiacao}</p>}
            <TorneioInscricaoRapida id={t.id} onAlterado={() => setVersao((v) => v + 1)} />
            <Link to={`/campeonatos/${t.id}`}>Página do torneio →</Link>
          </article>
        ))}
      </div>

      {meus.length > 0 && (
        <section style={{ marginTop: 24 }} aria-labelledby="tft-titulo-meus">
          <h2 id="tft-titulo-meus">Seus torneios em andamento</h2>
          <ul>
            {meus.map((t) => (
              <li key={t.id}>
                <Link to={`/campeonatos/${t.id}`}>{t.nome}</Link> — {t.status}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function TorneioInscricaoRapida({ id, onAlterado }) {
  const [torneio, setTorneio] = useState(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    consultarTorneioTft(id, controle.signal).then(setTorneio).catch(() => null);
    return () => controle.abort();
  }, [id, versao]);

  if (!torneio) return null;
  return (
    <Inscricao
      torneio={torneio}
      onAlterado={() => {
        setVersao((v) => v + 1);
        onAlterado();
      }}
    />
  );
}
