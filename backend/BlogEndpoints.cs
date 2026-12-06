using Npgsql;

namespace Arena.Api;

// Blog do ARENA: notícias, anúncios, guias e atualizações. Administradores
// escrevem, publicam e anunciam (anúncio = destaque + notificação para todos).
public static class BlogEndpoints
{
    public sealed record PostRequest(
        string? Titulo, string? Resumo, string? Conteudo, string? CapaUrl,
        string? Categoria, string? Status, bool Destaque);

    private static readonly string[] Categorias = { "noticia", "anuncio", "guia", "atualizacao", "evento" };

    private const string CamposResumo = """
        'id', p.id,
        'slug', p.slug,
        'titulo', p.titulo,
        'resumo', p.resumo,
        'capaUrl', p.capa_url,
        'categoria', p.categoria,
        'status', p.status,
        'destaque', p.destaque,
        'anunciado', p.anunciado_em IS NOT NULL,
        'publicadoEm', p.publicado_em,
        'atualizadoEm', p.atualizado_em,
        'autor', a.nome
        """;

    public static void MapearBlog(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/blog").ComProtecaoDeEscrita();

        grupo.MapGet("", Listar);
        grupo.MapGet("/posts/{slug}", Ler);

        var admin = app.MapGroup("/api/blog/admin")
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();

        admin.MapGet("/posts", ListarTodos);
        admin.MapGet("/posts/{id:int}", LerParaEditar);
        admin.MapPost("/posts", Criar);
        admin.MapPost("/posts/{id:int}", Atualizar);
        admin.MapPost("/posts/{id:int}/remover", Remover);
        admin.MapPost("/posts/{id:int}/anunciar", Anunciar);
    }

    private static async Task<IResult> Listar(
        string? categoria,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var filtro = Categorias.Contains(categoria) ? categoria : null;

        await using var comando = ArenaHttp.Comando(
            banco,
            $$"""
            SELECT jsonb_build_object(
                'podeEditar', COALESCE((SELECT administrador FROM public.usuarios WHERE id = $1 AND desativado = FALSE), FALSE),
                'posts', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object({{CamposResumo}})
                        ORDER BY p.destaque DESC, p.publicado_em DESC)
                    FROM public.blog_posts p
                    LEFT JOIN public.usuarios a ON a.id = p.autor_id
                    WHERE p.status = 'publicado'
                      AND ($2::varchar IS NULL OR p.categoria = $2::varchar)
                ), '[]'::jsonb)
            )::text
            """,
            ArenaHttp.UsuarioId(context), (object?)filtro ?? DBNull.Value);

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Ler(
        string slug,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $$"""
            SELECT (jsonb_build_object({{CamposResumo}}) || jsonb_build_object(
                'conteudo', p.conteudo,
                'podeEditar', COALESCE((SELECT administrador FROM public.usuarios WHERE id = $2 AND desativado = FALSE), FALSE)
            ))::text
            FROM public.blog_posts p
            LEFT JOIN public.usuarios a ON a.id = p.autor_id
            WHERE p.slug = $1
              AND (p.status = 'publicado' OR EXISTS (
                  SELECT 1 FROM public.usuarios u WHERE u.id = $2 AND u.administrador AND NOT u.desativado))
            """,
            slug, ArenaHttp.UsuarioId(context));

        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Text(json, "application/json")
            : ArenaHttp.Erro("Publicação não encontrada.", 404);
    }

    private static async Task<IResult> ListarTodos(NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = banco.CreateCommand(
            $$"""
            SELECT COALESCE(jsonb_agg(jsonb_build_object({{CamposResumo}})
                ORDER BY p.status, COALESCE(p.publicado_em, p.atualizado_em) DESC), '[]'::jsonb)::text
            FROM public.blog_posts p
            LEFT JOIN public.usuarios a ON a.id = p.autor_id
            """);

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> LerParaEditar(int id, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $$"""
            SELECT (jsonb_build_object({{CamposResumo}}) || jsonb_build_object('conteudo', p.conteudo))::text
            FROM public.blog_posts p
            LEFT JOIN public.usuarios a ON a.id = p.autor_id
            WHERE p.id = $1
            """,
            id);

        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Text(json, "application/json")
            : ArenaHttp.Erro("Publicação não encontrada.", 404);
    }

