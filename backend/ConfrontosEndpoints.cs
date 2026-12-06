using System.Security.Claims;
using Npgsql;

namespace Arena.Api;

public static class ConfrontosEndpoints
{
    public sealed record CriarPartidaRequest(
        int Rodada,
        int EquipeAId,
        int EquipeBId,
        DateTimeOffset InicioEm,
        string? FormatoSerie = null
    );

    public sealed record RegistrarResultadoRequest(
        int VencedoraId
    );

    public static void MapearConfrontos(
        this WebApplication app)
    {
        app.MapGet(
            "/api/campeonatos/{id:int}/confrontos",
            ConsultarConfrontos
        );

        app.MapPost(
            "/api/campeonatos/{id:int}/confrontos",
            CriarPartida
        ).RequireAuthorization();

        app.MapPost(
            "/api/campeonatos/{id:int}/confrontos/{partidaId:int}/resultado",
            RegistrarResultado
        ).RequireAuthorization();
    }

    private static int ObterUsuarioId(HttpContext context)
    {
        return int.TryParse(
            context.User.FindFirstValue(
                ClaimTypes.NameIdentifier
            ),
            out var usuarioId
        )
            ? usuarioId
            : 0;
    }

    private static IResult? ValidarRequisicao(
        HttpContext context)
    {
        if (ObterUsuarioId(context) <= 0)
        {
            return Results.Unauthorized();
        }

        if (context.Request.Headers["X-Arena-Request"] != "1")
        {
            return Results.Json(
                new { mensagem = "Requisição inválida." },
                statusCode: StatusCodes.Status403Forbidden
            );
        }

        var origem = context.Request.Headers.Origin.ToString();

        if (
            !ArenaHttp.OrigemPermitida(origem)
        )
        {
            return Results.Json(
                new { mensagem = "Origem não permitida." },
                statusCode: StatusCodes.Status403Forbidden
            );
        }

        return null;
    }

