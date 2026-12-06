using Npgsql;

namespace Arena.Api;

public static class ClassificacaoEndpoints
{
    public static void MapearClassificacao(this WebApplication app)
    {
        app.MapGet(
            "/api/campeonatos/{id:int}/participantes",
            async Task<IResult> (
                int id,
                HttpContext context,
                NpgsqlDataSource banco,
                CancellationToken cancellationToken) =>
            {
                context.Response.Headers.CacheControl = "no-store";

                await using (var verificar = banco.CreateCommand(
                    """
                    SELECT EXISTS(
                        SELECT 1
                        FROM public.campeonatos
                        WHERE id = $1
                    );
                    """))
                {
                    verificar.Parameters.AddWithValue(id);

                    var existe = (bool)(await verificar.ExecuteScalarAsync(
                        cancellationToken
                    ))!;

                    if (!existe)
                    {
                        return Results.NotFound(new
                        {
                            mensagem = "Campeonato não encontrado."
                        });
                    }
                }

                const string sql = """
                    SELECT
                        e.id,
                        e.nome,
                        e.sigla,
                        u.nome AS capitao_nome
                    FROM public.campeonato_inscricoes AS i
                    JOIN public.equipes AS e
                        ON e.id = i.equipe_id
                    JOIN public.usuarios AS u
                        ON u.id = e.capitao_id
                    WHERE i.campeonato_id = $1
                    ORDER BY e.nome, e.id;
                    """;

                var equipes = new List<object>();

                await using var comando = banco.CreateCommand(sql);
                comando.Parameters.AddWithValue(id);

                await using var leitor =
                    await comando.ExecuteReaderAsync(cancellationToken);

                while (await leitor.ReadAsync(cancellationToken))
                {
                    equipes.Add(new
                    {
                        id = leitor.GetInt32(0),
                        nome = leitor.GetString(1),
                        sigla = leitor.GetString(2),
                        capitaoNome = leitor.GetString(3)
                    });
                }

                return Results.Ok(equipes);
            }
        );
    }
}