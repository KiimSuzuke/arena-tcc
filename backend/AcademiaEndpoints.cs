using Npgsql;

namespace Arena.Api;

// Academia ARENA: cursos, aulas e progresso de cada jogador.
public static class AcademiaEndpoints
{
    public sealed record ConcluirRequest(bool Concluida);

    public sealed record CursoRequest(
        int? Id, string? Titulo, string? Resumo, string? Nivel, string? Categoria, int Ordem, bool Publicado);

    public sealed record AulaRequest(
        int? Id, int CursoId, int Ordem, string? Titulo, string? Conteudo, string? VideoUrl, int? DuracaoMin);

    private static readonly string[] Niveis = { "iniciante", "intermediario", "avancado" };

    public static void MapearAcademia(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/academia").ComProtecaoDeEscrita();

        grupo.MapGet("", Listar);
        grupo.MapGet("/cursos/{slug}", Curso);
        grupo.MapPost("/aulas/{id:int}/concluir", Concluir).RequireAuthorization();

        var admin = app.MapGroup("/api/academia/admin")
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();

        admin.MapPost("/cursos", SalvarCurso);
        admin.MapPost("/cursos/{id:int}/remover", RemoverCurso);
        admin.MapPost("/aulas", SalvarAula);
        admin.MapPost("/aulas/{id:int}/remover", RemoverAula);
    }

    private static async Task<bool> Admin(HttpContext context, NpgsqlDataSource banco, CancellationToken ct) =>
        await ArenaHttp.EhAdministrador(banco, ArenaHttp.UsuarioId(context), ct);

