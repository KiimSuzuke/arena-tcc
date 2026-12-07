using System.Security.Claims;
using Npgsql;

namespace Arena.Api;

public static class EstatisticasEndpoints
{
    public sealed record SalvarRequest(
        int UsuarioId,
        int EquipeId,
        string? CampeaoId,
        string? Lane,
        int? Abates,
        int? Mortes,
        int? Assistencias,
        int Versao,
        int? Dano = null,
        int? Farm = null,
        int? Visao = null,
        int? Objetivos = null
    );

    public static void MapearEstatisticas(this WebApplication app)
    {
        app.MapGet(
            "/api/campeonatos/{id:int}/confrontos/{partidaId:int}/estatisticas",
            Consultar
        ).RequireAuthorization();

        app.MapPost(
            "/api/campeonatos/{id:int}/confrontos/{partidaId:int}/estatisticas",
            Salvar
        ).RequireAuthorization();
    }

    private static int UsuarioAtual(HttpContext context)
    {
        return int.TryParse(
            context.User.FindFirstValue(ClaimTypes.NameIdentifier),
            out var id
        ) ? id : 0;
    }

    private static IResult Erro(string mensagem, int status = 400)
    {
        return Results.Json(
            new { mensagem },
            statusCode: status
        );
    }

    private static NpgsqlCommand Comando(
        NpgsqlConnection conexao,
        NpgsqlTransaction? transacao,
        string sql,
        params object[] valores)
    {
        var comando = new NpgsqlCommand(sql, conexao, transacao);

        foreach (var valor in valores)
        {
            comando.Parameters.AddWithValue(valor);
        }

        return comando;
    }

    private static async Task<IResult> Consultar(
        int id,
        int partidaId,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";

        var usuarioId = UsuarioAtual(context);

        await using var conexao = await banco.OpenConnectionAsync(ct);

        await using (var permissao = Comando(
            conexao,
            null,
            """
            SELECT EXISTS (
                SELECT 1
                FROM public.campeonato_organizadores
                WHERE campeonato_id = $1 AND usuario_id = $2
            )
            OR EXISTS (
                SELECT 1 FROM public.usuarios AS adm
                WHERE adm.id = $2 AND adm.administrador AND NOT adm.desativado
            )
            """,
            id,
            usuarioId))
        {
            if (await permissao.ExecuteScalarAsync(ct) is not true)
            {
                return Erro(
                    "Somente o organizador pode consultar este formulário.",
                    403
                );
            }
        }

        const string sql = """
            SELECT jsonb_build_object(
                'partidaId', p.id,
                'status', p.status,

                -- Picks do Draft concluído mais recente desta partida, usados
                -- para sugerir campeão e lane de cada jogador escalado.
                'sugestoes', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'usuarioId', dj.usuario_id,
                            'equipeId', CASE WHEN a.lado = 'AZUL'
                                THEN uj.equipe_azul_id ELSE uj.equipe_vermelha_id END,
                            'campeaoId', a.campeao_id,
                            'lane', a.posicao,
                            'jogo', uj.numero
                        )
                    )
                    FROM (
                        SELECT j.numero, j.equipe_azul_id, j.equipe_vermelha_id, d.id AS draft_id
                        FROM public.partida_jogos j
                        JOIN public.drafts d ON d.jogo_id = j.id
                        WHERE j.partida_id = p.id AND d.status = 'concluido'
                        ORDER BY j.numero DESC
                        LIMIT 1
                    ) AS uj
                    JOIN public.draft_acoes a
                        ON a.draft_id = uj.draft_id AND a.tipo = 'PICK'
                    JOIN public.draft_jogadores dj
                        ON dj.draft_id = uj.draft_id
                       AND dj.lado = a.lado
                       AND dj.posicao = a.posicao
                    WHERE dj.usuario_id IS NOT NULL
                ), '[]'::jsonb),

                'jogadores', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'usuarioId', u.id,
                            'nome', u.nome,
                            'equipeId', candidatos.equipe_id
                        )
                        ORDER BY candidatos.equipe_id, u.nome, u.id
                    )
                    FROM (
                        SELECT i.usuario_id, i.equipe_id
                        FROM public.equipe_integrantes i
                        WHERE i.equipe_id IN (
                            p.equipe_a_id, p.equipe_b_id
                        )

                        UNION

                        SELECT d.usuario_id, d.equipe_id
                        FROM public.arena_desempenhos d
                        WHERE d.partida_id = p.id
                    ) candidatos
                    JOIN public.usuarios u
                        ON u.id = candidatos.usuario_id
                    WHERE u.desativado = FALSE
                ), '[]'::jsonb),

                'registros', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'usuarioId', d.usuario_id,
                            'nome', CASE
                                WHEN u.desativado THEN 'Conta desativada'
                                ELSE u.nome
                            END,
                            'equipeId', d.equipe_id,
                            'campeaoId', d.campeao_id,
                            'lane', d.lane,
                            'abates', d.abates,
                            'mortes', d.mortes,
                            'assistencias', d.assistencias,
                            'dano', d.dano,
                            'farm', d.farm,
                            'visao', d.visao,
                            'objetivos', d.objetivos,
                            'versao', d.versao
                        )
                        ORDER BY d.equipe_id, d.lane, d.usuario_id
                    )
                    FROM public.arena_desempenhos d
                    JOIN public.usuarios u ON u.id = d.usuario_id
                    WHERE d.partida_id = p.id
                ), '[]'::jsonb)
            )::text
            FROM public.campeonato_partidas p
            WHERE p.id = $1 AND p.campeonato_id = $2
            """;

        await using var comando = Comando(
            conexao, null, sql, partidaId, id
        );

        var resultado = await comando.ExecuteScalarAsync(ct);

        return resultado is string json
            ? Results.Content(json, "application/json")
            : Erro("Partida não encontrada neste campeonato.", 404);
    }

