using System.Security.Cryptography;
using System.Text;
using Npgsql;

namespace Arena.Api;

// Saúde do serviço (usada pelo Render e pelo "despertador" do GitHub) e
// registro de erros que acontecem no navegador das pessoas.
public static class DiagnosticoEndpoints
{
    public sealed record ErroRequest(string? Mensagem, string? Pilha, string? Pagina);

    public static void MapearDiagnostico(this WebApplication app)
    {
        app.MapGet("/api/saude", async (NpgsqlDataSource banco, HttpContext http) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var versao = Environment.GetEnvironmentVariable("RENDER_GIT_COMMIT");
            versao = string.IsNullOrEmpty(versao) ? "local" : versao[..Math.Min(7, versao.Length)];

            try
            {
                using var limite = CancellationTokenSource.CreateLinkedTokenSource(http.RequestAborted);
                limite.CancelAfter(TimeSpan.FromSeconds(5));
                await using var comando = banco.CreateCommand("SELECT 1");
                await comando.ExecuteScalarAsync(limite.Token);
                return Results.Ok(new { status = "ok", banco = "ok", versao });
            }
            catch (Exception)
            {
                return Results.Json(new { status = "degradado", banco = "indisponivel", versao }, statusCode: 503);
            }
        });

        app.MapPost("/api/erros", Registrar)
            .ComProtecaoAnonima()
            .RequireRateLimiting("erros");

        app.MapGet("/api/admin/erros", async (NpgsqlDataSource banco, CancellationToken ct) =>
            {
                await using var comando = banco.CreateCommand(
                    """
                    SELECT COALESCE(jsonb_agg(jsonb_build_object(
                        'id', id, 'mensagem', mensagem, 'pilha', pilha, 'pagina', pagina,
                        'navegador', navegador, 'ocorrencias', ocorrencias,
                        'primeiroEm', primeiro_em, 'ultimoEm', ultimo_em) ORDER BY ultimo_em DESC), '[]'::jsonb)::text
                    FROM (SELECT * FROM public.erros_frontend ORDER BY ultimo_em DESC LIMIT 50) e
                    """);
                return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
            })
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();

        app.MapPost("/api/admin/erros/limpar", async (NpgsqlDataSource banco, CancellationToken ct) =>
            {
                await using var comando = banco.CreateCommand("DELETE FROM public.erros_frontend");
                return Results.Ok(new { removidos = await comando.ExecuteNonQueryAsync(ct) });
            })
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();
    }

    private static string Cortar(string? texto, int max) =>
        string.IsNullOrWhiteSpace(texto) ? "" : texto.Length <= max ? texto.Trim() : texto[..max];

    // Erros iguais (mesma mensagem e página) viram um só, com contador.
    private static async Task<IResult> Registrar(
        ErroRequest dados, HttpContext http, NpgsqlDataSource banco, CancellationToken ct)
    {
        var mensagem = Cortar(dados.Mensagem, 500);
        if (mensagem.Length == 0) return Results.NoContent();

        var pagina = Cortar(dados.Pagina, 300);
        if (!pagina.StartsWith('/')) pagina = "";
        var navegador = Cortar(http.Request.Headers.UserAgent.ToString(), 300);
        var assinatura = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(mensagem + "|" + pagina))).ToLowerInvariant();

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.erros_frontend (assinatura, mensagem, pilha, pagina, navegador)
            VALUES ($1, $2, NULLIF($3, ''), NULLIF($4, ''), NULLIF($5, ''))
            ON CONFLICT (assinatura) DO UPDATE
            SET ocorrencias = public.erros_frontend.ocorrencias + 1,
                ultimo_em = now(),
                navegador = EXCLUDED.navegador,
                pilha = COALESCE(EXCLUDED.pilha, public.erros_frontend.pilha)
            """,
            assinatura, mensagem, Cortar(dados.Pilha, 4000), pagina, navegador);
        await comando.ExecuteNonQueryAsync(ct);

        return Results.NoContent();
    }
}
