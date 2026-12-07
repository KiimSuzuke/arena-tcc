import { useEffect, useState } from "react";
import { Link } from "react-router";
import { formatarData, listarPosts, listarTransmissoes } from "../../services/PlataformaService";

// Página inicial: transmissão ao vivo (quando houver) e as últimas notícias.
// Sem dados, a seção não aparece.
export default function InicioNovidades() {
  const [posts, setPosts] = useState([]);
  const [aoVivo, setAoVivo] = useState([]);

  useEffect(() => {
    const controller = new AbortController();
    listarPosts("", controller.signal).then((r) => setPosts(r.posts.slice(0, 3))).catch(() => null);
    listarTransmissoes(controller.signal).then((r) => setAoVivo(r.aoVivo)).catch(() => null);
    return () => controller.abort();
  }, []);

  if (posts.length === 0 && aoVivo.length === 0) return null;

  return (
    <section className="in-novidades" aria-label="Novidades do ARENA">
      {aoVivo.length > 0 && (
        <Link to="/transmissoes" className="in-ao-vivo">
          <span className="ch-ao-vivo">AO VIVO</span>
          <strong>{aoVivo[0].titulo}</strong>
          <span>{aoVivo.length > 1 ? `+${aoVivo.length - 1} transmissão(ões)` : "Assistir agora →"}</span>
        </Link>
      )}

      {posts.length > 0 && (
        <>
          <div className="in-novidades-topo">
            <h2>Últimas do blog</h2>
            <Link to="/blog">Ver todas →</Link>
          </div>
          <div className="in-novidades-grade">
            {posts.map((p) => (
              <Link key={p.id} to={`/blog/${p.slug}`} className="in-post">
                <span className="bl-categoria">{p.categoria === "anuncio" ? "Anúncio" : p.categoria === "evento" ? "Evento" : p.categoria === "guia" ? "Guia" : p.categoria === "atualizacao" ? "Atualização" : "Notícia"}</span>
                <strong>{p.titulo}</strong>
                {p.resumo && <span>{p.resumo}</span>}
                <small>{formatarData(p.publicadoEm)}</small>
              </Link>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
