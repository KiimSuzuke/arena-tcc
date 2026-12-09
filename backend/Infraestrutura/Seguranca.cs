using Microsoft.AspNetCore.Http.HttpResults;
using Npgsql;

namespace Arena.Api;

// Proteções extras:
//  - bloqueio por conta depois de 5 senhas erradas em 15 minutos (além do
//    limite por IP que já existe);
//  - cabeçalhos de segurança (CSP, nosniff, frame-ancestors, etc.);
//  - trilha de auditoria das ações de administradores.
public static class Seguranca
{
    public const int TentativasMaximas = 5;
    public static readonly TimeSpan JanelaBloqueio = TimeSpan.FromMinutes(15);

    public static string Ip(HttpContext context) =>
        context.Connection.RemoteIpAddress?.ToString() ?? "";

    // Conta bloqueada? Conta as falhas desde o último login certo.
    public static async Task<bool> ContaBloqueada(NpgsqlDataSource banco, string email, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT COUNT(*)
            FROM public.tentativas_login t
            WHERE lower(t.email) = $1
              AND NOT t.sucesso
              AND t.criado_em > NOW() - make_interval(mins => $2)
              AND t.criado_em > COALESCE((
                  SELECT MAX(s.criado_em) FROM public.tentativas_login s
                  WHERE lower(s.email) = $1 AND s.sucesso), '-infinity')
            """,
            email, (int)JanelaBloqueio.TotalMinutes);

        return (long)(await comando.ExecuteScalarAsync(ct))! >= TentativasMaximas;
    }

    public static async Task RegistrarTentativa(
        NpgsqlDataSource banco, string email, string ip, bool sucesso, CancellationToken ct)
    {
        await using (var comando = ArenaHttp.Comando(
            banco,
            "INSERT INTO public.tentativas_login (email, ip, sucesso) VALUES ($1, $2, $3)",
            email.Length > 254 ? email[..254] : email, ip.Length > 64 ? ip[..64] : ip, sucesso))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }

        if (Random.Shared.Next(50) == 0)
        {
            await using var limpar = banco.CreateCommand(
                "DELETE FROM public.tentativas_login WHERE criado_em < NOW() - INTERVAL '30 days'");
            await limpar.ExecuteNonQueryAsync(ct);
        }
    }

    public static IResult Bloqueio() => Results.Json(
        new
        {
            mensagem = "Muitas tentativas de login nesta conta. Aguarde 15 minutos ou use \"Esqueci minha senha\".",
            codigo = "conta_bloqueada"
        },
        statusCode: StatusCodes.Status429TooManyRequests);

    // Cabeçalhos aplicados a todas as respostas.
    public static void UsarCabecalhos(this WebApplication app, bool comPoliticaDeConteudo)
    {
        app.Use(async (context, proximo) =>
        {
            var h = context.Response.Headers;
            h["X-Content-Type-Options"] = "nosniff";
            h["Referrer-Policy"] = "strict-origin-when-cross-origin";
            h["X-Frame-Options"] = "DENY";
            // Câmera, microfone e captura de tela só para o próprio site (chamadas
            // e transmissões do ARENA Lobby); nunca para conteúdo incorporado.
            h["Permissions-Policy"] = "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()";
            h["Cross-Origin-Opener-Policy"] = "same-origin";

            if (comPoliticaDeConteudo)
            {
                h["Content-Security-Policy"] =
                    "default-src 'self'; " +
                    "script-src 'self'; " +
                    "style-src 'self' 'unsafe-inline'; " +
                    "img-src 'self' data: blob: https:; " +
                    "font-src 'self' data:; " +
                    // Data Dragon da Riot: detalhes e habilidades dos campeões (dados públicos).
                    "connect-src 'self' https://ddragon.leagueoflegends.com; " +
                    "frame-src https://player.twitch.tv https://www.youtube-nocookie.com https://www.youtube.com; " +
                    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'";
            }

            await proximo(context);
        });
    }

    // Registra as ações (POST) feitas em rotas de administrador.
    public static async Task Auditar(HttpContext context, object? resultado)
    {
        if (HttpMethods.IsGet(context.Request.Method)) return;
        // "Digitando…" do chat de suporte não é uma ação administrativa.
        if (context.Request.Path.Value?.EndsWith("/digitando", StringComparison.Ordinal) == true) return;

        var status = resultado switch
        {
            IStatusCodeHttpResult s => s.StatusCode ?? 200,
            _ => 200
        };

        try
        {
            var banco = context.RequestServices.GetRequiredService<NpgsqlDataSource>();
            var rota = context.Request.Path.ToString();

            await using var comando = ArenaHttp.Comando(
                banco,
                "INSERT INTO public.auditoria (usuario_id, metodo, rota, status, ip) VALUES ($1, $2, $3, $4, $5)",
                ArenaHttp.UsuarioId(context),
                context.Request.Method,
                rota.Length > 300 ? rota[..300] : rota,
                (short)status,
                Ip(context));

            await comando.ExecuteNonQueryAsync(context.RequestAborted);
        }
        catch (Exception ex) when (ex is NpgsqlException or InvalidOperationException)
        {
            // Auditoria nunca derruba a ação; o erro fica no log.
            context.RequestServices.GetRequiredService<ILoggerFactory>()
                .CreateLogger("Arena.Auditoria").LogWarning("Falha ao auditar: {Erro}", ex.Message);
        }
    }

    public static void MapearSeguranca(this WebApplication app)
    {
        app.MapGet("/api/admin/seguranca", async (NpgsqlDataSource banco, CancellationToken ct) =>
        {
            await using var comando = banco.CreateCommand(
                """
                SELECT jsonb_build_object(
                    'auditoria', COALESCE((
                        SELECT jsonb_agg(jsonb_build_object(
                            'id', a.id, 'usuario', u.nome, 'metodo', a.metodo, 'rota', a.rota,
                            'status', a.status, 'ip', a.ip, 'criadoEm', a.criado_em
                        ) ORDER BY a.criado_em DESC)
                        FROM (SELECT * FROM public.auditoria ORDER BY criado_em DESC LIMIT 150) a
                        LEFT JOIN public.usuarios u ON u.id = a.usuario_id
                    ), '[]'::jsonb),
                    'falhasLogin24h', (
                        SELECT COUNT(*) FROM public.tentativas_login
                        WHERE NOT sucesso AND criado_em > NOW() - INTERVAL '24 hours'),
                    'contasBloqueadas', COALESCE((
                        SELECT jsonb_agg(jsonb_build_object('email', email, 'falhas', falhas, 'ultima', ultima))
                        FROM (
                            SELECT lower(t.email) AS email, COUNT(*) AS falhas, MAX(t.criado_em) AS ultima
                            FROM public.tentativas_login t
                            WHERE NOT t.sucesso AND t.criado_em > NOW() - INTERVAL '15 minutes'
                              AND t.criado_em > COALESCE((
                                  SELECT MAX(s.criado_em) FROM public.tentativas_login s
                                  WHERE lower(s.email) = lower(t.email) AND s.sucesso), '-infinity')
                            GROUP BY lower(t.email)
                            HAVING COUNT(*) >= 5
                        ) b
                    ), '[]'::jsonb)
                )::text
                """);

            return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
        })
        .RequireAuthorization()
        .ApenasAdministradores();
    }
}
