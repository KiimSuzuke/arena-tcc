import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useConta } from "../../context/ContaContext";
import TextoFormatado from "../../components/ui/TextoFormatado";
import { PainelBuild } from "../../components/lol/CoachBuild";
import { mensagemErro } from "../../services/api";
import { listarCampeoesArena, POSICOES } from "../../services/CampeoesService";
import {
  cancelarPedidoCoaching,
  consultarCoach,
  consultarCoachCampeao,
  consultarDetalhesCampeao,
  consultarGuia,
  consultarPlataforma,
  formatarData,
  formatarPreco,
  meusPedidosCoaching,
  pedirCoaching,
  removerGuia,
  salvarBuildCoach,
  salvarCoachCampeao,
  salvarGuia,
  salvarSkinCoach,
} from "../../services/PlataformaService";
import "../../styles/PlataformaArena.css";

const CHAVE_FIXADOS = "arena.coach.fixados";

function lerFixados() {
  try {
    return new Set(JSON.parse(localStorage.getItem(CHAVE_FIXADOS) ?? "[]"));
  } catch {
    return new Set();
  }
}

function gravarFixados(conjunto) {
  try {
    localStorage.setItem(CHAVE_FIXADOS, JSON.stringify([...conjunto]));
  } catch {
    // Armazenamento indisponível: os fixados duram só nesta visita.
  }
}

