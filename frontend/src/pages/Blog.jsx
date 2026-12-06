import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import TextoFormatado from "../components/TextoFormatado";
import { mensagemErro } from "../services/api";
import {
  anunciarPost,
  formatarData,
  lerPost,
  lerPostAdmin,
  listarPosts,
  listarPostsAdmin,
  removerPost,
  salvarPost,
} from "../services/PlataformaService";
import "../GestaoArena.css";
import "../PlataformaArena.css";

const CATEGORIAS_BLOG = {
  noticia: "Notícia",
  anuncio: "Anúncio",
  guia: "Guia",
  atualizacao: "Atualização",
  evento: "Evento",
};

function CartaoPost({ post }) {
  return (
    <article className={`bl-cartao ${post.destaque ? "destaque" : ""}`}>
      {post.capaUrl && <img src={post.capaUrl} alt="" loading="lazy" />}
      <div className="bl-cartao-corpo">
        <p className="bl-meta">
          <span className="bl-categoria">{CATEGORIAS_BLOG[post.categoria]}</span>
          {post.destaque && <span className="bl-fixado">Em destaque</span>}
          {post.status === "rascunho" && <span className="ar-planejado">Rascunho</span>}
          <time dateTime={post.publicadoEm ?? post.atualizadoEm}>
            {formatarData(post.publicadoEm ?? post.atualizadoEm)}
          </time>
        </p>
        <h2>
          <Link to={`/blog/${post.slug}`}>{post.titulo}</Link>
        </h2>
        {post.resumo && <p>{post.resumo}</p>}
      </div>
    </article>
  );
}

export default function Blog() {
  const [categoria, setCategoria] = useState("");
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

  return (
    <main className="conteudo bl-pagina">
      <div className="titulo-pagina">
        <p className="categoria">BLOG</p>
        <h1>Notícias do ARENA</h1>
        <p>Anúncios, campeonatos, guias e novidades da plataforma.</p>
      </div>

      <div className="lol-chips" role="group" aria-label="Filtrar por categoria">
        <button type="button" className="lol-chip" aria-pressed={categoria === ""} onClick={() => setCategoria("")}>
          Todas
        </button>
        {Object.entries(CATEGORIAS_BLOG).map(([id, nome]) => (
          <button key={id} type="button" className="lol-chip" aria-pressed={categoria === id} onClick={() => setCategoria(id)}>
            {nome}
          </button>
        ))}
        {dados?.podeEditar && (
          <Link to="/blog/novo" className="botao-primario bl-novo">Nova publicação</Link>
        )}
      </div>

      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {!dados && !erro && <p role="status">Carregando publicações...</p>}

      {dados?.podeEditar && rascunhos.length > 0 && (
        <section className="gs-painel">
          <h2>Rascunhos ({rascunhos.length})</h2>
          <p>Só administradores veem os rascunhos.</p>
          <ul className="gs-lista">
            {rascunhos.map((p) => (
              <li key={p.id} className="gs-item">
                <div className="gs-item-info">
                  <strong>{p.titulo}</strong>
                  <small>{CATEGORIAS_BLOG[p.categoria]} · editado em {formatarData(p.atualizadoEm)}</small>
                </div>
                <Link to={`/blog/editar/${p.id}`} className="botao-secundario">Editar</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {dados && dados.posts.length === 0 && (
        <div className="gs-painel">
          <h2>Nenhuma publicação {categoria ? "nesta categoria" : "ainda"}</h2>
          <p>Volte em breve para as novidades do ARENA.</p>
        </div>
      )}

      <div className="bl-grade">
        {dados?.posts.map((post) => (
          <CartaoPost key={post.id} post={post} />
        ))}
      </div>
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