    private static async Task<IResult> Listar(HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT jsonb_build_object(
                'podeEditar', $2::boolean,
                'logado', $1 > 0,
                'cursos', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', c.id,
                        'slug', c.slug,
                        'titulo', c.titulo,
                        'resumo', c.resumo,
                        'nivel', c.nivel,
                        'categoria', c.categoria,
                        'ordem', c.ordem,
                        'publicado', c.publicado,
                        'aulas', (SELECT COUNT(*) FROM public.academia_aulas a WHERE a.curso_id = c.id),
                        'minutos', (SELECT COALESCE(SUM(duracao_min), 0) FROM public.academia_aulas a WHERE a.curso_id = c.id),
                        'concluidas', (
                            SELECT COUNT(*) FROM public.academia_progresso p
                            JOIN public.academia_aulas a ON a.id = p.aula_id
                            WHERE a.curso_id = c.id AND p.usuario_id = $1)
                    ) ORDER BY c.ordem, c.id)
                    FROM public.academia_cursos c
                    WHERE c.publicado OR $2::boolean
                ), '[]'::jsonb)
            )::text
            """,
            ArenaHttp.UsuarioId(context), await Admin(context, banco, ct));

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Curso(string slug, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT jsonb_build_object(
                'id', c.id,
                'slug', c.slug,
                'titulo', c.titulo,
                'resumo', c.resumo,
                'nivel', c.nivel,
                'categoria', c.categoria,
                'ordem', c.ordem,
                'publicado', c.publicado,
                'podeEditar', $3::boolean,
                'logado', $2 > 0,
                'aulas', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', a.id,
                        'ordem', a.ordem,
                        'titulo', a.titulo,
                        'conteudo', a.conteudo,
                        'videoId', a.video_url,
                        'duracaoMin', a.duracao_min,
                        'concluida', EXISTS (
                            SELECT 1 FROM public.academia_progresso p
                            WHERE p.aula_id = a.id AND p.usuario_id = $2)
                    ) ORDER BY a.ordem)
                    FROM public.academia_aulas a
                    WHERE a.curso_id = c.id
                ), '[]'::jsonb)
            )::text
            FROM public.academia_cursos c
            WHERE c.slug = $1 AND (c.publicado OR $3::boolean)
            """,
            slug, ArenaHttp.UsuarioId(context), await Admin(context, banco, ct));

        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Text(json, "application/json")
            : ArenaHttp.Erro("Curso não encontrado.", 404);
    }

    private static async Task<IResult> Concluir(
        int id,
        ConcluirRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);

        await using (var comando = ArenaHttp.Comando(
            banco,
            dados.Concluida
                ? """
                  INSERT INTO public.academia_progresso (usuario_id, aula_id)
                  SELECT $1, a.id FROM public.academia_aulas a
                  JOIN public.academia_cursos c ON c.id = a.curso_id AND c.publicado
                  WHERE a.id = $2
                  ON CONFLICT DO NOTHING
                  """
                : "DELETE FROM public.academia_progresso WHERE usuario_id = $1 AND aula_id = $2",
            usuarioId, id))
        {
            if (await comando.ExecuteNonQueryAsync(ct) == 0)
                return Results.Ok(new { mensagem = "Nada a alterar.", cursoConcluido = false });
        }

        if (!dados.Concluida) return Results.Ok(new { mensagem = "Aula desmarcada.", cursoConcluido = false });

        // Concluiu a última aula do curso? Avisa com uma notificação.
        await using var conferir = ArenaHttp.Comando(
            banco,
            """
            SELECT c.titulo, c.slug
            FROM public.academia_aulas a
            JOIN public.academia_cursos c ON c.id = a.curso_id
            WHERE a.id = $2
              AND NOT EXISTS (
                  SELECT 1 FROM public.academia_aulas x
                  WHERE x.curso_id = c.id
                    AND NOT EXISTS (
                        SELECT 1 FROM public.academia_progresso p
                        WHERE p.aula_id = x.id AND p.usuario_id = $1))
            """,
            usuarioId, id);

        await using var leitor = await conferir.ExecuteReaderAsync(ct);

        if (await leitor.ReadAsync(ct))
        {
            var titulo = leitor.GetString(0);
            var slug = leitor.GetString(1);
            await leitor.DisposeAsync();

            await PlataformaEndpoints.Notificar(
                banco, usuarioId, "academia", "🎓 Curso concluído: " + titulo,
                "Você concluiu todas as aulas. Bom trabalho!", "/academia/" + slug, ct);

            return Results.Ok(new { mensagem = "Curso concluído!", cursoConcluido = true });
        }

        return Results.Ok(new { mensagem = "Aula concluída.", cursoConcluido = false });
    }

    private static async Task<IResult> SalvarCurso(CursoRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        var titulo = dados.Titulo?.Trim() ?? "";
        var resumo = dados.Resumo?.Trim() ?? "";
        var categoria = dados.Categoria?.Trim() ?? "";
        var nivel = Niveis.Contains(dados.Nivel) ? dados.Nivel! : "iniciante";

        var erros = new Dictionary<string, string[]>();
        if (titulo.Length is < 3 or > 120) erros["titulo"] = new[] { "O título deve ter entre 3 e 120 caracteres." };
        if (resumo.Length > 400) erros["resumo"] = new[] { "O resumo deve ter até 400 caracteres." };
        if (categoria.Length is < 2 or > 40) erros["categoria"] = new[] { "A categoria deve ter entre 2 e 40 caracteres." };
        if (dados.Ordem is < 0 or > 999) erros["ordem"] = new[] { "A ordem deve estar entre 0 e 999." };
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        if (dados.Id is int id)
        {
            await using var atualizar = ArenaHttp.Comando(
                banco,
                """
                UPDATE public.academia_cursos
                SET titulo = $2, resumo = $3, nivel = $4, categoria = $5, ordem = $6, publicado = $7, atualizado_em = NOW()
                WHERE id = $1
                RETURNING slug
                """,
                id, titulo, resumo, nivel, categoria, (short)dados.Ordem, dados.Publicado);

            return await atualizar.ExecuteScalarAsync(ct) is string slugAtual
                ? Results.Ok(new { id, slug = slugAtual, mensagem = "Curso atualizado." })
                : ArenaHttp.Erro("Curso não encontrado.", 404);
        }

        var baseSlug = ArenaHttp.Slug(titulo);
        if (baseSlug.Length == 0) baseSlug = "curso";

        for (var n = 1; n <= 20; n++)
        {
            var slug = n == 1 ? baseSlug : $"{baseSlug}-{n}";

            await using var criar = ArenaHttp.Comando(
                banco,
                """
                INSERT INTO public.academia_cursos (slug, titulo, resumo, nivel, categoria, ordem, publicado)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                ON CONFLICT ON CONSTRAINT academia_cursos_slug_unico DO NOTHING
                RETURNING id
                """,
                slug, titulo, resumo, nivel, categoria, (short)dados.Ordem, dados.Publicado);

            if (await criar.ExecuteScalarAsync(ct) is int novo)
                return Results.Json(new { id = novo, slug, mensagem = "Curso criado." }, statusCode: 201);
        }

        return ArenaHttp.Erro("Já existem muitos cursos com esse título.", 409);
    }

    private static async Task<IResult> RemoverCurso(int id, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco, "DELETE FROM public.academia_cursos WHERE id = $1", id);
        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Curso excluído." })
            : ArenaHttp.Erro("Curso não encontrado.", 404);
    }

    private static async Task<IResult> SalvarAula(AulaRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        var titulo = dados.Titulo?.Trim() ?? "";
        var conteudo = dados.Conteudo?.Replace("\r\n", "\n").Trim() ?? "";
        var video = string.IsNullOrWhiteSpace(dados.VideoUrl)
            ? null
            : TransmissoesEndpoints.NormalizarCanal("youtube", dados.VideoUrl);

        var erros = new Dictionary<string, string[]>();
        if (titulo.Length is < 3 or > 140) erros["titulo"] = new[] { "O título deve ter entre 3 e 140 caracteres." };
        if (conteudo.Length > 30_000) erros["conteudo"] = new[] { "O conteúdo deve ter até 30 mil caracteres." };
        if (dados.Ordem is < 1 or > 200) erros["ordem"] = new[] { "A ordem deve estar entre 1 e 200." };
        if (dados.DuracaoMin is < 1 or > 600) erros["duracaoMin"] = new[] { "A duração deve estar entre 1 e 600 minutos." };
        if (!string.IsNullOrWhiteSpace(dados.VideoUrl) && video is null)
            erros["videoUrl"] = new[] { "Use um link de vídeo do YouTube." };
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        try
        {
            if (dados.Id is int id)
            {
                await using var atualizar = ArenaHttp.Comando(
                    banco,
                    """
                    UPDATE public.academia_aulas
                    SET ordem = $2, titulo = $3, conteudo = $4, video_url = $5, duracao_min = $6
                    WHERE id = $1
                    """,
                    id, (short)dados.Ordem, titulo, conteudo, (object?)video ?? DBNull.Value,
                    dados.DuracaoMin is int d ? (object)(short)d : DBNull.Value);

                return await atualizar.ExecuteNonQueryAsync(ct) > 0
                    ? Results.Ok(new { id, mensagem = "Aula atualizada." })
                    : ArenaHttp.Erro("Aula não encontrada.", 404);
            }

            await using var criar = ArenaHttp.Comando(
                banco,
                """
                INSERT INTO public.academia_aulas (curso_id, ordem, titulo, conteudo, video_url, duracao_min)
                SELECT $1, $2, $3, $4, $5, $6
                WHERE EXISTS (SELECT 1 FROM public.academia_cursos WHERE id = $1)
                RETURNING id
                """,
                dados.CursoId, (short)dados.Ordem, titulo, conteudo, (object?)video ?? DBNull.Value,
                dados.DuracaoMin is int m ? (object)(short)m : DBNull.Value);

            return await criar.ExecuteScalarAsync(ct) is int novo
                ? Results.Json(new { id = novo, mensagem = "Aula criada." }, statusCode: 201)
                : ArenaHttp.Erro("Curso não encontrado.", 404);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return ArenaHttp.Erro("Já existe uma aula com essa ordem neste curso.", 409);
        }
    }

    private static async Task<IResult> RemoverAula(int id, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco, "DELETE FROM public.academia_aulas WHERE id = $1", id);
        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Aula excluída." })
            : ArenaHttp.Erro("Aula não encontrada.", 404);
    }
}