    private static (Dictionary<string, string[]> Erros, string Titulo, string Resumo, string Conteudo, string? Capa, string Categoria, string Status)
        Validar(PostRequest dados)
    {
        var erros = new Dictionary<string, string[]>();
        var titulo = dados.Titulo?.Trim() ?? "";
        var resumo = dados.Resumo?.Trim() ?? "";
        var conteudo = dados.Conteudo?.Replace("\r\n", "\n").Trim() ?? "";
        var capa = ArenaHttp.UrlSegura(dados.CapaUrl);
        var categoria = Categorias.Contains(dados.Categoria) ? dados.Categoria! : "noticia";
        var status = dados.Status == "publicado" ? "publicado" : "rascunho";

        if (titulo.Length is < 5 or > 140) erros["titulo"] = new[] { "O título deve ter entre 5 e 140 caracteres." };
        if (resumo.Length > 300) erros["resumo"] = new[] { "O resumo deve ter até 300 caracteres." };
        if (conteudo.Length > 50_000) erros["conteudo"] = new[] { "O texto deve ter até 50 mil caracteres." };
        if (status == "publicado" && conteudo.Length < 20) erros["conteudo"] = new[] { "Escreva o texto antes de publicar." };
        if (!string.IsNullOrWhiteSpace(dados.CapaUrl) && capa is null) erros["capaUrl"] = new[] { "Use um link de imagem começando com https://." };

        return (erros, titulo, resumo, conteudo, capa, categoria, status);
    }

    private static async Task<IResult> Criar(
        PostRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var (erros, titulo, resumo, conteudo, capa, categoria, status) = Validar(dados);
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        var baseSlug = ArenaHttp.Slug(titulo);
        if (baseSlug.Length == 0) baseSlug = "post";

        for (var tentativa = 1; tentativa <= 20; tentativa++)
        {
            var slug = tentativa == 1 ? baseSlug : $"{baseSlug}-{tentativa}";

            await using var comando = ArenaHttp.Comando(
                banco,
                """
                INSERT INTO public.blog_posts
                    (slug, titulo, resumo, conteudo, capa_url, categoria, status, destaque, autor_id, publicado_em)
                VALUES ($1, $2, $3, $4, $5, $6, $7::text, $8, $9, CASE WHEN $7::text = 'publicado' THEN NOW() END)
                ON CONFLICT ON CONSTRAINT blog_posts_slug_unico DO NOTHING
                RETURNING id
                """,
                slug, titulo, resumo, conteudo, (object?)capa ?? DBNull.Value, categoria, status,
                dados.Destaque, ArenaHttp.UsuarioId(context));

            if (await comando.ExecuteScalarAsync(ct) is int id)
            {
                return Results.Json(new
                {
                    id, slug,
                    mensagem = status == "publicado" ? "Publicação no ar." : "Rascunho salvo."
                }, statusCode: StatusCodes.Status201Created);
            }
        }

        return ArenaHttp.Erro("Já existem muitas publicações com esse título.", 409);
    }

    private static async Task<IResult> Atualizar(
        int id,
        PostRequest dados,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var (erros, titulo, resumo, conteudo, capa, categoria, status) = Validar(dados);
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.blog_posts
            SET titulo = $2, resumo = $3, conteudo = $4, capa_url = $5, categoria = $6,
                status = $7::text, destaque = $8, atualizado_em = NOW(),
                publicado_em = CASE WHEN $7::text = 'publicado' THEN COALESCE(publicado_em, NOW()) ELSE publicado_em END
            WHERE id = $1
            RETURNING slug
            """,
            id, titulo, resumo, conteudo, (object?)capa ?? DBNull.Value, categoria, status, dados.Destaque);

        return await comando.ExecuteScalarAsync(ct) is string slug
            ? Results.Ok(new { id, slug, mensagem = status == "publicado" ? "Publicação atualizada e no ar." : "Rascunho salvo." })
            : ArenaHttp.Erro("Publicação não encontrada.", 404);
    }

    private static async Task<IResult> Remover(int id, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco, "DELETE FROM public.blog_posts WHERE id = $1", id);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Publicação excluída." })
            : ArenaHttp.Erro("Publicação não encontrada.", 404);
    }

    // Destaca o post e avisa todos os usuários ativos (uma única vez).
    private static async Task<IResult> Anunciar(int id, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        string titulo, resumo, slug;

        await using (var marcar = ArenaHttp.Comando(
            conexao, transacao,
            """
            UPDATE public.blog_posts
            SET destaque = TRUE, anunciado_em = NOW()
            WHERE id = $1 AND status = 'publicado' AND anunciado_em IS NULL
            RETURNING titulo, resumo, slug
            """,
            id))
        {
            await using var leitor = await marcar.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
                return ArenaHttp.Erro("Publique o post antes de anunciar. Cada post só é anunciado uma vez.");

            titulo = leitor.GetString(0);
            resumo = leitor.GetString(1);
            slug = leitor.GetString(2);
        }

        int total;

        await using (var avisar = ArenaHttp.Comando(
            conexao, transacao,
            """
            INSERT INTO public.notificacoes (usuario_id, tipo, titulo, texto, link)
            SELECT id, 'anuncio', left($1, 140), left($2, 500), $3
            FROM public.usuarios
            WHERE desativado = FALSE
            """,
            "📣 " + titulo, resumo, "/blog/" + slug))
        {
            total = await avisar.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new { mensagem = $"Anúncio enviado para {total} usuário(s)." });
    }
}
