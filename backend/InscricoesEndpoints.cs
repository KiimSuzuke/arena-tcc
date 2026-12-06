using System.Security.Claims;
using Npgsql;

namespace Arena.Api;

public sealed class InscreverEquipeRequest
{
    public int EquipeId { get; set; }
}

public static class InscricoesEndpoints
{
    public static void MapearInscricoes(this WebApplication app)
    {
        app.MapPost(
            "/api/campeonatos/{id:int}/inscricoes",
            Inscrever
        ).RequireAuthorization();
    }

    private static async Task<IResult> Inscrever(
        int id,
        InscreverEquipeRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken cancellationToken)
    {
        context.Response.Headers.CacheControl = "no-store";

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

        if (!int.TryParse(
            context.User.FindFirstValue(ClaimTypes.NameIdentifier),
            out var usuarioId))
        {
            return Results.Unauthorized();
        }

        if (id <= 0 || dados.EquipeId <= 0)
        {
            return Results.BadRequest(new
            {
                mensagem = "Selecione um campeonato e uma equipe."
            });
        }

        await using var conexao =
            await banco.OpenConnectionAsync(cancellationToken);

        await using var transacao =
            await conexao.BeginTransactionAsync(cancellationToken);

        string nomeCampeonato;
        string jogo;
        string status;
        int inscritas;
        int limite;

        // Serializa inscrições no mesmo campeonato para evitar
        // que duas equipes ocupem a última vaga simultaneamente.
        await using (var comando = new NpgsqlCommand(
            """
            SELECT nome, jogo, status, equipes_inscritas, limite_equipes
            FROM public.campeonatos
            WHERE id = $1
            FOR UPDATE;
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(id);

            await using var leitor =
                await comando.ExecuteReaderAsync(cancellationToken);

            if (!await leitor.ReadAsync(cancellationToken))
            {
                return Results.NotFound(new
                {
                    mensagem = "Campeonato não encontrado."
                });
            }

            nomeCampeonato = leitor.GetString(0);
            jogo = leitor.GetString(1);
            status = leitor.GetString(2);
            inscritas = leitor.GetInt32(3);
            limite = leitor.GetInt32(4);
        }

        string nomeEquipe;
        int capitaoId;

        // Mantém o capitão estável durante a inscrição.
        await using (var comando = new NpgsqlCommand(
            """
            SELECT nome, capitao_id
            FROM public.equipes
            WHERE id = $1
            FOR UPDATE;
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(dados.EquipeId);

            await using var leitor =
                await comando.ExecuteReaderAsync(cancellationToken);

            if (!await leitor.ReadAsync(cancellationToken))
            {
                return Results.NotFound(new
                {
                    mensagem = "Equipe não encontrada."
                });
            }

            nomeEquipe = leitor.GetString(0);
            capitaoId = leitor.GetInt32(1);
        }

        if (capitaoId != usuarioId)
        {
            return Results.Json(
                new
                {
                    mensagem =
                        "Somente o capitão pode inscrever esta equipe."
                },
                statusCode: StatusCodes.Status403Forbidden
            );
        }

        // Uma repetição do envio retorna o protocolo existente,
        // sem consumir outra vaga.
        await using (var comando = new NpgsqlCommand(
            """
            SELECT protocolo
            FROM public.campeonato_inscricoes
            WHERE campeonato_id = $1 AND equipe_id = $2;
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(id);
            comando.Parameters.AddWithValue(dados.EquipeId);

            var existente =
                await comando.ExecuteScalarAsync(cancellationToken);

            if (existente is Guid protocoloExistente)
            {
                return Results.Ok(new
                {
                    protocolo = protocoloExistente,
                    jaInscrita = true,
                    campeonato = nomeCampeonato,
                    equipe = nomeEquipe
                });
            }
        }

        if (!string.Equals(
            jogo.Trim(),
            "League of Legends",
            StringComparison.OrdinalIgnoreCase))
        {
            return Results.BadRequest(new
            {
                mensagem =
                    "Este formulário é exclusivo para League of Legends."
            });
        }

        if (!string.Equals(
            status.Trim(),
            "Inscrições abertas",
            StringComparison.OrdinalIgnoreCase))
        {
            return Results.Conflict(new
            {
                mensagem = "As inscrições deste campeonato estão fechadas."
            });
        }

        if (inscritas >= limite)
        {
            return Results.Conflict(new
            {
                mensagem = "Este campeonato não possui vagas disponíveis."
            });
        }

        var protocolo = Guid.NewGuid();

        await using (var comando = new NpgsqlCommand(
            """
            INSERT INTO public.campeonato_inscricoes
                (protocolo, campeonato_id, equipe_id, inscrito_por)
            VALUES ($1, $2, $3, $4);
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(protocolo);
            comando.Parameters.AddWithValue(id);
            comando.Parameters.AddWithValue(dados.EquipeId);
            comando.Parameters.AddWithValue(usuarioId);

            await comando.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var comando = new NpgsqlCommand(
            """
            UPDATE public.campeonatos
            SET equipes_inscritas = equipes_inscritas + 1
            WHERE id = $1;
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(id);

            await comando.ExecuteNonQueryAsync(cancellationToken);
        }

        await transacao.CommitAsync(cancellationToken);

        return Results.Json(
            new
            {
                protocolo,
                jaInscrita = false,
                campeonato = nomeCampeonato,
                equipe = nomeEquipe
            },
            statusCode: StatusCodes.Status201Created
        );
    }
}