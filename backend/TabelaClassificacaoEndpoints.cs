using Npgsql;

namespace Arena.Api;

public static class TabelaClassificacaoEndpoints
{
    public static void MapearTabelaClassificacao(
        this WebApplication app)
    {
        app.MapGet(
            "/api/campeonatos/{id:int}/classificacao",
            ConsultarClassificacao
        );
    }

    private static async Task<IResult> ConsultarClassificacao(
        int id,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken cancellationToken)
    {
        context.Response.Headers.CacheControl = "no-store";

        const string verificarSql = """
            SELECT EXISTS (
                SELECT 1
                FROM public.campeonatos
                WHERE id = $1
            )
            """;

        await using (var verificar = banco.CreateCommand(verificarSql))
        {
            verificar.Parameters.AddWithValue(id);

            var existe = await verificar.ExecuteScalarAsync(
                cancellationToken
            );

            if (existe is not true)
            {
                return Results.NotFound(new
                {
                    mensagem = "Campeonato não encontrado."
                });
            }
        }

        const string sql = """
            WITH resultados AS (
                SELECT
                    p.equipe_a_id AS equipe_id,
                    CASE
                        WHEN p.vencedora_id = p.equipe_a_id THEN 1
                        ELSE 0
                    END AS vitoria
                FROM public.campeonato_partidas AS p
                WHERE p.campeonato_id = $1
                  AND p.status = 'finalizada'

                UNION ALL

                SELECT
                    p.equipe_b_id AS equipe_id,
                    CASE
                        WHEN p.vencedora_id = p.equipe_b_id THEN 1
                        ELSE 0
                    END AS vitoria
                FROM public.campeonato_partidas AS p
                WHERE p.campeonato_id = $1
                  AND p.status = 'finalizada'
            ),
            totais AS (
                SELECT
                    e.id AS equipe_id,
                    e.nome,
                    e.sigla,
                    CAST(COUNT(r.equipe_id) AS INTEGER) AS jogos,
                    CAST(
                        COALESCE(SUM(r.vitoria), 0)
                        AS INTEGER
                    ) AS vitorias,
                    CAST(
                        COUNT(r.equipe_id)
                        - COALESCE(SUM(r.vitoria), 0)
                        AS INTEGER
                    ) AS derrotas,
                    CAST(
                        COALESCE(SUM(r.vitoria), 0) * 3
                        AS INTEGER
                    ) AS pontos
                FROM public.campeonato_inscricoes AS i
                INNER JOIN public.equipes AS e
                    ON e.id = i.equipe_id
                LEFT JOIN resultados AS r
                    ON r.equipe_id = e.id
                WHERE i.campeonato_id = $1
                GROUP BY
                    e.id,
                    e.nome,
                    e.sigla
            )
            SELECT
                t.equipe_id,
                t.nome,
                t.sigla,
                t.jogos,
                t.vitorias,
                t.derrotas,
                t.pontos,
                CASE
                    WHEN SUM(t.jogos) OVER () = 0
                        THEN CAST(NULL AS BIGINT)
                    ELSE DENSE_RANK() OVER (
                        ORDER BY t.pontos DESC
                    )
                END AS posicao
            FROM totais AS t
            ORDER BY
                t.pontos DESC,
                t.nome,
                t.equipe_id
            """;

        var classificacao = new List<object>();

        await using var comando = banco.CreateCommand(sql);

        comando.Parameters.AddWithValue(id);

        await using var leitor = await comando.ExecuteReaderAsync(
            cancellationToken
        );

        while (await leitor.ReadAsync(cancellationToken))
        {
            long? posicao = leitor.IsDBNull(7)
                ? null
                : leitor.GetInt64(7);

            classificacao.Add(new
            {
                equipeId = leitor.GetInt32(0),
                nome = leitor.GetString(1),
                sigla = leitor.GetString(2),
                jogos = leitor.GetInt32(3),
                vitorias = leitor.GetInt32(4),
                derrotas = leitor.GetInt32(5),
                pontos = leitor.GetInt32(6),
                posicao
            });
        }

        return Results.Ok(classificacao);
    }
}