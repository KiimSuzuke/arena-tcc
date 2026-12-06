using System.Text.Json;
using Npgsql;

namespace Arena.Api;

// Biblioteca de campeões do League of Legends.
public static class CampeoesEndpoints
{
    public sealed record FavoritoRequest(bool Favorito);

    public sealed record PosicoesRequest(string[]? Posicoes);

    public static void MapearCampeoes(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/campeoes").ComProtecaoDeEscrita();

        grupo.MapGet("", Listar);
        grupo.MapPost("/{campeaoId}/favorito", Favoritar).RequireAuthorization();
        grupo.MapPost("/{campeaoId}/posicoes", DefinirPosicoes).RequireAuthorization();
        grupo.MapPost("/sincronizar", Sincronizar).RequireAuthorization();
    }

    // Garante o catálogo e devolve 503 quando não há nenhum salvo e a Riot
    // não respondeu. Nunca devolve dados fictícios.
    public static async Task<IResult?> PrepararCatalogo(
        SincronizadorCampeoes sincronizador,
        CancellationToken ct,
        bool forcar = false)
    {
        try
        {
            await sincronizador.GarantirCatalogo(forcar, ct);
            return null;
        }
        catch (Exception ex) when (
            !ct.IsCancellationRequested &&
            ex is HttpRequestException or TaskCanceledException
                or JsonException or InvalidOperationException)
        {
            return ArenaHttp.Erro(
                "Não foi possível obter os campeões do Riot Data Dragon. Confira a conexão do servidor e tente novamente.",
                503
            );
        }
    }

    private static async Task<IResult> Listar(
        HttpContext context,
        NpgsqlDataSource banco,
        SincronizadorCampeoes sincronizador,
        CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";

        var falha = await PrepararCatalogo(sincronizador, ct);
        if (falha is not null) return falha;

        const string sql = """
            SELECT jsonb_build_object(
                'versao', (SELECT versao FROM public.lol_catalogo WHERE id = 1),
                'atualizadoEm', (SELECT atualizado_em FROM public.lol_catalogo WHERE id = 1),
                'podeEditar', COALESCE((
                    SELECT administrador FROM public.usuarios
                    WHERE id = $1 AND desativado = FALSE
                ), FALSE),
                'campeoes', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'id', c.id,
                            'chave', c.chave,
                            'nome', c.nome,
                            'titulo', c.titulo,
                            'tags', to_jsonb(c.tags),
                            'imagem', 'https://ddragon.leagueoflegends.com/cdn/'
                                || c.versao || '/img/champion/' || c.imagem,
                            'posicoes', COALESCE((
                                SELECT jsonb_agg(p.posicao ORDER BY p.taxa DESC NULLS LAST, p.posicao)
                                FROM public.lol_campeao_posicoes p
                                WHERE p.campeao_id = c.id
                            ), '[]'::jsonb),
                            'posicoesManuais', EXISTS (
                                SELECT 1 FROM public.lol_campeao_posicoes p
                                WHERE p.campeao_id = c.id AND p.origem = 'manual'
                            ),
                            'favorito', EXISTS (
                                SELECT 1 FROM public.usuario_campeoes_favoritos f
                                WHERE f.campeao_id = c.id AND f.usuario_id = $1
                            )
                        )
                        ORDER BY c.nome
                    )
                    FROM public.lol_campeoes c
                    WHERE c.ativo
                ), '[]'::jsonb)
            )::text
            """;

        await using var comando = ArenaHttp.Comando(banco, sql, ArenaHttp.UsuarioId(context));

        return Results.Content(
            (string)(await comando.ExecuteScalarAsync(ct))!,
            "application/json"
        );
    }

    private static async Task<IResult> Favoritar(
        string campeaoId,
        FavoritoRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);

        var sql = dados.Favorito
            ? """
              INSERT INTO public.usuario_campeoes_favoritos (usuario_id, campeao_id)
              SELECT $1, id FROM public.lol_campeoes WHERE id = $2 AND ativo
              ON CONFLICT DO NOTHING
              RETURNING campeao_id
              """
            : """
              DELETE FROM public.usuario_campeoes_favoritos
              WHERE usuario_id = $1 AND campeao_id = $2
              """;

        await using var comando = ArenaHttp.Comando(banco, sql, usuarioId, campeaoId);

        try
        {
            await comando.ExecuteNonQueryAsync(ct);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            return Results.Unauthorized();
        }

        return Results.Ok(new { campeaoId, favorito = dados.Favorito });
    }

    // Somente administradores ajustam as posições de um campeão.
    // Lista vazia devolve o campeão às posições automáticas.
    private static async Task<IResult> DefinirPosicoes(
        string campeaoId,
        PosicoesRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        if (!await ArenaHttp.EhAdministrador(banco, ArenaHttp.UsuarioId(context), ct))
        {
            return ArenaHttp.Erro("Somente administradores podem alterar posições.", 403);
        }

        var posicoes = (dados.Posicoes ?? Array.Empty<string>())
            .Select(p => p?.Trim().ToUpperInvariant() ?? "")
            .Distinct()
            .ToArray();

        if (posicoes.Any(p => !ArenaHttp.Posicoes.Contains(p)))
        {
            return ArenaHttp.Erro("Use apenas TOP, JGL, MID, AD ou SUP.");
        }

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        await using (var existe = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT 1 FROM public.lol_campeoes WHERE id = $1",
            campeaoId))
        {
            if (await existe.ExecuteScalarAsync(ct) is null)
            {
                return ArenaHttp.Erro("Campeão não encontrado.", 404);
            }
        }

        await using (var limpar = ArenaHttp.Comando(
            conexao, transacao,
            posicoes.Length == 0
                ? "DELETE FROM public.lol_campeao_posicoes WHERE campeao_id = $1 AND origem = 'manual'"
                : "DELETE FROM public.lol_campeao_posicoes WHERE campeao_id = $1",
            campeaoId))
        {
            await limpar.ExecuteNonQueryAsync(ct);
        }

        foreach (var posicao in posicoes)
        {
            await using var inserir = ArenaHttp.Comando(
                conexao, transacao,
                """
                INSERT INTO public.lol_campeao_posicoes (campeao_id, posicao, origem)
                VALUES ($1, $2, 'manual')
                """,
                campeaoId, posicao
            );

            await inserir.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new
        {
            campeaoId,
            posicoes,
            mensagem = posicoes.Length == 0
                ? "Posições manuais removidas. As automáticas voltam ao sincronizar o catálogo ou na próxima versão do jogo."
                : "Posições salvas."
        });
    }

    private static async Task<IResult> Sincronizar(
        HttpContext context,
        NpgsqlDataSource banco,
        SincronizadorCampeoes sincronizador,
        CancellationToken ct)
    {
        if (!await ArenaHttp.EhAdministrador(banco, ArenaHttp.UsuarioId(context), ct))
        {
            return ArenaHttp.Erro("Somente administradores podem sincronizar o catálogo.", 403);
        }

        var falha = await PrepararCatalogo(sincronizador, ct, forcar: true);

        return falha ?? Results.Ok(new { mensagem = "Catálogo sincronizado com o Data Dragon." });
    }
}
