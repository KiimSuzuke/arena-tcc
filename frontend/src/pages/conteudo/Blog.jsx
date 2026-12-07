import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import TextoFormatado from "../../components/ui/TextoFormatado";
import Compartilhar from "../../components/ui/Compartilhar";
import { mensagemErro } from "../../services/api";
import {
  anunciarPost,
  formatarData,
  lerPost,
  lerPostAdmin,
  listarPosts,
  listarPostsAdmin,
  removerPost,
  salvarPost,
} from "../../services/PlataformaService";
import "../../styles/GestaoArena.css";
import "../../styles/PlataformaArena.css";

const CATEGORIAS_BLOG = {
  noticia: "Notícia",
  anuncio: "Anúncio",
  guia: "Guia",
  atualizacao: "Atualização",
  evento: "Evento",
};

function Capa({ post, grande }) {
  return post.capaUrl ? (
    <img src={post.capaUrl} alt="" loading="lazy" />
  ) : (
    <span className={`bl-capa-vazia ${grande ? "grande" : ""}`} aria-hidden="true">
      <strong>ARENA<i>.</i></strong>
      <small>{CATEGORIAS_BLOG[post.categoria]}</small>
    </span>
  );
}

function Etiquetas({ post }) {
  return (
    <p className="bl-etiquetas">
      <span className="bl-etiqueta lol">LOL</span>
      <span className="bl-etiqueta">{CATEGORIAS_BLOG[post.categoria]}</span>
      {post.status === "rascunho" && <span className="bl-etiqueta rascunho">Rascunho</span>}
    </p>
  );
}

function Autoria({ post }) {
  return (
    <p className="bl-autoria">
      {post.autor && (
        <span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-5 0-9 2.5-9 5.5V22h18v-2.5C21 16.5 17 14 12 14Z" /></svg>
          {post.autor}
        </span>
      )}
      <span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 2v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7Zm12 8v10H5V10h14Z" /></svg>
        <time dateTime={post.publicadoEm ?? post.atualizadoEm}>{formatarData(post.publicadoEm ?? post.atualizadoEm)}</time>
      </span>
    </p>
  );
}

function CartaoPost({ post, destaque }) {
  return (
    <Link to={`/blog/${post.slug}`} className={`bl-card ${destaque ? "bl-card-destaque" : ""}`}>
      <div className="bl-card-capa"><Capa post={post} grande={destaque} /></div>
      <div className="bl-card-corpo">
        <Etiquetas post={post} />
        <h2>{post.titulo}</h2>
        {post.resumo && <p className="bl-card-resumo">{post.resumo}</p>}
        <Autoria post={post} />
      </div>
    </Link>
  );
}

const POR_PAGINA = 7;

export default function Blog() {
  const [categoria, setCategoria] = useState("");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState(null);
  const [rascunhos, setRascunhos] = useState([]);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    listarPosts(categoria, controller.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
        if (resposta.podeEditar) {
          listarPostsAdmin(controller.signal)
            .then((todos) => setRascunhos(todos.filter((p) => p.status === "rascunho")))
            .catch(() => null);
        }
      })
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));

    return () => controller.abort();
  }, [categoria]);

  const termo = busca.trim().toLowerCase();
  const filtrados = (dados?.posts ?? []).filter(
    (p) => !termo || `${p.titulo} ${p.resumo} ${p.autor ?? ""}`.toLowerCase().includes(termo)
  );
  const paginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const atual = Math.min(pagina, paginas);
  const daPagina = filtrados.slice((atual - 1) * POR_PAGINA, atual * POR_PAGINA);
  const [primeiro, ...resto] = daPagina;

  function mudarPagina(n) {
    setPagina(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <main className="bl-pagina">
      <header className="bl-topo">
        <h1>Blog</h1>
        <p>Guias, análises e novidades do ARENA e do cenário de League of Legends.</p>
      </header>

      <label className="bl-busca">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <span className="lol-sr">Buscar postagens</span>
        <input
          type="search"
          placeholder="Buscar postagens..."
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
        />
      </label>

      <div className="bl-pilulas" role="group" aria-label="Filtrar por categoria">
        <button type="button" aria-pressed={categoria === ""} onClick={() => { setCategoria(""); setPagina(1); }}>
          Todos
        </button>
        {Object.entries(CATEGORIAS_BLOG).map(([id, nome]) => (
          <button key={id} type="button" aria-pressed={categoria === id} onClick={() => { setCategoria(id); setPagina(1); }}>
            {nome}
          </button>
        ))}
      </div>

      {dados && (
        <p className="bl-contagem">
          {filtrados.length} {filtrados.length === 1 ? "postagem" : "postagens"} • Página {atual} de {paginas}
        </p>
      )}

      {dados?.podeEditar && (
        <div className="bl-admin">
          <Link to="/blog/novo" className="botao-primario">Nova publicação</Link>
          {rascunhos.map((p) => (
            <Link key={p.id} to={`/blog/editar/${p.id}`} className="lol-chip">
              Rascunho: {p.titulo}
            </Link>
          ))}
        </div>
      )}

      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {!dados && !erro && <p role="status" className="bl-contagem">Carregando publicações...</p>}

      {dados && filtrados.length === 0 && (
        <p className="bl-vazio">Nenhuma publicação {termo ? "encontrada" : categoria ? "nesta categoria" : "ainda"}.</p>
      )}

      {primeiro && atual === 1 && <CartaoPost post={primeiro} destaque />}

      <div className="bl-grade">
        {(atual === 1 ? resto : daPagina).map((post) => (
          <CartaoPost key={post.id} post={post} />
        ))}
      </div>

      {paginas > 1 && (
        <nav className="bl-paginacao" aria-label="Páginas">
          <button type="button" disabled={atual === 1} onClick={() => mudarPagina(atual - 1)} aria-label="Página anterior">‹</button>
          {Array.from({ length: paginas }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" aria-current={n === atual ? "page" : undefined} onClick={() => mudarPagina(n)}>
              {n}
            </button>
          ))}
          <button type="button" disabled={atual === paginas} onClick={() => mudarPagina(atual + 1)} aria-label="Próxima página">›</button>
        </nav>
      )}
    </main>
  );
}

