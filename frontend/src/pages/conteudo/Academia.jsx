import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import TextoFormatado from "../../components/ui/TextoFormatado";
import { mensagemErro } from "../../services/api";
import {
  concluirAula,
  lerCurso,
  listarCursos,
  removerAula,
  removerCurso,
  salvarAula,
  salvarCurso,
} from "../../services/PlataformaService";
import "../../styles/GestaoArena.css";
import "../../styles/PlataformaArena.css";

const NIVEIS = { iniciante: "Iniciante", intermediario: "Intermediário", avancado: "Avançado" };

function Progresso({ feitas, total }) {
  const pct = total ? Math.round((100 * feitas) / total) : 0;
  return (
    <div className="ac-progresso" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${pct}% concluído`}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

function EditorCurso({ curso, aoSalvar, aoCancelar }) {
  const [campos, setCampos] = useState({
    id: curso?.id ?? null,
    titulo: curso?.titulo ?? "",
    resumo: curso?.resumo ?? "",
    nivel: curso?.nivel ?? "iniciante",
    categoria: curso?.categoria ?? "Fundamentos",
    ordem: curso?.ordem ?? 0,
    publicado: curso?.publicado ?? false,
  });
  const [erro, setErro] = useState("");

  return (
    <form
      className="gs-formulario"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const resposta = await salvarCurso({ ...campos, ordem: Number(campos.ordem) });
          aoSalvar(resposta);
        } catch (error) {
          setErro(mensagemErro(error));
        }
      }}
    >
      <div className="gs-campo largo">
        <label htmlFor="ac-titulo">Título do curso</label>
        <input id="ac-titulo" required maxLength={120} value={campos.titulo} onChange={(e) => setCampos({ ...campos, titulo: e.target.value })} />
      </div>
      <div className="gs-campo largo">
        <label htmlFor="ac-resumo">Resumo</label>
        <input id="ac-resumo" maxLength={400} value={campos.resumo} onChange={(e) => setCampos({ ...campos, resumo: e.target.value })} />
      </div>
      <div className="gs-campo">
        <label htmlFor="ac-nivel">Nível</label>
        <select id="ac-nivel" value={campos.nivel} onChange={(e) => setCampos({ ...campos, nivel: e.target.value })}>
          {Object.entries(NIVEIS).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>
      </div>
      <div className="gs-campo">
        <label htmlFor="ac-categoria">Categoria</label>
        <input id="ac-categoria" required maxLength={40} value={campos.categoria} onChange={(e) => setCampos({ ...campos, categoria: e.target.value })} />
      </div>
      <div className="gs-campo">
        <label htmlFor="ac-ordem">Ordem na lista</label>
        <input id="ac-ordem" type="number" min={0} max={999} value={campos.ordem} onChange={(e) => setCampos({ ...campos, ordem: e.target.value })} />
      </div>
      <label className="ch-alternar">
        <input type="checkbox" checked={campos.publicado} onChange={(e) => setCampos({ ...campos, publicado: e.target.checked })} />
        Publicado
      </label>
      <div className="gs-acoes largo">
        <button type="submit" className="botao-primario">Salvar curso</button>
        <button type="button" className="botao-secundario" onClick={aoCancelar}>Cancelar</button>
      </div>
      {erro && <p className="gs-erro largo" role="alert">{erro}</p>}
    </form>
  );
}

export default function Academia() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [criando, setCriando] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const controller = new AbortController();
    listarCursos(controller.signal)
      .then(setDados)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, []);

  return (
    <main className="conteudo">
      <div className="titulo-pagina">
        <p className="categoria">ACADEMIA ARENA</p>
        <h1>Aprenda e evolua no competitivo</h1>
        <p>Cursos gratuitos e curtos. Entre na sua conta para salvar o progresso de cada aula.</p>
      </div>

      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {!dados && !erro && <p role="status">Carregando cursos...</p>}

      {dados?.podeEditar && (
        criando ? (
          <section className="gs-painel">
            <h2>Novo curso</h2>
            <EditorCurso aoCancelar={() => setCriando(false)} aoSalvar={(r) => navigate(`/academia/${r.slug}`)} />
          </section>
        ) : (
          <button type="button" className="botao-primario" onClick={() => setCriando(true)}>Criar curso</button>
        )
      )}

      <div className="ac-grade">
        {dados?.cursos.map((c) => (
          <article key={c.id} className="ac-cartao">
            <p className="bl-meta">
              <span className="bl-categoria">{c.categoria}</span>
              <span>{NIVEIS[c.nivel]}</span>
              {!c.publicado && <span className="ar-planejado">Não publicado</span>}
            </p>
            <h2><Link to={`/academia/${c.slug}`}>{c.titulo}</Link></h2>
            <p>{c.resumo}</p>
            <p className="ac-info">
              {c.aulas} aula(s){c.minutos > 0 && <> · {c.minutos} min</>}
              {dados.logado && c.aulas > 0 && <> · {c.concluidas}/{c.aulas} concluída(s)</>}
            </p>
            {dados.logado && c.aulas > 0 && <Progresso feitas={c.concluidas} total={c.aulas} />}
            <Link to={`/academia/${c.slug}`} className="botao-secundario">
              {c.concluidas > 0 ? (c.concluidas === c.aulas ? "Rever curso" : "Continuar") : "Começar"}
            </Link>
          </article>
        ))}
      </div>
    </main>
  );
}

export function CursoAcademia() {
  const { slug, aula: aulaRota } = useParams();
  const navigate = useNavigate();
  const [curso, setCurso] = useState(null);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [editando, setEditando] = useState(null);

  const carregar = useCallback(async (signal) => {
    try {
      setCurso(await lerCurso(slug, signal));
      setErro("");
    } catch (error) {
      if (!signal?.aborted) setErro(mensagemErro(error));
    }
  }, [slug]);

  useEffect(() => {
    const controller = new AbortController();
    lerCurso(slug, controller.signal)
      .then((resposta) => {
        setCurso(resposta);
        setErro("");
      })
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, [slug]);

  if (erro && !curso) {
    return (
      <main className="conteudo">
        <p className="gs-erro" role="alert">{erro}</p>
        <Link to="/academia" className="botao-secundario">Voltar à Academia</Link>
      </main>
    );
  }

  if (!curso) return <main className="conteudo"><p role="status">Carregando curso...</p></main>;

  const aulas = curso.aulas;
  const atual = aulas.find((a) => String(a.ordem) === aulaRota) ?? aulas.find((a) => !a.concluida) ?? aulas[0];
  const indice = atual ? aulas.indexOf(atual) : -1;
  const feitas = aulas.filter((a) => a.concluida).length;

  async function marcar(aula, concluida) {
    try {
      const resposta = await concluirAula(aula.id, concluida);
      setMensagem(resposta.cursoConcluido ? "🎓 Curso concluído! Parabéns." : "");
      await carregar();
      if (concluida && indice < aulas.length - 1) navigate(`/academia/${slug}/${aulas[indice + 1].ordem}`);
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  return (
    <main className="conteudo ac-curso">
      <Link to="/academia" className="bl-voltar">← Academia</Link>
      <div className="titulo-pagina">
        <p className="categoria">{curso.categoria.toUpperCase()} · {NIVEIS[curso.nivel].toUpperCase()}</p>
        <h1>{curso.titulo}</h1>
        <p>{curso.resumo}</p>
      </div>

      {curso.logado ? (
        <div className="ac-resumo-progresso">
          <Progresso feitas={feitas} total={aulas.length} />
          <span>{feitas} de {aulas.length} aula(s) concluída(s)</span>
        </div>
      ) : (
        <p className="ch-intro"><Link to="/login">Entre</Link> para salvar o seu progresso.</p>
      )}

      {mensagem && <p className="gs-mensagem" role="status">{mensagem}</p>}
      {erro && <p className="gs-erro" role="alert">{erro}</p>}

      <div className="ac-layout">
        <nav className="ac-aulas" aria-label="Aulas do curso">
          <ol>
            {aulas.map((a) => (
              <li key={a.id}>
                <Link
                  to={`/academia/${slug}/${a.ordem}`}
                  aria-current={atual?.id === a.id ? "page" : undefined}
                  data-concluida={a.concluida}
                >
                  <span className="ac-check" aria-hidden="true">{a.concluida ? "✓" : a.ordem}</span>
                  <span>{a.titulo}</span>
                  {a.duracaoMin && <small>{a.duracaoMin} min</small>}
                </Link>
              </li>
            ))}
          </ol>
        </nav>

        {atual ? (
          <article className="ac-aula">
            <h2>{atual.ordem}. {atual.titulo}</h2>
            {atual.videoId && (
              <div className="tr-player">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${atual.videoId}?rel=0`}
                  title={atual.titulo}
                  allow="encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              </div>
            )}
            <TextoFormatado texto={atual.conteudo} />

            <div className="gs-acoes ac-navegacao">
              {indice > 0 && (
                <Link to={`/academia/${slug}/${aulas[indice - 1].ordem}`} className="botao-secundario">← Anterior</Link>
              )}
              {curso.logado && (
                atual.concluida ? (
                  <button type="button" className="botao-secundario" onClick={() => marcar(atual, false)}>Desmarcar</button>
                ) : (
                  <button type="button" className="botao-primario" onClick={() => marcar(atual, true)}>Concluir aula</button>
                )
              )}
              {indice < aulas.length - 1 && (
                <Link to={`/academia/${slug}/${aulas[indice + 1].ordem}`} className="botao-secundario">Próxima →</Link>
              )}
            </div>
          </article>
        ) : (
          <p className="ch-intro">Este curso ainda não tem aulas.</p>
        )}
      </div>

      {curso.podeEditar && (
        <section className="gs-painel">
          <h2>Editar curso (administração)</h2>
          {editando === "curso" ? (
            <EditorCurso
              curso={curso}
              aoCancelar={() => setEditando(null)}
              aoSalvar={() => {
                setEditando(null);
                carregar();
              }}
            />
          ) : editando ? (
            <EditorAula
              cursoId={curso.id}
              aula={editando === "nova" ? { ordem: (aulas.at(-1)?.ordem ?? 0) + 1 } : editando}
              aoCancelar={() => setEditando(null)}
              aoSalvar={() => {
                setEditando(null);
                carregar();
              }}
            />
          ) : (
            <div className="gs-acoes">
              <button type="button" className="botao-secundario" onClick={() => setEditando("curso")}>Dados do curso</button>
              <button type="button" className="botao-secundario" onClick={() => setEditando("nova")}>Nova aula</button>
              {atual && <button type="button" className="botao-secundario" onClick={() => setEditando(atual)}>Editar esta aula</button>}
              {atual && (
                <button
                  type="button"
                  className="botao-perigo"
                  onClick={async () => {
                    if (!window.confirm(`Excluir a aula "${atual.titulo}"?`)) return;
                    await removerAula(atual.id).catch(() => null);
                    navigate(`/academia/${slug}`);
                    carregar();
                  }}
                >
                  Excluir aula
                </button>
              )}
              <button
                type="button"
                className="botao-perigo"
                onClick={async () => {
                  if (!window.confirm("Excluir o curso inteiro, com todas as aulas e o progresso dos alunos?")) return;
                  await removerCurso(curso.id).catch(() => null);
                  navigate("/academia");
                }}
              >
                Excluir curso
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

function EditorAula({ cursoId, aula, aoSalvar, aoCancelar }) {
  const [campos, setCampos] = useState({
    id: aula.id ?? null,
    cursoId,
    ordem: aula.ordem ?? 1,
    titulo: aula.titulo ?? "",
    conteudo: aula.conteudo ?? "",
    videoUrl: aula.videoId ? `https://youtu.be/${aula.videoId}` : "",
    duracaoMin: aula.duracaoMin ?? "",
  });
  const [erro, setErro] = useState("");

  return (
    <form
      className="gs-formulario"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await salvarAula({
            ...campos,
            ordem: Number(campos.ordem),
            duracaoMin: campos.duracaoMin === "" ? null : Number(campos.duracaoMin),
          });
          aoSalvar();
        } catch (error) {
          setErro(mensagemErro(error));
        }
      }}
    >
      <div className="gs-campo">
        <label htmlFor="au-ordem">Número da aula</label>
        <input id="au-ordem" type="number" min={1} max={200} required value={campos.ordem} onChange={(e) => setCampos({ ...campos, ordem: e.target.value })} />
      </div>
      <div className="gs-campo">
        <label htmlFor="au-duracao">Duração (min)</label>
        <input id="au-duracao" type="number" min={1} max={600} value={campos.duracaoMin} onChange={(e) => setCampos({ ...campos, duracaoMin: e.target.value })} />
      </div>
      <div className="gs-campo largo">
        <label htmlFor="au-titulo">Título</label>
        <input id="au-titulo" required maxLength={140} value={campos.titulo} onChange={(e) => setCampos({ ...campos, titulo: e.target.value })} />
      </div>
      <div className="gs-campo largo">
        <label htmlFor="au-video">Vídeo do YouTube (opcional)</label>
        <input id="au-video" type="url" value={campos.videoUrl} onChange={(e) => setCampos({ ...campos, videoUrl: e.target.value })} />
      </div>
      <div className="gs-campo largo">
        <label htmlFor="au-conteudo">Conteúdo (## títulos, - listas, **negrito**)</label>
        <textarea id="au-conteudo" rows={14} maxLength={30000} value={campos.conteudo} onChange={(e) => setCampos({ ...campos, conteudo: e.target.value })} />
      </div>
      <div className="gs-acoes largo">
        <button type="submit" className="botao-primario">Salvar aula</button>
        <button type="button" className="botao-secundario" onClick={aoCancelar}>Cancelar</button>
      </div>
      {erro && <p className="gs-erro largo" role="alert">{erro}</p>}
    </form>
  );
}
