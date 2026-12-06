using System.Security.Claims;
using Npgsql;

namespace Arena.Api;

public static class CandidaturasEndpoints
{
    public static void MapCandidaturasEndpoints(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/equipes/{id:int}/candidaturas")
            .RequireAuthorization();

        grupo.AddEndpointFilter(async (contexto, proximo) =>
        {
            var http = contexto.HttpContext;

            http.Response.Headers.CacheControl = "no-store";

            if (!int.TryParse(
                http.User.FindFirstValue(ClaimTypes.NameIdentifier),
                out var usuarioId))
            {
                return Results.Unauthorized();
            }

            if (HttpMethods.IsPost(http.Request.Method))
            {
                var origem = http.Request.Headers.Origin.ToString();

                if (
                    http.Request.Headers["X-Arena-Request"] != "1" ||
                    (
                        !ArenaHttp.OrigemPermitida(origem)
                    )
                )
                {
                    return Results.Json(
                        new { mensagem = "Requisição não permitida." },
                        statusCode: StatusCodes.Status403Forbidden
                    );
                }
            }

            var dataSource = http.RequestServices
                .GetRequiredService<NpgsqlDataSource>();

            await using var comando = dataSource.CreateCommand(
                "SELECT EXISTS(SELECT 1 FROM public.usuarios WHERE id = $1);"
            );

            comando.Parameters.AddWithValue(usuarioId);

            var existe = (bool)(await comando.ExecuteScalarAsync(
                http.RequestAborted
            ))!;

            if (!existe)
            {
                return Results.Unauthorized();
            }

            return await proximo(contexto);
        });

        grupo.MapGet("", async Task<IResult> (
            int id,
            HttpContext context,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            var usuarioId = int.Parse(
                context.User.FindFirstValue(ClaimTypes.NameIdentifier)!
            );

            const string sql = """
                SELECT
                    e.capitao_id,
                    EXISTS(
                        SELECT 1
                        FROM public.equipe_integrantes
                        WHERE equipe_id = e.id AND usuario_id = $2
                    ),
                    (
                        SELECT status
                        FROM public.equipe_candidaturas
                        WHERE equipe_id = e.id AND usuario_id = $2
                    )
                FROM public.equipes e
                WHERE e.id = $1;
                """;

            int capitaoId;
            bool integrante;
            string? minhaCandidatura;

            await using (var comando = dataSource.CreateCommand(sql))
            {
                comando.Parameters.AddWithValue(id);
                comando.Parameters.AddWithValue(usuarioId);

                await using var leitor = await comando.ExecuteReaderAsync(
                    cancellationToken
                );

                if (!await leitor.ReadAsync(cancellationToken))
                {
                    return Results.NotFound(new
                    {
                        mensagem = "Time não encontrado."
                    });
                }

                capitaoId = leitor.GetInt32(0);
                integrante = leitor.GetBoolean(1);
                minhaCandidatura = leitor.IsDBNull(2)
                    ? null
                    : leitor.GetString(2);
            }

            var capitao = capitaoId == usuarioId;
            var candidaturas = new List<object>();

            if (capitao)
            {
                const string sqlPendentes = """
                    SELECT c.usuario_id, u.nome
                    FROM public.equipe_candidaturas c
                    JOIN public.usuarios u ON u.id = c.usuario_id
                    JOIN public.equipes e ON e.id = c.equipe_id
                    WHERE c.equipe_id = $1
                        AND e.capitao_id = $2
                        AND c.status = 'pendente'
                    ORDER BY c.criado_em, c.usuario_id;
                    """;

                await using var comando = dataSource.CreateCommand(
                    sqlPendentes
                );

                comando.Parameters.AddWithValue(id);
                comando.Parameters.AddWithValue(usuarioId);

                await using var leitor = await comando.ExecuteReaderAsync(
                    cancellationToken
                );

                while (await leitor.ReadAsync(cancellationToken))
                {
                    candidaturas.Add(new
                    {
                        usuarioId = leitor.GetInt32(0),
                        nome = leitor.GetString(1)
                    });
                }
            }

            return Results.Ok(new
            {
                capitao,
                integrante,
                minhaCandidatura,
                candidaturas
            });
        });

        grupo.MapPost("", async Task<IResult> (
            int id,
            HttpContext context,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            var usuarioId = int.Parse(
                context.User.FindFirstValue(ClaimTypes.NameIdentifier)!
            );

            await using var conexao = await dataSource.OpenConnectionAsync(
                cancellationToken
            );

            await using var transacao = await conexao.BeginTransactionAsync(
                cancellationToken
            );

            var capitaoId = await BloquearEquipe(
                id, conexao, transacao, cancellationToken
            );

            if (capitaoId is null)
            {
                return Results.NotFound(new
                {
                    mensagem = "Time não encontrado."
                });
            }

            if (capitaoId == usuarioId)
            {
                return Results.Conflict(new
                {
                    mensagem = "Você já é o capitão deste time."
                });
            }

            const string sqlIntegrante = """
                SELECT EXISTS(
                    SELECT 1
                    FROM public.equipe_integrantes
                    WHERE equipe_id = $1 AND usuario_id = $2
                );
                """;

            await using (var comando = new NpgsqlCommand(
                sqlIntegrante, conexao, transacao))
            {
                comando.Parameters.AddWithValue(id);
                comando.Parameters.AddWithValue(usuarioId);

                var integrante = (bool)(await comando.ExecuteScalarAsync(
                    cancellationToken
                ))!;

                if (integrante)
                {
                    return Results.Conflict(new
                    {
                        mensagem = "Você já faz parte deste time."
                    });
                }
            }

            const string sql = """
                INSERT INTO public.equipe_candidaturas
                    (equipe_id, usuario_id)
                VALUES ($1, $2)
                ON CONFLICT (equipe_id, usuario_id) DO NOTHING;
                """;

            await using var inserir = new NpgsqlCommand(
                sql, conexao, transacao
            );

            inserir.Parameters.AddWithValue(id);
            inserir.Parameters.AddWithValue(usuarioId);

            var alterados = await inserir.ExecuteNonQueryAsync(
                cancellationToken
            );

            if (alterados == 0)
            {
                return Results.Conflict(new
                {
                    mensagem = "Você já enviou uma candidatura para este time."
                });
            }

            await transacao.CommitAsync(cancellationToken);

            return Results.Json(
                new { mensagem = "Candidatura enviada." },
                statusCode: StatusCodes.Status201Created
            );
        });

        grupo.MapPost("/{usuarioId:int}/{decisao}", async Task<IResult> (
            int id,
            int usuarioId,
            string decisao,
            HttpContext context,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            if (decisao is not ("aceitar" or "recusar"))
            {
                return Results.BadRequest(new
                {
                    mensagem = "Decisão inválida."
                });
            }

            var solicitanteId = int.Parse(
                context.User.FindFirstValue(ClaimTypes.NameIdentifier)!
            );

            await using var conexao = await dataSource.OpenConnectionAsync(
                cancellationToken
            );

            await using var transacao = await conexao.BeginTransactionAsync(
                cancellationToken
            );

            var capitaoId = await BloquearEquipe(
                id, conexao, transacao, cancellationToken
            );

            if (capitaoId is null)
            {
                return Results.NotFound(new
                {
                    mensagem = "Time não encontrado."
                });
            }

            if (capitaoId != solicitanteId)
            {
                return Results.Json(
                    new
                    {
                        mensagem = "Somente o capitão pode responder às candidaturas."
                    },
                    statusCode: StatusCodes.Status403Forbidden
                );
            }

            const string sql = """
                UPDATE public.equipe_candidaturas
                SET status = $3,
                    respondido_em = CURRENT_TIMESTAMP
                WHERE equipe_id = $1
                    AND usuario_id = $2
                    AND status = 'pendente';
                """;

            await using (var comando = new NpgsqlCommand(
                sql, conexao, transacao))
            {
                comando.Parameters.AddWithValue(id);
                comando.Parameters.AddWithValue(usuarioId);
                comando.Parameters.AddWithValue(
                    decisao == "aceitar" ? "aceita" : "recusada"
                );

                var alterados = await comando.ExecuteNonQueryAsync(
                    cancellationToken
                );

                if (alterados == 0)
                {
                    return Results.Conflict(new
                    {
                        mensagem = "Esta candidatura não está mais pendente."
                    });
                }
            }

            if (decisao == "aceitar")
            {
                const string sqlIntegrante = """
                    INSERT INTO public.equipe_integrantes
                        (equipe_id, usuario_id)
                    VALUES ($1, $2)
                    ON CONFLICT (equipe_id, usuario_id) DO NOTHING;
                    """;

                await using var comando = new NpgsqlCommand(
                    sqlIntegrante, conexao, transacao
                );

                comando.Parameters.AddWithValue(id);
                comando.Parameters.AddWithValue(usuarioId);

                await comando.ExecuteNonQueryAsync(cancellationToken);
            }

            await transacao.CommitAsync(cancellationToken);

            return Results.Ok(new
            {
                mensagem = decisao == "aceitar"
                    ? "Jogador aceito no time."
                    : "Candidatura recusada."
            });
        });
    }

    private static async Task<int?> BloquearEquipe(
        int id,
        NpgsqlConnection conexao,
        NpgsqlTransaction transacao,
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT capitao_id
            FROM public.equipes
            WHERE id = $1
            FOR UPDATE;
            """;

        await using var comando = new NpgsqlCommand(
            sql, conexao, transacao
        );

        comando.Parameters.AddWithValue(id);

        var resultado = await comando.ExecuteScalarAsync(
            cancellationToken
        );

        return resultado is int capitaoId ? capitaoId : null;
    }
}