export function BlogPost() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [post, setPost] = useState(null);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    lerPost(slug, controller.signal)
      .then(setPost)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, [slug]);

  if (erro) {
    return (
      <main className="conteudo">
        <p className="gs-erro" role="alert">{erro}</p>
        <Link to="/blog" className="botao-secundario">Voltar ao blog</Link>
      </main>
    );
  }

  if (!post) return <main className="conteudo"><p role="status">Carregando...</p></main>;

  return (
    <main className="conteudo bl-post">
      <Link to="/blog" className="bl-voltar">← Blog</Link>

      <p className="bl-meta">
        <span className="bl-categoria">{CATEGORIAS_BLOG[post.categoria]}</span>
        {post.status === "rascunho" && <span className="ar-planejado">Rascunho</span>}
        {post.publicadoEm && <time dateTime={post.publicadoEm}>{formatarData(post.publicadoEm)}</time>}
        {post.autor && <span>por {post.autor}</span>}
      </p>
      <h1>{post.titulo}</h1>
      {post.resumo && <p className="bl-resumo">{post.resumo}</p>}
      {post.capaUrl && <img className="bl-capa" src={post.capaUrl} alt="" />}

      <TextoFormatado texto={post.conteudo} />

      {post.status === "publicado" && <Compartilhar titulo={post.titulo} texto={post.resumo} className="bl-compartilhar" />}

      {post.podeEditar && (
        <div className="gs-painel">
          <h2>Administração</h2>
          <div className="gs-acoes">
            <Link to={`/blog/editar/${post.id}`} className="botao-secundario">Editar</Link>
            {post.status === "publicado" && !post.anunciado && (
              <button
                type="button"
                className="botao-primario"
                onClick={async () => {
                  if (!window.confirm("Anunciar envia uma notificação para todos os usuários. Continuar?")) return;
                  try {
                    const resposta = await anunciarPost(post.id);
                    setMensagem(resposta.mensagem);
                    setPost({ ...post, anunciado: true, destaque: true });
                  } catch (error) {
                    setMensagem(mensagemErro(error));
                  }
                }}
              >
                Anunciar para todos
              </button>
            )}
            {post.anunciado && <span className="bl-fixado">Anunciado</span>}
            <button
              type="button"
              className="botao-perigo"
              onClick={async () => {
                if (!window.confirm("Excluir esta publicação? Não dá para desfazer.")) return;
                await removerPost(post.id);
                navigate("/blog");
              }}
            >
              Excluir
            </button>
          </div>
          {mensagem && <p className="gs-mensagem" role="status">{mensagem}</p>}
        </div>
      )}
    </main>
  );
}

const vazio = { titulo: "", resumo: "", conteudo: "", capaUrl: "", categoria: "noticia", destaque: false };