    // null: campeonato inexistente.
    // false: existe, mas o usuário não é organizador.
    // true: usuário autorizado a gerenciar.
    private static async Task<bool?> ConsultarPermissao(
        int campeonatoId,
        int usuarioId,
        NpgsqlDataSource banco,
        CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT EXISTS (
                SELECT 1
                FROM public.campeonato_organizadores AS o
                WHERE o.campeonato_id = c.id
                  AND o.usuario_id = $2
            )
            OR EXISTS (
                SELECT 1 FROM public.usuarios AS adm
                WHERE adm.id = $2 AND adm.administrador AND NOT adm.desativado
            )
            FROM public.campeonatos AS c
            WHERE c.id = $1
            """;

        await using var comando = banco.CreateCommand(sql);

        comando.Parameters.AddWithValue(campeonatoId);
        comando.Parameters.AddWithValue(usuarioId);

        var resultado = await comando.ExecuteScalarAsync(
            cancellationToken
        );

        return resultado is bool permitido
            ? permitido
            : null;
    }

    private static IResult SemPermissao()
    {
        return Results.Json(
            new
            {
                mensagem =
                    "Somente um organizador deste campeonato pode realizar esta ação."
            },
            statusCode: StatusCodes.Status403Forbidden
        );
    }

    private static async Task<IResult> ConsultarConfrontos(
        int id,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken cancellationToken)
    {
        context.Response.Headers.CacheControl = "no-store";

        var permissao = await ConsultarPermissao(
            id,
            ObterUsuarioId(context),
            banco,
            cancellationToken
        );

        if (permissao is null)
        {
            return Results.NotFound(new
            {
                mensagem = "Campeonato não encontrado."
            });
        }

        const string sql = """
            SELECT
                p.id,
                p.rodada,
                p.status,
                p.inicio_em,
                p.equipe_a_id,
                a.nome,
                a.sigla,
                p.equipe_b_id,
                b.nome,
                b.sigla,
                p.vencedora_id,
                p.formato_serie,
                (
                    SELECT COUNT(*)::int FROM public.partida_jogos j
                    WHERE j.partida_id = p.id AND j.vencedora_id = p.equipe_a_id
                ) AS vitorias_a,
                (
                    SELECT COUNT(*)::int FROM public.partida_jogos j
                    WHERE j.partida_id = p.id AND j.vencedora_id = p.equipe_b_id
                ) AS vitorias_b
            FROM public.campeonato_partidas AS p
            INNER JOIN public.equipes AS a
                ON a.id = p.equipe_a_id
            INNER JOIN public.equipes AS b
                ON b.id = p.equipe_b_id
            WHERE p.campeonato_id = $1
            ORDER BY
                p.rodada,
                p.inicio_em NULLS LAST,
                p.id
            """;

        var partidas = new List<object>();

        await using var comando = banco.CreateCommand(sql);
        comando.Parameters.AddWithValue(id);

        await using var leitor = await comando.ExecuteReaderAsync(
            cancellationToken
        );

        while (await leitor.ReadAsync(cancellationToken))
        {
            DateTime? inicioEm = leitor.IsDBNull(3)
                ? null
                : leitor.GetDateTime(3);

            int? vencedoraId = leitor.IsDBNull(10)
                ? null
                : leitor.GetInt32(10);

            partidas.Add(new
            {
                id = leitor.GetInt32(0),
                rodada = leitor.GetInt32(1),
                status = leitor.GetString(2),
                inicioEm,
                equipeA = new
                {
                    id = leitor.GetInt32(4),
                    nome = leitor.GetString(5),
                    sigla = leitor.GetString(6)
                },
                equipeB = new
                {
                    id = leitor.GetInt32(7),
                    nome = leitor.GetString(8),
                    sigla = leitor.GetString(9)
                },
                vencedoraId,
                formatoSerie = leitor.GetString(11),
                placar = new
                {
                    equipeA = leitor.GetInt32(12),
                    equipeB = leitor.GetInt32(13)
                }
            });
        }

        return Results.Ok(new
        {
            campeonatoId = id,
            podeGerenciar = permissao.Value,
            partidas
        });
    }

    private static async Task<IResult> CriarPartida(
        int id,
        CriarPartidaRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken cancellationToken)
    {
        var requisicaoInvalida = ValidarRequisicao(context);

        if (requisicaoInvalida is not null)
        {
            return requisicaoInvalida;
        }

        var usuarioId = ObterUsuarioId(context);

        var permissao = await ConsultarPermissao(
            id,
            usuarioId,
            banco,
            cancellationToken
        );

        if (permissao is null)
        {
            return Results.NotFound(new
            {
                mensagem = "Campeonato não encontrado."
            });
        }

        if (permissao != true)
        {
            return SemPermissao();
        }

        if (dados.Rodada <= 0)
        {
            return Results.BadRequest(new
            {
                mensagem = "Informe uma rodada maior que zero."
            });
        }

        if (
            dados.EquipeAId <= 0 ||
            dados.EquipeBId <= 0 ||
            dados.EquipeAId == dados.EquipeBId
        )
        {
            return Results.BadRequest(new
            {
                mensagem = "Selecione duas equipes diferentes."
            });
        }

        var formatoSerie = dados.FormatoSerie?.Trim().ToUpperInvariant() ?? "MD1";

        if (formatoSerie is not ("MD1" or "MD3" or "MD5"))
        {
            return Results.BadRequest(new
            {
                mensagem = "Escolha o formato da série: MD1, MD3 ou MD5."
            });
        }

        if (dados.InicioEm == default)
        {
            return Results.BadRequest(new
            {
                mensagem = "Informe a data e o horário da partida."
            });
        }

        const string sql = """
            INSERT INTO public.campeonato_partidas (
                campeonato_id,
                rodada,
                equipe_a_id,
                equipe_b_id,
                inicio_em,
                status,
                formato_serie
            )
            SELECT
                $1,
                $2,
                $3,
                $4,
                $5,
                'agendada',
                $7
            WHERE EXISTS (
                SELECT 1
                FROM public.campeonato_inscricoes
                WHERE campeonato_id = $1
                  AND equipe_id = $3
            )
            AND EXISTS (
                SELECT 1
                FROM public.campeonato_inscricoes
                WHERE campeonato_id = $1
                  AND equipe_id = $4
            )
            AND (
                EXISTS (
                    SELECT 1
                    FROM public.campeonato_organizadores
                    WHERE campeonato_id = $1
                      AND usuario_id = $6
                )
                OR EXISTS (
                SELECT 1 FROM public.usuarios AS adm
                WHERE adm.id = $6 AND adm.administrador AND NOT adm.desativado
            )
            )
            RETURNING id
            """;

        await using var comando = banco.CreateCommand(sql);

        comando.Parameters.AddWithValue(id);
        comando.Parameters.AddWithValue(dados.Rodada);
        comando.Parameters.AddWithValue(dados.EquipeAId);
        comando.Parameters.AddWithValue(dados.EquipeBId);
        comando.Parameters.AddWithValue(dados.InicioEm.UtcDateTime);
        comando.Parameters.AddWithValue(usuarioId);
        comando.Parameters.AddWithValue(formatoSerie);

        try
        {
            var resultado = await comando.ExecuteScalarAsync(
                cancellationToken
            );

            if (resultado is not int partidaId)
            {
                return Results.Conflict(new
                {
                    mensagem =
                        "As duas equipes precisam estar inscritas e sua permissão de organizador deve estar ativa."
                });
            }

            return Results.Json(
                new
                {
                    id = partidaId,
                    campeonatoId = id,
                    rodada = dados.Rodada,
                    equipeAId = dados.EquipeAId,
                    equipeBId = dados.EquipeBId,
                    inicioEm = dados.InicioEm.UtcDateTime,
                    status = "agendada",
                    formatoSerie
                },
                statusCode: StatusCodes.Status201Created
            );
        }
        catch (PostgresException ex) when (
            ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Results.Conflict(new
            {
                mensagem =
                    "Este confronto já está cadastrado nesta rodada."
            });
        }
        catch (PostgresException ex) when (
            ex.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            return Results.Conflict(new
            {
                mensagem =
                    "Os dados das inscrições mudaram. Atualize a página e tente novamente."
            });
        }
    }

    private static async Task<IResult> RegistrarResultado(
        int id,
        int partidaId,
        RegistrarResultadoRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken cancellationToken)
    {
        var requisicaoInvalida = ValidarRequisicao(context);

        if (requisicaoInvalida is not null)
        {
            return requisicaoInvalida;
        }

        var usuarioId = ObterUsuarioId(context);

        var permissao = await ConsultarPermissao(
            id,
            usuarioId,
            banco,
            cancellationToken
        );

        if (permissao is null)
        {
            return Results.NotFound(new
            {
                mensagem = "Campeonato não encontrado."
            });
        }

        if (permissao != true)
        {
            return SemPermissao();
        }

        if (dados.VencedoraId <= 0)
        {
            return Results.BadRequest(new
            {
                mensagem = "Selecione a equipe vencedora."
            });
        }

        // As condições são verificadas no próprio UPDATE.
        // Dois envios simultâneos não sobrescrevem o resultado.
        // Séries MD3/MD5 registram o resultado jogo a jogo (SeriesEndpoints).
        // Na MD1, se o jogo 1 já existir (Draft aberto), ele recebe o mesmo
        // vencedor; um Draft ainda em andamento impede o registro.
        const string sql = """
            WITH finalizada AS (
            UPDATE public.campeonato_partidas AS p
            SET
                status = 'finalizada',
                vencedora_id = $3
            WHERE p.campeonato_id = $1
              AND p.id = $2
              AND p.status = 'agendada'
              AND p.formato_serie = 'MD1'
              AND $3 IN (p.equipe_a_id, p.equipe_b_id)
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.partida_jogos j
                  JOIN public.drafts d ON d.jogo_id = j.id
                  WHERE j.partida_id = p.id AND d.status <> 'concluido'
              )
              AND (
                  EXISTS (
                      SELECT 1
                      FROM public.campeonato_organizadores AS o
                      WHERE o.campeonato_id = p.campeonato_id
                        AND o.usuario_id = $4
                  )
                  OR EXISTS (
                SELECT 1 FROM public.usuarios AS adm
                WHERE adm.id = $4 AND adm.administrador AND NOT adm.desativado
            )
              )
            RETURNING p.id
            ),
            jogo AS (
                UPDATE public.partida_jogos j
                SET vencedora_id = $3, status = 'finalizado'
                FROM finalizada f
                WHERE j.partida_id = f.id AND j.numero = 1 AND j.status = 'pendente'
            )
            SELECT id FROM finalizada
            """;

        await using var comando = banco.CreateCommand(sql);

        comando.Parameters.AddWithValue(id);
        comando.Parameters.AddWithValue(partidaId);
        comando.Parameters.AddWithValue(dados.VencedoraId);
        comando.Parameters.AddWithValue(usuarioId);

        var resultado = await comando.ExecuteScalarAsync(
            cancellationToken
        );

        if (resultado is not int)
        {
            return Results.Conflict(new
            {
                mensagem =
                    "Não foi possível registrar o resultado. Atualize os confrontos: a partida pode já estar finalizada, ser uma série MD3/MD5 (registre jogo a jogo), ter um Draft em andamento, a vencedora ser inválida ou sua permissão ter mudado."
            });
        }

        return Results.Ok(new
        {
            partidaId,
            vencedoraId = dados.VencedoraId,
            status = "finalizada",
            mensagem = "Resultado registrado com sucesso."
        });
    }
}