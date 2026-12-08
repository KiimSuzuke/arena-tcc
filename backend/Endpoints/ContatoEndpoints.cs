using Microsoft.AspNetCore.Mvc;
using System.Net.Mail;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Npgsql;

namespace Arena.Api;

public sealed class ContatoRequest
{
    public string? Nome { get; set; }
    public string? Email { get; set; }
    public string? Assunto { get; set; }
    public string? Mensagem { get; set; }
}

public static class ContatoEndpoints
{
    public static void AdicionarLimiteContato(
        this IServiceCollection services)
    {
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode =
                StatusCodes.Status429TooManyRequests;

            options.AddPolicy("contato", context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    partitionKey:
                        context.Connection.RemoteIpAddress?.ToString()
                        ?? "local",
                    factory: _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = 5,
                        Window = TimeSpan.FromMinutes(10),
                        QueueLimit = 0,
                        AutoReplenishment = true
                    }
                )
            );
        });
    }

    public static void MapearContato(this WebApplication app)
    {
        app.MapPost(
            "/api/contato",
            async Task<IResult> (
                ContatoRequest dados,
                HttpContext context,
                NpgsqlDataSource banco,
                EnviadorEmail enviador,
                ILogger<ContatoRequest> logger,
                CancellationToken cancellationToken) =>
            {
                context.Response.Headers.CacheControl = "no-store";

                if (
                    context.Request.Headers["X-Arena-Request"] != "1" ||
                    !ArenaHttp.OrigemPermitida(context.Request.Headers.Origin.ToString()))
                {
                    return Results.StatusCode(
                        StatusCodes.Status403Forbidden);
                }

                var nome = dados.Nome?.Trim() ?? "";
                var email = dados.Email?.Trim() ?? "";
                var assunto = dados.Assunto?.Trim() ?? "";
                var mensagem = dados.Mensagem?.Trim() ?? "";

                var erros = new Dictionary<string, string[]>();

                if (nome.Length is < 3 or > 80)
                {
                    erros["nome"] = new[]
                    {
                        "O nome deve ter entre 3 e 80 caracteres."
                    };
                }

                if (
                    email.Length > 254 ||
                    !MailAddress.TryCreate(email, out var endereco) ||
                    endereco.Address != email)
                {
                    erros["email"] = new[]
                    {
                        "Informe um e-mail válido."
                    };
                }

                if (assunto.Length is < 3 or > 120)
                {
                    erros["assunto"] = new[]
                    {
                        "O assunto deve ter entre 3 e 120 caracteres."
                    };
                }

                if (mensagem.Length is < 10 or > 3000)
                {
                    erros["mensagem"] = new[]
                    {
                        "A mensagem deve ter entre 10 e 3000 caracteres."
                    };
                }

                if (erros.Count > 0)
                {
                    return Results.ValidationProblem(erros);
                }

                var protocolo = Guid.NewGuid();

                try
                {
                    await using var comando = banco.CreateCommand(
                        """
                        INSERT INTO mensagens_contato
                            (protocolo, nome, email, assunto, mensagem, usuario_id)
                        VALUES
                            (@protocolo, @nome, @email, @assunto, @mensagem, @usuario);
                        """
                    );

                    var usuarioId = ArenaHttp.UsuarioId(context);
                    comando.Parameters.AddWithValue(
                        "usuario", usuarioId > 0 ? (object)usuarioId : DBNull.Value);

                    comando.Parameters.AddWithValue(
                        "protocolo", protocolo);
                    comando.Parameters.AddWithValue("nome", nome);
                    comando.Parameters.AddWithValue("email", email);
                    comando.Parameters.AddWithValue("assunto", assunto);
                    comando.Parameters.AddWithValue("mensagem", mensagem);

                    await comando.ExecuteNonQueryAsync(cancellationToken);
                }
                catch (NpgsqlException)
                {
                    logger.LogError(
                        "Falha ao gravar uma mensagem de contato.");

                    return Results.Json(
                        new
                        {
                            mensagem =
                                "Não foi possível registrar sua mensagem. " +
                                "Tente novamente mais tarde."
                        },
                        statusCode:
                            StatusCodes.Status503ServiceUnavailable
                    );
                }

                // Encaminha para a caixa do atendimento (responder = remetente)
                // e confirma o recebimento para quem escreveu.
                var curto = protocolo.ToString()[..8].ToUpperInvariant();
                var encaminhada = false;

                var agora = DateTime.UtcNow;
                var conversa = new[]
                {
                    new MensagemChamado(nome, null, agora, $"{assunto}\n\n{mensagem}", false)
                };

                if (enviador.Atendimento is string caixa)
                {
                    encaminhada = await enviador.TentarEnviarChamado(
                        caixa,
                        $"[ARENA Contato] #{curto} — {assunto}",
                        new Chamado(curto, null,
                            $"Nova mensagem pelo formulário de Contato, de {nome} ({email}). " +
                            "Responda a este e-mail ou pelo painel de Administração (aba Atendimento).",
                            ArenaHttp.SitePrincipal + "/admin?aba=atendimento",
                            conversa, ResponderPorEmail: false),
                        cancellationToken,
                        responderPara: email);
                }

                if (encaminhada)
                {
                    await using var marcar = banco.CreateCommand(
                        "UPDATE mensagens_contato SET email_encaminhado = TRUE WHERE protocolo = $1");
                    marcar.Parameters.AddWithValue(protocolo);
                    await marcar.ExecuteNonQueryAsync(cancellationToken);
                }

                await enviador.TentarEnviarChamado(
                    email,
                    $"[ARENA Player Support] #{curto}",
                    new Chamado(curto, nome,
                        $"Recebemos a sua solicitação (#{curto}) \"{assunto}\" e vamos responder neste e-mail. " +
                        "Atendimento: segunda a sexta, das 10h às 22h (horário de Brasília). " +
                        "Se quiser acrescentar algo, é só responder a este e-mail.",
                        null, conversa, ResponderPorEmail: enviador.Atendimento is not null),
                    cancellationToken,
                    responderPara: enviador.Atendimento);

                await PlataformaEndpoints.NotificarAdministradores(
                    banco, "atendimento",
                    "Nova mensagem de contato",
                    $"{nome}: {assunto}",
                    "/admin?aba=atendimento",
                    cancellationToken);

                return Results.Json(
                    new
                    {
                        protocolo,
                        mensagem = "Mensagem registrada com sucesso."
                    },
                    statusCode: StatusCodes.Status201Created
                );
            }
        )
        .RequireRateLimiting("contato")
        .WithMetadata(new RequestSizeLimitAttribute(32_768));
    }
}