using Npgsql;

namespace Arena.Api;

public static class InformacoesTorneioEndpoints
{
    public static void MapearInformacoesTorneio(
        this WebApplication app)
    {
        app.MapGet(
            "/api/campeonatos/{id:int}/informacoes",
            async Task<IResult> (
                int id,
                NpgsqlDataSource banco,
                CancellationToken cancellationToken) =>
            {
                const string sql = """
                    SELECT
                        id,
                        nome,
                        jogo,
                        status,
                        equipes_inscritas,
                        limite_equipes,
                        descricao,
                        formato,
                        inicio_em,
                        premiacao,
                        regulamento
                    FROM public.campeonatos
                    WHERE id = $1;
                    """;

                await using var comando = banco.CreateCommand(sql);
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

                return Results.Ok(new
                {
                    id = leitor.GetInt32(0),
                    nome = leitor.GetString(1),
                    jogo = leitor.GetString(2),
                    status = leitor.GetString(3),
                    equipesInscritas = leitor.GetInt32(4),
                    limiteEquipes = leitor.GetInt32(5),

                    descricao = leitor.IsDBNull(6)
                        ? null
                        : leitor.GetString(6),

                    formato = leitor.IsDBNull(7)
                        ? null
                        : leitor.GetString(7),

                    inicioEm = leitor.IsDBNull(8)
                        ? (DateTime?)null
                        : leitor.GetDateTime(8),

                    premiacao = leitor.IsDBNull(9)
                        ? null
                        : leitor.GetString(9),

                    regulamento = leitor.IsDBNull(10)
                        ? null
                        : leitor.GetString(10)
                });
            }
        );
    }
}