const STATUS_PEDIDO = {
  pendente: "Aguardando o coach",
  confirmado: "Confirmado",
  recusado: "Não aceito",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

function Dificuldade({ valor }) {
  if (!valor) return null;
  return (
    <span className="ch-dificuldade" role="img" title={`Dificuldade ${valor} de 5`} aria-label={`Dificuldade ${valor} de 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} data-ativo={n <= valor} />
      ))}
    </span>
  );
}

function Habilidades({ detalhes, inGame }) {
  return (
    <ul className={`ch-habilidades ${inGame ? "ch-ingame" : ""}`}>
      <li>
        <img src={detalhes.passiva.imagem} alt="" width="48" height="48" loading="lazy" />
        <div>
          <span className="ch-tecla">Passiva</span>
          <strong>{detalhes.passiva.nome}</strong>
          {!inGame && <p>{detalhes.passiva.descricao}</p>}
        </div>
      </li>
      {detalhes.habilidades.map((h) => (
        <li key={h.tecla}>
          <img src={h.imagem} alt="" width="48" height="48" loading="lazy" />
          <div>
            <span className="ch-tecla">{h.tecla}</span>
            <strong>{h.nome}</strong>
            {h.recargas && (
              <span className="ch-recarga" title="Recarga por nível (segundos)">
                ⏱ {h.recargas.split("/").join(" / ")}s
              </span>
            )}
            {!inGame && <p>{h.descricao}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

const CLASSES = {
  Assassin: "Assassino",
  Fighter: "Lutador",
  Mage: "Mago",
  Marksman: "Atirador",
  Support: "Suporte",
  Tank: "Tanque",
};

const NIVEIS = ["Muito fácil", "Fácil", "Equilibrado", "Difícil", "Muito difícil"];

// Título, classe, tipo de dano e dificuldade de um campeão.
function Ficha({ detalhes, dificuldadeCoach }) {
  if (!detalhes) return null;
  return (
    <ul className="ch-ficha" aria-label={`Ficha de ${detalhes.nome}`}>
      <li className="ch-ficha-titulo">{detalhes.titulo}</li>
      {detalhes.tags.map((t) => (
        <li key={t}>{CLASSES[t] ?? t}</li>
      ))}
      <li data-dano={detalhes.dano}>{detalhes.dano}</li>
      {dificuldadeCoach ? (
        <li data-nivel={dificuldadeCoach}>Matchup: {NIVEIS[dificuldadeCoach - 1]}</li>
      ) : (
        <li>Dificuldade {detalhes.info.dificuldade}/10</li>
      )}
    </ul>
  );
}

function ModalSkins({ detalhes, emUso, podeEditar, aoEscolher, aoFechar }) {
  const [filtro, setFiltro] = useState("");
  const lista = detalhes.skins.filter((s) => s.nome.toLowerCase().includes(filtro.trim().toLowerCase()));

  useEffect(() => {
    const fechar = (e) => e.key === "Escape" && aoFechar();
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [aoFechar]);

  return (
    <div className="sk-fundo" role="dialog" aria-modal="true" aria-labelledby="sk-titulo" onClick={aoFechar}>
      <div className="sk-janela" onClick={(e) => e.stopPropagation()}>
        <div className="sk-topo">
          <h3 id="sk-titulo">Skins de {detalhes.nome}</h3>
          <input className="sk-filtro" placeholder="filtrar skin..." value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar skin" />
          <button type="button" className="sk-fechar" aria-label="Fechar" onClick={aoFechar}>×</button>
        </div>
        {podeEditar && <p className="ch-dica">Como coach, a skin que você escolher fica em uso para todos os visitantes.</p>}
        <ul className="sk-grade">
          {lista.map((s) => (
            <li key={s.num}>
              <button type="button" className="sk-skin" aria-pressed={s.num === emUso} onClick={() => aoEscolher(s.num)}>
                <img src={s.splash} alt="" loading="lazy" />
                <span>{s.nome}</span>
                {s.num === emUso && <em>EM USO</em>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function EditorGuia({ campeaoId, inimigo, guia, aoSalvar }) {
  const [campos, setCampos] = useState({
    dificuldade: guia?.dificuldade ?? "",
    resumo: guia?.resumo ?? "",
    conteudo: guia?.conteudo ?? "",
    status: guia?.status ?? "rascunho",
  });
  const [estado, setEstado] = useState({ ocupado: false, mensagem: "", erro: "" });

  async function salvar(status) {
    setEstado({ ocupado: true, mensagem: "", erro: "" });
    try {
      const resposta = await salvarGuia(campeaoId, inimigo.id, {
        runas: guia?.runas ?? null,
        itens: guia?.itens ?? null,
        feiticos: guia?.feiticos ?? null,
        habilidades: guia?.habilidades ?? "",
        ...campos,
        status,
        dificuldade: campos.dificuldade === "" ? null : Number(campos.dificuldade),
      });
      setEstado({ ocupado: false, mensagem: resposta.mensagem, erro: "" });
      aoSalvar();
    } catch (error) {
      setEstado({ ocupado: false, mensagem: "", erro: mensagemErro(error) });
    }
  }

  return (
    <details className="ch-editor" open={!guia}>
      <summary>{guia ? "Editar este guia (coach)" : `Escrever o guia contra ${inimigo.nome} (coach)`}</summary>
      <div className="gs-formulario">
        <div className="gs-campo">
          <label htmlFor="ch-dif">Dificuldade</label>
          <select id="ch-dif" value={campos.dificuldade} onChange={(e) => setCampos({ ...campos, dificuldade: e.target.value })}>
            <option value="">Sem nota</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{n} — {["muito fácil", "fácil", "equilibrado", "difícil", "muito difícil"][n - 1]}</option>
            ))}
          </select>
        </div>
        <div className="gs-campo">
          <label htmlFor="ch-resumo">Resumo (uma linha)</label>
          <input id="ch-resumo" maxLength={300} value={campos.resumo} onChange={(e) => setCampos({ ...campos, resumo: e.target.value })} />
        </div>
        <div className="gs-campo largo">
          <label htmlFor="ch-conteudo">Guia (aceita ## títulos, - listas e **negrito**)</label>
          <textarea
            id="ch-conteudo"
            rows={12}
            maxLength={20000}
            value={campos.conteudo}
            placeholder={"## Plano de rota\n- Níveis 1 a 3: ...\n\n## Itens e runas\n- ...\n\n## Erros comuns\n- ..."}
            onChange={(e) => setCampos({ ...campos, conteudo: e.target.value })}
          />
        </div>
        <div className="gs-acoes largo">
          <button type="button" className="botao-secundario" disabled={estado.ocupado} onClick={() => salvar("rascunho")}>
            Salvar rascunho
          </button>
          <button type="button" className="botao-primario" disabled={estado.ocupado} onClick={() => salvar("publicado")}>
            Publicar guia
          </button>
          {guia && (
            <button
              type="button"
              className="botao-perigo"
              disabled={estado.ocupado}
              onClick={async () => {
                if (!window.confirm(`Remover o guia contra ${inimigo.nome}?`)) return;
                await removerGuia(campeaoId, inimigo.id).catch(() => null);
                aoSalvar();
              }}
            >
              Remover
            </button>
          )}
        </div>
        {estado.mensagem && <p className="gs-mensagem largo" role="status">{estado.mensagem}</p>}
        {estado.erro && <p className="gs-erro largo" role="alert">{estado.erro}</p>}
      </div>
    </details>
  );
}

function EditorGeral({ campeaoId, campeao, aoSalvar }) {
  const [guia, setGuia] = useState(campeao.guiaGeral ?? "");
  const [build, setBuild] = useState(campeao.build ?? "");
  const [estado, setEstado] = useState({ ocupado: false, mensagem: "", erro: "" });

  async function salvar(status) {
    setEstado({ ocupado: true, mensagem: "", erro: "" });
    try {
      const resposta = await salvarCoachCampeao(campeaoId, { guiaGeral: guia, build, status });
      setEstado({ ocupado: false, mensagem: resposta.mensagem, erro: "" });
      aoSalvar();
    } catch (error) {
      setEstado({ ocupado: false, mensagem: "", erro: mensagemErro(error) });
    }
  }

  return (
    <details className="ch-editor">
      <summary>Editar guia geral e build (coach) — status: {campeao.status === "publicado" ? "publicado" : "rascunho"}</summary>
      <div className="gs-formulario">
        <div className="gs-campo largo">
          <label htmlFor="ch-geral">Guia geral</label>
          <textarea id="ch-geral" rows={14} value={guia} onChange={(e) => setGuia(e.target.value)} />
        </div>
        <div className="gs-campo largo">
          <label htmlFor="ch-build">Build ARENA (itens, runas, ordem de habilidades)</label>
          <textarea id="ch-build" rows={6} value={build} onChange={(e) => setBuild(e.target.value)} />
        </div>
        <div className="gs-acoes largo">
          <button type="button" className="botao-secundario" disabled={estado.ocupado} onClick={() => salvar("rascunho")}>
            Salvar como rascunho
          </button>
          <button type="button" className="botao-primario" disabled={estado.ocupado} onClick={() => salvar("publicado")}>
            Publicar
          </button>
        </div>
        {estado.mensagem && <p className="gs-mensagem largo" role="status">{estado.mensagem}</p>}
        {estado.erro && <p className="gs-erro largo" role="alert">{estado.erro}</p>}
      </div>
    </details>
  );
}

function Agendamento({ dados, campeaoId, plataforma }) {
  const { usuario } = useConta();
  const [pedidos, setPedidos] = useState([]);
  const [campos, setCampos] = useState({
    servicoId: "",
    riotId: "",
    elo: "",
    discord: "",
    objetivo: "",
    disponibilidade: "",
  });
  const [estado, setEstado] = useState({ ocupado: false, mensagem: "", erro: "" });

  const carregarPedidos = useCallback(async (signal) => {
    try {
      setPedidos(await meusPedidosCoaching(signal));
    } catch {
      // Sem sessão ou falha momentânea: a lista fica vazia.
    }
  }, []);

  useEffect(() => {
    if (!usuario) return undefined;
    const controller = new AbortController();
    meusPedidosCoaching(controller.signal).then(setPedidos).catch(() => null);
    return () => controller.abort();
  }, [usuario]);

  async function enviar(evento) {
    evento.preventDefault();
    setEstado({ ocupado: true, mensagem: "", erro: "" });

    try {
      const resposta = await pedirCoaching({
        ...campos,
        campeaoId,
        servicoId: campos.servicoId ? Number(campos.servicoId) : null,
      });
      setEstado({ ocupado: false, mensagem: resposta.mensagem, erro: "" });
      setCampos({ ...campos, objetivo: "", disponibilidade: "" });
      carregarPedidos();
    } catch (error) {
      setEstado({ ocupado: false, mensagem: "", erro: mensagemErro(error) });
    }
  }

  const servicos = dados.servicos.filter((s) => s.ativo);

  return (
    <section className="ch-secao" id="agendar" aria-labelledby="ch-agendar-titulo">
      <h2 id="ch-agendar-titulo">Agendar coach</h2>
      <p className="ch-intro">
        Sessões individuais de Mid Lane com foco em {dados.campeao.id}: revisão de partidas, plano de evolução e
        confrontos. O coach responde pelo ARENA e por e-mail.
        {plataforma?.contato?.horario && <> Atendimento: {plataforma.contato.horario}.</>}
      </p>

      {servicos.length > 0 && (
        <div className="ch-servicos">
          {servicos.map((s) => (
            <article key={s.id} className="ch-servico">
              <h3>{s.titulo}</h3>
              {s.descricao && <p>{s.descricao}</p>}
              <div className="ch-servico-rodape">
                <strong>{formatarPreco(s.precoCentavos)}</strong>
                {s.duracaoMin && <span>{s.duracaoMin} min</span>}
              </div>
            </article>
          ))}
        </div>
      )}

      {!usuario ? (
        <div className="ch-login">
          <p>Entre na sua conta para pedir uma sessão.</p>
          <Link to="/login" className="botao-primario">Entrar</Link>
          <Link to="/cadastro" className="botao-secundario">Criar conta</Link>
        </div>
      ) : (
        <form className="gs-formulario ch-formulario" onSubmit={enviar}>
          {servicos.length > 0 && (
            <div className="gs-campo largo">
              <label htmlFor="ag-servico">Modalidade</label>
              <select id="ag-servico" value={campos.servicoId} onChange={(e) => setCampos({ ...campos, servicoId: e.target.value })}>
                <option value="">Quero conversar sobre a melhor opção</option>
                {servicos.map((s) => (
                  <option key={s.id} value={s.id}>{s.titulo} — {formatarPreco(s.precoCentavos)}</option>
                ))}
              </select>
            </div>
          )}
          <div className="gs-campo">
            <label htmlFor="ag-riot">Riot ID</label>
            <input id="ag-riot" required placeholder="Nome#BR1" maxLength={100} value={campos.riotId} onChange={(e) => setCampos({ ...campos, riotId: e.target.value })} />
          </div>
          <div className="gs-campo">
            <label htmlFor="ag-elo">Elo atual</label>
            <input id="ag-elo" placeholder="Ex.: Ouro II" maxLength={40} value={campos.elo} onChange={(e) => setCampos({ ...campos, elo: e.target.value })} />
          </div>
          <div className="gs-campo">
            <label htmlFor="ag-discord">Seu Discord</label>
            <input id="ag-discord" placeholder="usuario" maxLength={60} value={campos.discord} onChange={(e) => setCampos({ ...campos, discord: e.target.value })} />
          </div>
          <div className="gs-campo">
            <label htmlFor="ag-disp">Dias e horários disponíveis</label>
            <input id="ag-disp" required placeholder="Ex.: terça e quinta, 19h–22h" maxLength={500} value={campos.disponibilidade} onChange={(e) => setCampos({ ...campos, disponibilidade: e.target.value })} />
          </div>
          <div className="gs-campo largo">
            <label htmlFor="ag-obj">O que você quer melhorar?</label>
            <textarea id="ag-obj" required rows={4} minLength={10} maxLength={1500} value={campos.objetivo} onChange={(e) => setCampos({ ...campos, objetivo: e.target.value })} />
          </div>
          <div className="gs-acoes largo">
            <button type="submit" className="botao-primario" disabled={estado.ocupado}>
              {estado.ocupado ? "Enviando..." : "Pedir sessão"}
            </button>
            {plataforma?.contato?.discord && (
              <span className="ch-discord">Dúvidas? Discord: <strong>{plataforma.contato.discord}</strong></span>
            )}
          </div>
          {estado.mensagem && <p className="gs-mensagem largo" role="status">{estado.mensagem}</p>}
          {estado.erro && (
            <p className="gs-erro largo" role="alert">
              {estado.erro}{" "}
              {estado.erro.includes("Confirme o seu e-mail") && <Link to="/verificar-email">Confirmar agora</Link>}
            </p>
          )}
        </form>
      )}

      {usuario && pedidos.length > 0 && (
        <div className="ch-pedidos" id="meus-pedidos">
          <h3>Meus pedidos</h3>
          <ul className="gs-lista">
            {pedidos.map((p) => (
              <li key={p.id} className="gs-item">
                <div className="gs-item-info">
                  <strong>
                    #{p.id} · {p.servico ?? "Coaching"} · {p.campeaoId}
                  </strong>
                  <small>
                    <span className="ch-status" data-status={p.status}>{STATUS_PEDIDO[p.status]}</span>
                    {p.dataMarcada && <> · {formatarData(p.dataMarcada, true)}</>}
                    {" "}· pedido em {formatarData(p.criadoEm)}
                  </small>
                  {p.resposta && <p className="ch-resposta">Coach: {p.resposta}</p>}
                </div>
                {["pendente", "confirmado"].includes(p.status) && (
                  <button
                    type="button"
                    className="botao-secundario"
                    onClick={async () => {
                      if (!window.confirm("Cancelar este pedido?")) return;
                      await cancelarPedidoCoaching(p.id).catch(() => null);
                      carregarPedidos();
                    }}
                  >
                    Cancelar
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export default function Coach() {
  // /coach/katarina ou /coach/katarina-vs-zed-mid (link direto do confronto).
  const { campeaoId: parametro } = useParams();
  const navigate = useNavigate();
  const confrontoRota = /^([a-z0-9]+)-vs-([a-z0-9]+)(?:-[a-z]+)?$/i.exec(parametro ?? "");
  const rotaCampeao = confrontoRota ? confrontoRota[1] : parametro;
  const inimigoRota = confrontoRota ? confrontoRota[2].toLowerCase() : null;
  const [lista, setLista] = useState(null);
  const [dados, setDados] = useState(null);
  const [detalhes, setDetalhes] = useState(null);
  const [catalogo, setCatalogo] = useState([]);
  const [erro, setErro] = useState("");
  const [plataforma, setPlataforma] = useState(null);

  const [busca, setBusca] = useState("");
  const [soRota, setSoRota] = useState(true);
  const [soGuia, setSoGuia] = useState(false);
  const [ordem, setOrdem] = useState("az");
  const [inGame, setInGame] = useState(false);
  const [fixados, setFixados] = useState(lerFixados);
  const [selecionado, setSelecionado] = useState(null);
  const [travado, setTravado] = useState(null);
  const [inimigo, setInimigo] = useState({ detalhes: null, guia: null, carregando: false, erro: "" });
  const [aba, setAba] = useState("geral");
  const [skinLocal, setSkinLocal] = useState(null);
  const [mostrarSkins, setMostrarSkins] = useState(false);
  const [versao, setVersao] = useState(0);

  const guiaRef = useRef(null);

  const campeaoId = rotaCampeao ?? lista?.campeoes[0]?.id ?? null;

  useEffect(() => {
    const controller = new AbortController();

    consultarCoach(controller.signal)
      .then(setLista)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));

    listarCampeoesArena(controller.signal)
      .then((resposta) => setCatalogo(resposta.campeoes))
      .catch(() => null);

    consultarPlataforma().then(setPlataforma).catch(() => null);

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!campeaoId) return undefined;
    const controller = new AbortController();

    consultarCoachCampeao(campeaoId, controller.signal)
      .then(setDados)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));

    return () => controller.abort();
  }, [campeaoId, versao]);

  useEffect(() => {
    if (!campeaoId) return undefined;
    const controller = new AbortController();

    consultarDetalhesCampeao(campeaoId, controller.signal)
      .then(setDetalhes)
      .catch(() => null);

    return () => controller.abort();
  }, [campeaoId]);

  // Guia e dados oficiais do inimigo travado.
  useEffect(() => {
    if (!travado || !campeaoId) return undefined;
    const controller = new AbortController();

    Promise.all([
      consultarDetalhesCampeao(travado.id, controller.signal),
      consultarGuia(campeaoId, travado.id, controller.signal).catch((error) => {
        if (error.status === 404) return null;
        throw error;
      }),
    ])
      .then(([det, guia]) => setInimigo({ detalhes: det, guia, carregando: false, erro: "" }))
      .catch((error) => {
        if (!controller.signal.aborted) {
          setInimigo({ detalhes: null, guia: null, carregando: false, erro: mensagemErro(error) });
        }
      });

    return () => controller.abort();
  }, [travado, campeaoId, versao]);

  const guiasPorInimigo = useMemo(
    () => new Map((dados?.guias ?? []).map((g) => [g.inimigoId, g])),
    [dados]
  );

  const rota = dados?.campeao.rota ?? "MID";

  const inimigos = useMemo(() => {
    const termo = busca.trim().toLowerCase();

    const filtrados = catalogo.filter((c) => {
      if (c.id.toLowerCase() === campeaoId?.toLowerCase()) return false;
      if (termo && !c.nome.toLowerCase().includes(termo)) return false;
      if (soRota && !c.posicoes.includes(rota)) return false;
      if (soGuia && !guiasPorInimigo.has(c.id)) return false;
      return true;
    });

    const dificuldade = (c) => guiasPorInimigo.get(c.id)?.dificuldade ?? 0;

    return filtrados.sort((a, b) => {
      const fixA = fixados.has(a.id) ? 0 : 1;
      const fixB = fixados.has(b.id) ? 0 : 1;
      if (fixA !== fixB) return fixA - fixB;
      if (ordem === "za") return b.nome.localeCompare(a.nome, "pt-BR");
      if (ordem === "dif-asc") return dificuldade(a) - dificuldade(b) || a.nome.localeCompare(b.nome, "pt-BR");
      if (ordem === "dif-desc") return dificuldade(b) - dificuldade(a) || a.nome.localeCompare(b.nome, "pt-BR");
      return a.nome.localeCompare(b.nome, "pt-BR");
    });
  }, [catalogo, busca, soRota, soGuia, ordem, fixados, guiasPorInimigo, campeaoId, rota]);

  function alternarFixado(id) {
    setFixados((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      gravarFixados(novo);
      return novo;
    });
  }

  // Confronto vindo do link: trava o inimigo assim que o catálogo chegar.
  if (inimigoRota && catalogo.length > 0 && travado?.id.toLowerCase() !== inimigoRota) {
    const alvo = catalogo.find((c) => c.id.toLowerCase() === inimigoRota);
    if (alvo) {
      setSelecionado(alvo);
      setTravado(alvo);
      setInimigo({ detalhes: null, guia: null, carregando: true, erro: "" });
    }
  }

  function travarCampeao(alvo) {
    if (!alvo) return;
    setSelecionado(alvo);
    setInimigo({ detalhes: null, guia: null, carregando: true, erro: "" });
    setTravado(alvo);
    const meu = (dados?.campeao.id ?? campeaoId ?? "").toLowerCase();
    const lane = (dados?.campeao.rota ?? "mid").toLowerCase();
    navigate(`/coach/${meu}-vs-${alvo.id.toLowerCase()}-${lane}`, { replace: Boolean(inimigoRota) });
    requestAnimationFrame(() => guiaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function travar() {
    travarCampeao(selecionado);
  }

  if (erro && !dados) {
    return (
      <main className="conteudo">
        <h1>Coach</h1>
        <p className="gs-erro" role="alert">{erro}</p>
      </main>
    );
  }

  if (lista && lista.campeoes.length === 0) {
    return (
      <main className="conteudo">
        <h1>Coach</h1>
        <p>Nenhum campeão com coaching no momento.</p>
      </main>
    );
  }

  if (!dados) {
    return (
      <main className="conteudo">
        <p role="status">Carregando o coach...</p>
      </main>
    );
  }

  const campeao = dados.campeao;
  const live = dados.live;
  const nomeRota = POSICOES.find((p) => p.codigo === rota)?.nome ?? rota;
  const meuRetrato = catalogo.find((c) => c.id === campeao.id)?.imagem ?? detalhes?.imagem;

  const skinNum = skinLocal ?? campeao.skinNum ?? 0;
  const skin = detalhes?.skins.find((x) => x.num === skinNum) ?? detalhes?.skins[0];

  async function escolherSkin(num) {
    setSkinLocal(num);
    setMostrarSkins(false);
    if (dados.podeEditar) {
      await salvarSkinCoach(campeao.id, num).catch(() => null);
    }
  }

  return (
    <main className="ch-pagina">
      <section
        className="ch-hero"
        style={skin ? { "--ch-splash": `url("${skin.splash}")` } : undefined}
      >
        <div className="ch-hero-conteudo">
          <p className="ch-coach-nome">{(dados.coachNome ?? "Coach").toUpperCase()}</p>
          <h1>
            {detalhes?.nome ?? campeao.id}
            {skin && <small>{skin.nome}</small>}
          </h1>
          <p className="categoria">COACH ARENA · {nomeRota.toUpperCase()} LANE</p>
          <Ficha detalhes={detalhes} />
          {detalhes && (
            <button type="button" className="ch-botao-skins" onClick={() => setMostrarSkins(true)}>
              <strong>{detalhes.skins.length}</strong> SKINS
              {skin && <span>em uso: {skin.nome}</span>}
            </button>
          )}
          <p>
            Guias de confronto com runas e build para cada inimigo, o kit oficial com recargas
            para estudar e sessões individuais para subir de elo jogando de {detalhes?.nome ?? campeao.id}.
          </p>
          <div className="ch-hero-acoes">
            <a href="#agendar" className="botao-primario">Agendar coach</a>
            <Link to="/transmissoes" className="botao-secundario ch-live">
              {live?.status === "ao_vivo" && <span className="ch-ao-vivo">AO VIVO</span>}
              Assistir a live
            </Link>
          </div>
          {lista && lista.campeoes.length > 1 && (
            <nav className="lol-chips" aria-label="Campeões do coach">
              {lista.campeoes.map((c) => (
                <Link key={c.id} className="lol-chip" to={`/coach/${c.id}`} aria-current={c.id === campeao.id ? "page" : undefined}>
                  {c.nome} · {c.rota}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </section>

      {mostrarSkins && detalhes && (
        <ModalSkins
          detalhes={detalhes}
          emUso={skinNum}
          podeEditar={dados.podeEditar}
          aoEscolher={escolherSkin}
          aoFechar={() => setMostrarSkins(false)}
        />
      )}

      <section className="ch-selecao" aria-labelledby="ch-selecao-titulo">
        <div className="ch-selecao-topo">
          <h2 id="ch-selecao-titulo">Escolha o inimigo</h2>
          <span className="lol-contagem">{inimigos.length} campeões</span>
          <label className="ch-alternar">
            <input type="checkbox" checked={inGame} onChange={(e) => setInGame(e.target.checked)} />
            Estudar in-game
          </label>
        </div>

        <div className="lol-filtros ch-filtros">
          <input
            className="lol-busca"
            type="search"
            placeholder="Buscar campeão"
            aria-label="Buscar campeão inimigo"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <label className="ch-alternar">
            <input type="checkbox" checked={soRota} onChange={(e) => setSoRota(e.target.checked)} />
            Só {nomeRota.toLowerCase()}
          </label>
          <label className="ch-alternar">
            <input type="checkbox" checked={soGuia} onChange={(e) => setSoGuia(e.target.checked)} />
            Só com guia
          </label>
          <select className="lol-select" aria-label="Ordenar" value={ordem} onChange={(e) => setOrdem(e.target.value)}>
            <option value="az">A → Z</option>
            <option value="za">Z → A</option>
            <option value="dif-asc">Dificuldade ↑</option>
            <option value="dif-desc">Dificuldade ↓</option>
          </select>
        </div>

        <div className="ch-mesa">
          <ul className="ch-grade" aria-label="Campeões inimigos">
            {inimigos.map((c) => {
              const guia = guiasPorInimigo.get(c.id);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className="ch-inimigo"
                    aria-pressed={selecionado?.id === c.id}
                    onClick={() => setSelecionado(c)}
                    onDoubleClick={() => travarCampeao(c)}
                  >
                    <img src={c.imagem} alt="" width="64" height="64" loading="lazy" />
                    <span>{c.nome}</span>
                    {guia && (
                      <span className={`ch-marca-guia ${guia.status === "rascunho" ? "rascunho" : ""}`}>
                        {guia.status === "rascunho" ? "rascunho" : "guia"}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="ch-fixar"
                    aria-pressed={fixados.has(c.id)}
                    aria-label={fixados.has(c.id) ? `Desafixar ${c.nome}` : `Fixar ${c.nome} no topo`}
                    title={fixados.has(c.id) ? "Desafixar" : "Fixar no topo"}
                    onClick={() => alternarFixado(c.id)}
                  >
                    ★
                  </button>
                </li>
              );
            })}
            {inimigos.length === 0 && <li className="ch-vazio">Nenhum campeão com esses filtros.</li>}
          </ul>

          <aside className="ch-confronto" aria-live="polite">
            <div className="ch-lado">
              {meuRetrato && <img src={meuRetrato} alt="" width="96" height="96" />}
              <strong>{detalhes?.nome ?? campeao.id}</strong>
              <span>Você · {nomeRota}</span>
              <Ficha detalhes={detalhes} />
            </div>
            <span className="ch-vs">VS</span>
            <div className="ch-lado">
              {selecionado ? (
                <>
                  <img src={selecionado.imagem} alt="" width="96" height="96" />
                  <strong>{selecionado.nome}</strong>
                  <span>{guiasPorInimigo.has(selecionado.id) ? "Guia disponível" : "Dados oficiais"}</span>
                  {travado?.id === selecionado.id && (
                    <Ficha detalhes={inimigo.detalhes} dificuldadeCoach={inimigo.guia?.dificuldade} />
                  )}
                </>
              ) : (
                <>
                  <span className="ch-retrato-vazio" aria-hidden="true">?</span>
                  <strong>Inimigo</strong>
                  <span>selecionando...</span>
                </>
              )}
            </div>
            <button type="button" className="botao-primario ch-travar" disabled={!selecionado} onClick={travar}>
              Travar
            </button>
            <p className="ch-dica">Clique duas vezes em um campeão para travar direto. ★ fixa no topo.</p>
          </aside>
        </div>
      </section>

      <section className="ch-secao" ref={guiaRef} aria-labelledby="ch-guia-titulo">
        {!travado ? (
          <>
            <h2 id="ch-guia-titulo">Guia do confronto</h2>
            <p className="ch-intro">Escolha um inimigo e trave para abrir o guia do coach e os dados oficiais do campeão.</p>
          </>
        ) : (
          <>
            <div className="ch-guia-topo">
              <h2 id="ch-guia-titulo">
                {detalhes?.nome ?? campeao.id} vs {travado.nome}
              </h2>
              <Dificuldade valor={inimigo.guia?.dificuldade} />
              {inimigo.guia?.status === "rascunho" && <span className="ar-planejado">Rascunho</span>}
            </div>

            <div className="ch-fichas">
              <div>
                <strong>{inimigo.detalhes?.nome ?? travado.nome}</strong>
                <Ficha detalhes={inimigo.detalhes} dificuldadeCoach={inimigo.guia?.dificuldade} />
              </div>
              <div>
                <strong>{detalhes?.nome ?? campeao.id}</strong>
                <Ficha detalhes={detalhes} />
              </div>
            </div>

            {inimigo.carregando && <p role="status">Carregando o confronto...</p>}
            {inimigo.erro && <p className="gs-erro" role="alert">{inimigo.erro}</p>}

            {!inimigo.carregando && (inimigo.guia?.runas || inimigo.guia?.itens || inimigo.guia?.feiticos?.length || dados.podeEditar) && (
              <PainelBuild
                key={`build-${travado.id}-${inimigo.guia?.atualizadoEm ?? "novo"}`}
                titulo={`Runas e build contra ${travado.nome}`}
                build={inimigo.guia ? {
                  runas: inimigo.guia.runas,
                  itens: inimigo.guia.itens,
                  feiticos: inimigo.guia.feiticos,
                  habilidades: inimigo.guia.habilidades,
                } : null}
                prefixoCopia={travado.nome}
                podeEditar={dados.podeEditar}
                aoSalvar={async (b) => {
                  const r = await salvarGuia(campeao.id, travado.id, {
                    dificuldade: inimigo.guia?.dificuldade ?? null,
                    resumo: inimigo.guia?.resumo ?? "",
                    conteudo: inimigo.guia?.conteudo ?? "",
                    status: inimigo.guia?.status ?? "rascunho",
                    runas: b.runas ?? null,
                    itens: b.itens ?? null,
                    feiticos: b.feiticos ?? null,
                    habilidades: b.habilidades ?? "",
                  });
                  setVersao((v) => v + 1);
                  return r;
                }}
              />
            )}

            {!inimigo.carregando && !(inimigo.guia?.runas || inimigo.guia?.itens) && (campeao.runas || campeao.itens) && (
              <PainelBuild
                titulo="Build padrão do coach"
                build={{ runas: campeao.runas, itens: campeao.itens, feiticos: campeao.feiticos, habilidades: campeao.habilidades }}
                prefixoCopia={travado.nome}
                podeEditar={false}
              />
            )}

            {!inimigo.carregando && (
              <div className="ch-guia-grade">
                <div className="ch-guia-texto">
                  <h3>Plano do coach</h3>
                  {inimigo.guia ? (
                    <>
                      {inimigo.guia.resumo && <p className="ch-resumo">{inimigo.guia.resumo}</p>}
                      <TextoFormatado texto={inimigo.guia.conteudo} />
                      <small className="ch-assinatura">
                        Atualizado em {formatarData(inimigo.guia.atualizadoEm)}
                        {inimigo.guia.autor && <> por {inimigo.guia.autor}</>}
                      </small>
                    </>
                  ) : (
                    <p className="ch-intro">
                      O coach ainda não escreveu este confronto. Enquanto isso, use as recargas e as dicas
                      oficiais da Riot ao lado — ou <a href="#agendar">agende uma sessão</a> para estudar esse duelo.
                    </p>
                  )}

                  {dados.podeEditar && (
                    <EditorGuia
                      key={`${travado.id}-${inimigo.guia?.atualizadoEm ?? "novo"}`}
                      campeaoId={campeao.id}
                      inimigo={travado}
                      guia={inimigo.guia}
                      aoSalvar={() => setVersao((v) => v + 1)}
                    />
                  )}
                </div>

                {inimigo.detalhes && (
                  <div className="ch-guia-dados">
                    <h3>Kit de {inimigo.detalhes.nome}</h3>
                    <Habilidades detalhes={inimigo.detalhes} inGame={inGame} />

                    {inimigo.detalhes.dicasContra.length > 0 && (
                      <>
                        <h3>Como jogar contra (dicas oficiais da Riot)</h3>
                        <ul className="ch-dicas">
                          {inimigo.detalhes.dicasContra.map((d) => (
                            <li key={d}>{d}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </section>

      <section className="ch-secao" aria-labelledby="ch-campeao-titulo">
        <h2 id="ch-campeao-titulo">Estudar {detalhes?.nome ?? campeao.id}</h2>

        <div className="gs-abas" role="tablist">
          {[
            ["geral", "Guia geral"],
            ["kit", "Habilidades"],
            ["build", "Build ARENA"],
            ["skins", "Skins"],
          ].map(([id, rotulo]) => (
            <button key={id} type="button" role="tab" className="gs-aba" aria-selected={aba === id} onClick={() => setAba(id)}>
              {rotulo}
            </button>
          ))}
        </div>

        {aba === "geral" &&
          (campeao.guiaGeral ? (
            <>
              {campeao.status === "rascunho" && (
                <p className="ar-planejado">Rascunho — visível só para administradores até ser publicado.</p>
              )}
              <TextoFormatado texto={campeao.guiaGeral} />
            </>
          ) : (
            <p className="ch-intro">O guia geral está sendo preparado pelo coach.</p>
          ))}

        {aba === "kit" && detalhes && (
          <>
            <Habilidades detalhes={detalhes} inGame={inGame} />
            {detalhes.dicasAliado.length > 0 && (
              <>
                <h3>Dicas oficiais da Riot</h3>
                <ul className="ch-dicas">
                  {detalhes.dicasAliado.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}

        {aba === "build" && (
          <>
            <PainelBuild
              key={`geral-${campeao.atualizadoEm}`}
              build={{ runas: campeao.runas, itens: campeao.itens, feiticos: campeao.feiticos, habilidades: campeao.habilidades }}
              prefixoCopia={detalhes?.nome ?? campeao.id}
              podeEditar={dados.podeEditar}
              aoSalvar={async (b) => {
                const r = await salvarBuildCoach(campeao.id, {
                  runas: b.runas ?? null,
                  itens: b.itens ?? null,
                  feiticos: b.feiticos ?? null,
                  habilidades: b.habilidades ?? "",
                });
                setVersao((v) => v + 1);
                return r;
              }}
            />
            {campeao.build ? (
              <TextoFormatado texto={campeao.build} />
            ) : (
              !campeao.runas && !campeao.itens && <p className="ch-intro">A build do coach será publicada aqui.</p>
            )}
          </>
        )}

        {aba === "skins" && detalhes && (
          <ul className="sk-grade">
            {detalhes.skins.map((x) => (
              <li key={x.num}>
                <button type="button" className="sk-skin" aria-pressed={x.num === skinNum} onClick={() => escolherSkin(x.num)}>
                  <img src={x.splash} alt="" loading="lazy" />
                  <span>{x.nome}</span>
                  {x.num === skinNum && <em>EM USO</em>}
                </button>
              </li>
            ))}
          </ul>
        )}

        {dados.podeEditar && (
          <EditorGeral
            key={campeao.atualizadoEm}
            campeaoId={campeao.id}
            campeao={campeao}
            aoSalvar={() => setVersao((v) => v + 1)}
          />
        )}
      </section>

      <Agendamento dados={dados} campeaoId={campeao.id} plataforma={plataforma} />

      <p className="ch-fonte">
        Habilidades, recargas, dicas e skins: Riot Data Dragon (versão {detalhes?.versao ?? "atual"}). ARENA não é
        endossado pela Riot Games.
      </p>
    </main>
  );
}
