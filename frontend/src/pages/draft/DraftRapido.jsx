import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { mensagemErro } from "../../services/api";
import { listarCampeoesArena, POSICOES } from "../../services/CampeoesService";
import { acaoSala, consultarSala, criarSala } from "../../services/PlataformaService";
import "../../styles/PlataformaArena.css";

const MODOS = [
  { id: "normal", nome: "Normal", ajuda: "Cada jogo começa do zero." },
  { id: "fearless", nome: "Fearless", ajuda: "Campeões escolhidos não podem ser usados de novo na série." },
  { id: "ironman", nome: "Ironman", ajuda: "Campeões escolhidos e banidos não voltam na série." },
];

const CHAVE_SALAS = "arena.salas";

function lerSalas() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_SALAS) ?? "{}");
  } catch {
    return {};
  }
}

function guardarSala(id, dados) {
  try {
    const salas = lerSalas();
    salas[id] = { ...dados, criadaEm: Date.now() };
    localStorage.setItem(CHAVE_SALAS, JSON.stringify(salas));
  } catch {
    // Sem armazenamento: os links continuam na tela até sair dela.
  }
}

const splash = (id) => `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${id}_0.jpg`;

// ---------------------------------------------------------------------------
// Criar sala
// ---------------------------------------------------------------------------
export default function DraftRapido() {
  const navigate = useNavigate();
  const [campeoes, setCampeoes] = useState([]);
  const [campos, setCampos] = useState({ nomeA: "", nomeB: "", modo: "normal", jogos: 1, segundos: 30 });
  const [desativados, setDesativados] = useState([]);
  const [mostrarDesativar, setMostrarDesativar] = useState(false);
  const [busca, setBusca] = useState("");
  const [estado, setEstado] = useState({ ocupado: false, erro: "" });

  useEffect(() => {
    const controller = new AbortController();
    listarCampeoesArena(controller.signal).then((r) => setCampeoes(r.campeoes)).catch(() => null);
    return () => controller.abort();
  }, []);

  async function criar(evento) {
    evento.preventDefault();
    setEstado({ ocupado: true, erro: "" });

    try {
      const sala = await criarSala({ ...campos, desativados });
      guardarSala(sala.id, { codigoA: sala.codigoA, codigoB: sala.codigoB });
      navigate(`/draft/${sala.id}?t=${sala.codigoA}&nova=1`);
    } catch (error) {
      setEstado({ ocupado: false, erro: mensagemErro(error) });
    }
  }

  const filtrados = campeoes.filter((c) => c.nome.toLowerCase().includes(busca.trim().toLowerCase()));

  return (
    <main className="dq-criar">
      <header className="dq-criar-titulo">
        <h1>
          Drafte a série inteira.
          <span>Em um único link.</span>
        </h1>
        <p>
          Fearless, Ironman e séries de até 5 jogos. Cada time recebe o próprio link e o público acompanha
          ao vivo. Não precisa de conta.
        </p>
      </header>

      <form className="dq-form" onSubmit={criar}>
        <label>
          Nome do time 1
          <input maxLength={40} placeholder="Time 1" value={campos.nomeA} onChange={(e) => setCampos({ ...campos, nomeA: e.target.value })} />
        </label>
        <label>
          Nome do time 2
          <input maxLength={40} placeholder="Time 2" value={campos.nomeB} onChange={(e) => setCampos({ ...campos, nomeB: e.target.value })} />
        </label>

        <fieldset>
          <legend>Modo de jogo</legend>
          <div className="dq-segmentos">
            {MODOS.map((m) => (
              <button key={m.id} type="button" aria-pressed={campos.modo === m.id} title={m.ajuda} onClick={() => setCampos({ ...campos, modo: m.id })}>
                {m.nome}
              </button>
            ))}
          </div>
          <small>{MODOS.find((m) => m.id === campos.modo).ajuda}</small>
        </fieldset>

        <fieldset>
          <legend>Número de jogos</legend>
          <div className="dq-segmentos">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" aria-pressed={campos.jogos === n} onClick={() => setCampos({ ...campos, jogos: n })}>
                {n}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Tempo por ação</legend>
          <div className="dq-segmentos">
            {[20, 30, 45, 60].map((n) => (
              <button key={n} type="button" aria-pressed={campos.segundos === n} onClick={() => setCampos({ ...campos, segundos: n })}>
                {n}s
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Mais opções</legend>
          <button type="button" className="dq-desativar" aria-expanded={mostrarDesativar} onClick={() => setMostrarDesativar(!mostrarDesativar)}>
            Campeões desativados {desativados.length > 0 && `(${desativados.length})`} ▾
          </button>
        </fieldset>

        {mostrarDesativar && (
          <div className="dq-desativados">
            <input className="lol-busca" type="search" placeholder="Buscar campeão" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar campeão para desativar" />
            <ul>
              {filtrados.map((c) => {
                const off = desativados.includes(c.id);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-pressed={off}
                      title={off ? `Reativar ${c.nome}` : `Desativar ${c.nome}`}
                      onClick={() => setDesativados(off ? desativados.filter((x) => x !== c.id) : [...desativados, c.id])}
                    >
                      <img src={c.imagem} alt="" width="40" height="40" loading="lazy" />
                      <span>{c.nome}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <button type="submit" className="dq-criar-botao" disabled={estado.ocupado}>
          {estado.ocupado ? "Criando..." : "Criar Draft"}
        </button>
        {estado.erro && <p className="gs-erro" role="alert">{estado.erro}</p>}
      </form>

      <p className="dq-rodape">
        Draft de campeonato oficial? Use o Draft da partida, em <Link to="/drafts">Drafts</Link>.
      </p>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Sala
// ---------------------------------------------------------------------------
function Links({ id, codigos }) {
  const [copiado, setCopiado] = useState("");
  const base = `${window.location.origin}/draft/${id}`;
  const links = [
    { chave: "A", nome: "Link do time 1", url: `${base}?t=${codigos.codigoA}` },
    { chave: "B", nome: "Link do time 2", url: `${base}?t=${codigos.codigoB}` },
    { chave: "E", nome: "Link dos espectadores", url: base },
  ];

  return (
    <section className="dq-links" aria-label="Links da sala">
      {links.map((l) => (
        <div key={l.chave}>
          <span>{l.nome}</span>
          <code>{l.url}</code>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(l.url);
                setCopiado(l.chave);
              } catch {
                setCopiado("");
              }
            }}
          >
            {copiado === l.chave ? "copiado ✓" : "copiar"}
          </button>
        </div>
      ))}
      <small>Mande cada link para o capitão do time. Quem tem o link do time escolhe por ele.</small>
    </section>
  );
}

function Slot({ campeaoId, nome, hover, ativo, lado }) {
  const id = campeaoId ?? hover;
  return (
    <li className={`dq-slot ${lado}`} data-ativo={ativo} data-hover={!campeaoId && Boolean(hover)}>
      {id ? <img src={splash(id)} alt="" /> : null}
      <span>{nome ?? (ativo ? "Escolhendo..." : "")}</span>
    </li>
  );
}

function Ban({ campeaoId, imagem, ativo, expirou }) {
  return (
    <li className="dq-ban" data-ativo={ativo}>
      {campeaoId && imagem ? <img src={imagem} alt="" /> : expirou ? <span>—</span> : null}
    </li>
  );
}

export function SalaDraft() {
  const { id } = useParams();
  const [parametros] = useSearchParams();
  const codigo = parametros.get("t");
  const [sala, setSala] = useState(null);
  const [campeoes, setCampeoes] = useState([]);
  const [erro, setErro] = useState("");
  const [erroAcao, setErroAcao] = useState("");
  const [busca, setBusca] = useState("");
  const [posicao, setPosicao] = useState("");
  const [selecionado, setSelecionado] = useState(null);
  const [agora, setAgora] = useState(() => Date.now());
  const [trocar, setTrocar] = useState(true);
  const [deslocamento, setDeslocamento] = useState(0);
  const codigos = lerSalas()[id];

  const aplicar = useCallback((dados) => {
    setDeslocamento(new Date(dados.servidorAgora).getTime() - Date.now());
    setSala(dados);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    listarCampeoesArena(controller.signal).then((r) => setCampeoes(r.campeoes)).catch(() => null);

    const buscar = () =>
      consultarSala(id, codigo, controller.signal)
        .then((dados) => {
          aplicar(dados);
          setErro("");
        })
        .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));

    buscar();
    const timer = setInterval(() => document.visibilityState === "visible" && buscar(), 1000);
    const relogio = setInterval(() => setAgora(Date.now()), 250);

    return () => {
      controller.abort();
      clearInterval(timer);
      clearInterval(relogio);
    };
  }, [id, codigo, aplicar]);

  const porId = useMemo(() => new Map(campeoes.map((c) => [c.id, c])), [campeoes]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return campeoes
      .filter((c) => (!termo || c.nome.toLowerCase().includes(termo)) && (!posicao || c.posicoes.includes(posicao)))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [campeoes, busca, posicao]);

  if (erro && !sala) {
    return (
      <main className="conteudo">
        <p className="gs-erro" role="alert">{erro}</p>
        <Link to="/draft" className="botao-secundario">Criar uma sala</Link>
      </main>
    );
  }

  if (!sala) return <main className="conteudo"><p role="status">Abrindo a sala...</p></main>;

  const est = sala.estado;
  const jogo = est.jogos[est.jogoAtual - 1];
  const timeAzul = jogo.azul;
  const timeVermelho = timeAzul === "A" ? "B" : "A";
  const nome = (t) => sala.nomes[t];
  const indisponiveis = new Set(sala.indisponiveis);
  const seriesBloq = new Set(sala.bloqueadosSerie);
  const minhaVez = sala.vez && sala.vez.time === sala.seuTime;
  const prazo = est.prazoEm ? Math.max(0, Math.ceil((new Date(est.prazoEm).getTime() - (agora + deslocamento)) / 1000)) : null;

  const acoesPorOrdem = new Map(jogo.acoes.map((a) => [a.ordem, a]));
  const etapas = sala.sequencia;
  const ladoDe = (lado) => etapas.filter((e) => e.lado === lado);
  const ordemAtual = sala.vez?.ordem;

  function montarPicks(lado) {
    const time = lado === "AZUL" ? timeAzul : timeVermelho;
    return ladoDe(lado).filter((e) => e.tipo === "PICK").map((e) => {
      const acao = acoesPorOrdem.get(e.ordem);
      const ativo = ordemAtual === e.ordem;
      return {
        ordem: e.ordem,
        campeaoId: acao?.campeaoId ?? null,
        nome: acao?.campeaoId ? porId.get(acao.campeaoId)?.nome : null,
        hover: ativo ? est.hover[time] : null,
        ativo,
      };
    });
  }

  function montarBans(lado) {
    return ladoDe(lado).filter((e) => e.tipo === "BAN").map((e) => {
      const acao = acoesPorOrdem.get(e.ordem);
      return {
        ordem: e.ordem,
        campeaoId: acao?.campeaoId ?? null,
        imagem: acao?.campeaoId ? porId.get(acao.campeaoId)?.imagem : null,
        expirou: acao?.expirou,
        ativo: ordemAtual === e.ordem,
      };
    });
  }

  async function executar(acao, corpo = {}) {
    setErroAcao("");
    try {
      aplicar(await acaoSala(id, acao, { codigo, ...corpo }));
      return true;
    } catch (error) {
      setErroAcao(mensagemErro(error));
      return false;
    }
  }

  async function escolher(c) {
    if (!minhaVez || indisponiveis.has(c.id)) return;
    setSelecionado(c.id);
    executar("hover", { campeaoId: c.id });
  }

  async function confirmar() {
    const escolhido = selecionado ?? est.hover[sala.seuTime];
    if (!escolhido) return;
    if (await executar("confirmar", { campeaoId: escolhido })) setSelecionado(null);
  }

  const fase =
    est.status === "aguardando" ? "Aguardando os times ficarem prontos"
    : est.status === "jogo_concluido" ? "Jogo concluído"
    : est.status === "concluida" ? "Série concluída"
    : sala.vez ? `${sala.vez.tipo === "BAN" ? "Ban" : "Pick"} de ${nome(sala.vez.time)}`
    : "";

  const meuLado = sala.seuTime ? (sala.seuTime === timeAzul ? "azul" : "vermelho") : null;

  return (
    <main className="dq-sala">
      {codigos && parametros.get("nova") && <Links id={id} codigos={codigos} />}

      <header className="dq-topo">
        <div className="dq-time azul">
          <strong>{nome(timeAzul)}</strong>
          <span>Lado azul</span>
        </div>
        <div className="dq-centro">
          <span className="dq-serie">
            Jogo {est.jogoAtual} de {sala.totalJogos} · {MODOS.find((m) => m.id === sala.modo)?.nome}
          </span>
          <strong className="dq-relogio" data-urgente={prazo !== null && prazo <= 5}>
            {est.status === "em_andamento" ? (prazo === null ? "∞" : prazo) : "—"}
          </strong>
          <span className="dq-fase">{fase}</span>
        </div>
        <div className="dq-time vermelho">
          <strong>{nome(timeVermelho)}</strong>
          <span>Lado vermelho</span>
        </div>
      </header>

      <div className="dq-bans">
        <ul className="azul">{montarBans("AZUL").map((b) => <Ban key={b.ordem} {...b} />)}</ul>
        <span className="dq-voce">
          {sala.seuTime ? `Você: ${nome(sala.seuTime)} (lado ${meuLado})` : "Espectador"}
        </span>
        <ul className="vermelho">{montarBans("VERMELHO").map((b) => <Ban key={b.ordem} {...b} />)}</ul>
      </div>

      <div className="dq-mesa">
        <ol className="dq-picks azul">
          {montarPicks("AZUL").map((p) => <Slot key={p.ordem} lado="azul" {...p} />)}
        </ol>

        <section className="dq-grade-area" aria-label="Campeões">
          <div className="dq-filtros">
            <div className="dq-posicoes" role="group" aria-label="Filtrar por posição">
              <button type="button" aria-pressed={posicao === ""} onClick={() => setPosicao("")}>Todas</button>
              {POSICOES.map((p) => (
                <button key={p.codigo} type="button" aria-pressed={posicao === p.codigo} onClick={() => setPosicao(p.codigo)}>
                  {p.codigo === "AD" ? "ADC" : p.codigo}
                </button>
              ))}
            </div>
            <input type="search" placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar campeão" />
          </div>

          <ul className="dq-grade">
            {lista.map((c) => {
              const usado = indisponiveis.has(c.id);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={!minhaVez || usado}
                    aria-pressed={selecionado === c.id}
                    data-serie={seriesBloq.has(c.id)}
                    title={seriesBloq.has(c.id) ? `${c.nome}: usado na série` : c.nome}
                    onClick={() => escolher(c)}
                  >
                    <img src={c.imagem} alt="" loading="lazy" />
                    <span>{c.nome}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="dq-acoes">
            {est.status === "aguardando" && sala.seuTime && (
              <button type="button" className="dq-confirmar" disabled={est[`pronto${sala.seuTime}`]} onClick={() => executar("pronto")}>
                {est[`pronto${sala.seuTime}`] ? "Aguardando o outro time..." : "Pronto"}
              </button>
            )}
            {est.status === "aguardando" && (
              <small>
                {nome("A")}: {est.prontoA ? "pronto ✓" : "aguardando"} · {nome("B")}: {est.prontoB ? "pronto ✓" : "aguardando"}
              </small>
            )}
            {est.status === "em_andamento" && minhaVez && (
              <button type="button" className="dq-confirmar" disabled={!(selecionado ?? est.hover[sala.seuTime])} onClick={confirmar}>
                {sala.vez.tipo === "BAN" ? "Banir" : "Confirmar"}
              </button>
            )}
            {est.status === "jogo_concluido" && sala.seuTime && (
              <>
                <label className="ch-alternar">
                  <input type="checkbox" checked={trocar} onChange={(e) => setTrocar(e.target.checked)} />
                  Trocar os lados no próximo jogo
                </label>
                <button type="button" className="dq-confirmar" onClick={() => executar("proximo", { trocarLados: trocar })}>
                  Próximo jogo
                </button>
              </>
            )}
            {erroAcao && <p className="gs-erro" role="alert">{erroAcao}</p>}
          </div>
        </section>

        <ol className="dq-picks vermelho">
          {montarPicks("VERMELHO").map((p) => <Slot key={p.ordem} lado="vermelho" {...p} />)}
        </ol>
      </div>

      {est.jogos.length > 1 && (
        <section className="dq-historico" aria-label="Jogos da série">
          <h2>Jogos da série</h2>
          {est.jogos.slice(0, est.jogoAtual - 1).map((j) => (
            <div key={j.numero} className="dq-historico-jogo">
              <strong>Jogo {j.numero}</strong>
              {[j.azul, j.azul === "A" ? "B" : "A"].map((t, i) => (
                <span key={t} className={i === 0 ? "azul" : "vermelho"}>
                  {nome(t)}:{" "}
                  {j.acoes
                    .filter((a) => a.campeaoId && etapas[a.ordem - 1].tipo === "PICK" && etapas[a.ordem - 1].lado === (i === 0 ? "AZUL" : "VERMELHO"))
                    .map((a) => porId.get(a.campeaoId)?.nome ?? a.campeaoId)
                    .join(", ")}
                </span>
              ))}
            </div>
          ))}
          {sala.modo !== "normal" && <small>Campeões bloqueados na série aparecem em tom escuro na grade.</small>}
        </section>
      )}

      {codigos && !parametros.get("nova") && (
        <details className="dq-links-detalhe">
          <summary>Links da sala</summary>
          <Links id={id} codigos={codigos} />
        </details>
      )}
    </main>
  );
}