    private static async Task<IResult> Salvar(
        int id,
        int partidaId,
        SalvarRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CatalogoCampeoes catalogo,
        CancellationToken ct)
    {
        var organizadorId = UsuarioAtual(context);

        if (organizadorId <= 0)
        {
            return Results.Unauthorized();
        }

        var origem = context.Request.Headers.Origin.ToString();

        if (
            context.Request.Headers["X-Arena-Request"] != "1" ||
            (
                !ArenaHttp.OrigemPermitida(origem)
            )
        )
        {
            return Erro("Requisição inválida.", 403);
        }

        var campeaoId = dados.CampeaoId?.Trim() ?? "";
        var lane = dados.Lane?.Trim().ToUpperInvariant() ?? "";

        if (
            dados.UsuarioId <= 0 ||
            dados.EquipeId <= 0 ||
            dados.Versao < 0 ||
            campeaoId.Length is < 1 or > 80 ||
            lane is not ("TOP" or "JGL" or "MID" or "AD" or "SUP") ||
            dados.Dano is < 0 or > 500000 ||
            dados.Farm is < 0 or > 3000 ||
            dados.Visao is < 0 or > 1000 ||
            dados.Objetivos is < 0 or > 100 ||
            dados.Abates is null or < 0 or > 1000 ||
            dados.Mortes is null or < 0 or > 1000 ||
            dados.Assistencias is null or < 0 or > 1000
        )
        {
            return Erro(
                "Preencha jogador, equipe, campeão, lane e os três números de K/D/A."
            );
        }

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        // Mantém a permissão estável até o fim desta gravação.
        await using (var permissao = Comando(
            conexao,
            transacao,
            """
            SELECT u.id
            FROM public.usuarios AS u
            WHERE u.id = $2
              AND u.desativado = FALSE
              AND (
                  u.administrador
                  OR EXISTS (
                      SELECT 1
                      FROM public.campeonato_organizadores AS o
                      WHERE o.campeonato_id = $1 AND o.usuario_id = u.id
                  )
              )
            FOR SHARE OF u
            """,
            id,
            organizadorId))
        {
            if (await permissao.ExecuteScalarAsync(ct) is not int)
            {
                return Erro(
                    "Somente um organizador deste campeonato pode salvar estatísticas.",
                    403
                );
            }
        }

        // Serializa alterações de estatísticas da mesma partida.
        int equipeA;
        int equipeB;
        string status;

        await using (var partida = Comando(
            conexao,
            transacao,
            """
            SELECT equipe_a_id, equipe_b_id, status
            FROM public.campeonato_partidas
            WHERE id = $1 AND campeonato_id = $2
            FOR UPDATE
            """,
            partidaId,
            id))
        {
            await using var leitor = await partida.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
            {
                return Erro("Partida não encontrada.", 404);
            }

            equipeA = leitor.GetInt32(0);
            equipeB = leitor.GetInt32(1);
            status = leitor.GetString(2);
        }

        if (status != "finalizada")
        {
            return Erro(
                "Registre primeiro a vencedora e finalize a partida.",
                409
            );
        }

        if (dados.EquipeId != equipeA && dados.EquipeId != equipeB)
        {
            return Erro("A equipe não participa desta partida.");
        }

        await using (var jogador = Comando(
            conexao,
            transacao,
            """
            SELECT EXISTS (
                SELECT 1
                FROM public.usuarios u
                WHERE u.id = $1
                  AND u.desativado = FALSE
                  AND (
                      EXISTS (
                          SELECT 1
                          FROM public.equipe_integrantes i
                          WHERE i.usuario_id = u.id
                            AND i.equipe_id = $2
                      )
                      OR EXISTS (
                          SELECT 1
                          FROM public.arena_desempenhos d
                          WHERE d.partida_id = $3
                            AND d.usuario_id = u.id
                            AND d.equipe_id = $2
                      )
                  )
            )
            """,
            dados.UsuarioId,
            dados.EquipeId,
            partidaId))
        {
            if (await jogador.ExecuteScalarAsync(ct) is not true)
            {
                return Erro(
                    "O jogador não está disponível no elenco desta equipe."
                );
            }
        }

        // Um jogador não pode representar os dois lados.
        await using (var lado = Comando(
            conexao,
            transacao,
            """
            SELECT equipe_id
            FROM public.arena_desempenhos
            WHERE partida_id = $1 AND usuario_id = $2
            """,
            partidaId,
            dados.UsuarioId))
        {
            if (
                await lado.ExecuteScalarAsync(ct) is int equipeAnterior &&
                equipeAnterior != dados.EquipeId
            )
            {
                return Erro(
                    "Este jogador já foi registrado pela outra equipe nesta partida.",
                    409
                );
            }
        }

        // Fluxo de LoL 5x5: uma pessoa por lane de cada equipe.
        await using (var posicao = Comando(
            conexao,
            transacao,
            """
            SELECT EXISTS (
                SELECT 1
                FROM public.arena_desempenhos
                WHERE partida_id = $1
                  AND equipe_id = $2
                  AND lane = $3
                  AND usuario_id <> $4
            )
            """,
            partidaId,
            dados.EquipeId,
            lane,
            dados.UsuarioId))
        {
            if (await posicao.ExecuteScalarAsync(ct) is true)
            {
                return Erro(
                    "Esta lane já foi registrada para outro jogador da equipe.",
                    409
                );
            }
        }

        try
        {
            if (!await catalogo.Existe(campeaoId, ct))
            {
                return Erro("Selecione um campeão válido.");
            }
        }
        catch (Exception ex) when (
            !ct.IsCancellationRequested &&
            (
                ex is HttpRequestException ||
                ex is OperationCanceledException ||
                ex is System.Text.Json.JsonException ||
                ex is InvalidOperationException
            ))
        {
            return Erro(
                "Não foi possível validar o campeão. Tente novamente em instantes.",
                503
            );
        }

        const string salvarSql = """
            INSERT INTO public.arena_desempenhos (
                partida_id,
                usuario_id,
                equipe_id,
                campeao_id,
                lane,
                abates,
                mortes,
                assistencias,
                dano,
                farm,
                visao,
                objetivos,
                versao
            )
            SELECT $1, $2, $3, $4, $5, $6, $7, $8, $10, $11, $12, $13, 1
            WHERE $9 = 0
               OR EXISTS (
                   SELECT 1
                   FROM public.arena_desempenhos
                   WHERE partida_id = $1
                     AND usuario_id = $2
                     AND versao = $9
               )
            ON CONFLICT (partida_id, usuario_id)
            DO UPDATE SET
                campeao_id = EXCLUDED.campeao_id,
                lane = EXCLUDED.lane,
                abates = EXCLUDED.abates,
                mortes = EXCLUDED.mortes,
                assistencias = EXCLUDED.assistencias,
                dano = EXCLUDED.dano,
                farm = EXCLUDED.farm,
                visao = EXCLUDED.visao,
                objetivos = EXCLUDED.objetivos,
                versao = public.arena_desempenhos.versao + 1
            WHERE public.arena_desempenhos.versao = $9
              AND public.arena_desempenhos.equipe_id = $3
            RETURNING versao
            """;

        await using var salvar = Comando(
            conexao,
            transacao,
            salvarSql,
            partidaId,
            dados.UsuarioId,
            dados.EquipeId,
            campeaoId,
            lane,
            dados.Abates.Value,
            dados.Mortes.Value,
            dados.Assistencias.Value,
            dados.Versao,
            dados.Dano is int dano ? (object)dano : DBNull.Value,
            dados.Farm is int farm ? (object)farm : DBNull.Value,
            dados.Visao is int visao ? (object)visao : DBNull.Value,
            dados.Objetivos is int objetivos ? (object)objetivos : DBNull.Value
        );
        salvar.Parameters[9].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;
        salvar.Parameters[10].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;
        salvar.Parameters[11].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;
        salvar.Parameters[12].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;

        var resultado = await salvar.ExecuteScalarAsync(ct);

        if (resultado is not int novaVersao)
        {
            return Erro(
                "Este registro mudou. Recarregue as estatísticas antes de editar novamente.",
                409
            );
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new
        {
            mensagem = "Estatísticas salvas com sucesso.",
            versao = novaVersao
        });
    }
}