export function BlogEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [campos, setCampos] = useState(vazio);
  const [carregado, setCarregado] = useState(!id);
  const [previa, setPrevia] = useState(false);
  const [estado, setEstado] = useState({ ocupado: false, erro: "" });

  useEffect(() => {
    if (!id) return undefined;
    const controller = new AbortController();

    lerPostAdmin(id, controller.signal)
      .then((post) => {
        setCampos({
          titulo: post.titulo,
          resumo: post.resumo,
          conteudo: post.conteudo,
          capaUrl: post.capaUrl ?? "",
          categoria: post.categoria,
          destaque: post.destaque,
        });
        setCarregado(true);
      })
      .catch((error) => !controller.signal.aborted && setEstado({ ocupado: false, erro: mensagemErro(error) }));

    return () => controller.abort();
  }, [id]);

  async function salvar(status) {
    setEstado({ ocupado: true, erro: "" });
    try {
      const resposta = await salvarPost(id, { ...campos, status });
      navigate(status === "publicado" ? `/blog/${resposta.slug}` : "/blog");
    } catch (error) {
      setEstado({ ocupado: false, erro: mensagemErro(error) });
    }
  }

  if (!carregado) {
    return (
      <main className="conteudo">
        {estado.erro ? <p className="gs-erro" role="alert">{estado.erro}</p> : <p role="status">Carregando...</p>}
      </main>
    );
  }

  return (
    <main className="conteudo">
      <div className="titulo-pagina">
        <p className="categoria">BLOG</p>
        <h1>{id ? "Editar publicação" : "Nova publicação"}</h1>
        <p>Escreva em Markdown simples: ## para títulos, - para listas, **negrito**, [texto](https://link).</p>
      </div>

      <section className="gs-painel">
        <form className="gs-formulario" onSubmit={(e) => e.preventDefault()}>
          <div className="gs-campo largo">
            <label htmlFor="bl-titulo">Título</label>
            <input id="bl-titulo" required minLength={5} maxLength={140} value={campos.titulo} onChange={(e) => setCampos({ ...campos, titulo: e.target.value })} />
          </div>
          <div className="gs-campo largo">
            <label htmlFor="bl-resumo">Resumo (aparece na lista e na notificação)</label>
            <input id="bl-resumo" maxLength={300} value={campos.resumo} onChange={(e) => setCampos({ ...campos, resumo: e.target.value })} />
          </div>
          <div className="gs-campo">
            <label htmlFor="bl-categoria">Categoria</label>
            <select id="bl-categoria" value={campos.categoria} onChange={(e) => setCampos({ ...campos, categoria: e.target.value })}>
              {Object.entries(CATEGORIAS_BLOG).map(([valor, nome]) => (
                <option key={valor} value={valor}>{nome}</option>
              ))}
            </select>
          </div>
          <div className="gs-campo">
            <label htmlFor="bl-capa">Imagem de capa (link https, opcional)</label>
            <input id="bl-capa" type="url" value={campos.capaUrl} onChange={(e) => setCampos({ ...campos, capaUrl: e.target.value })} />
          </div>
          <label className="ch-alternar largo">
            <input type="checkbox" checked={campos.destaque} onChange={(e) => setCampos({ ...campos, destaque: e.target.checked })} />
            Fixar em destaque no topo do blog
          </label>
          <div className="gs-campo largo">
            <div className="bl-editor-topo">
              <label htmlFor="bl-conteudo">Texto</label>
              <button type="button" className="lol-chip" aria-pressed={previa} onClick={() => setPrevia(!previa)}>
                {previa ? "Voltar a editar" : "Pré-visualizar"}
              </button>
            </div>
            {previa ? (
              <div className="bl-previa"><TextoFormatado texto={campos.conteudo} /></div>
            ) : (
              <textarea id="bl-conteudo" rows={18} maxLength={50000} value={campos.conteudo} onChange={(e) => setCampos({ ...campos, conteudo: e.target.value })} />
            )}
          </div>
          <div className="gs-acoes largo">
            <button type="button" className="botao-secundario" disabled={estado.ocupado} onClick={() => salvar("rascunho")}>
              Salvar rascunho
            </button>
            <button type="button" className="botao-primario" disabled={estado.ocupado} onClick={() => salvar("publicado")}>
              Publicar
            </button>
            <Link to="/blog" className="botao-secundario">Cancelar</Link>
          </div>
          {estado.erro && <p className="gs-erro largo" role="alert">{estado.erro}</p>}
        </form>
        <p className="ch-dica">Depois de publicar, abra o post e use “Anunciar para todos” para enviar a notificação.</p>
      </section>
    </main>
  );
}
