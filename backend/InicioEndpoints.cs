using Npgsql;

namespace Arena.Api;

public static class InicioEndpoints
{
    public static void MapearInicio(this WebApplication app)
    {
        app.MapGet("/api/inicio", ConsultarInicio);
    }

    private static async Task<IResult> ConsultarInicio(
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken cancellationToken)
    {
        context.Response.Headers.CacheControl = "no-store";

        await using var comando = banco.CreateCommand(
            "SELECT public.arena_inicio_resumo()::text;"
        );

        var resultado = await comando.ExecuteScalarAsync(
            cancellationToken
        );

        if (resultado is not string json)
        {
            return Results.Problem(
                "Não foi possível consultar os dados da página inicial."
            );
        }

        return Results.Content(
            json,
            contentType: "application/json"
        );
    }
}