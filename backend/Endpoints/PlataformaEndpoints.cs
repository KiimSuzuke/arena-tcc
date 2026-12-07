using System.Security.Cryptography;
using System.Text;
using Npgsql;

namespace Arena.Api;

// Configuração pública, notificações e verificação de e-mail.
public static class PlataformaEndpoints
{
    public sealed record CodigoRequest(string? Codigo);

    public static void MapearPlataforma(this WebApplication app)
    {
        app.MapGet("/api/plataforma", Configuracao);

        var notificacoes = app.MapGroup("/api/notificacoes")
            .ComProtecaoDeEscrita()
            .RequireAuthorization();

        notificacoes.MapGet("", ListarNotificacoes);
        notificacoes.MapPost("/{id:long}/lida", MarcarLida);
        notificacoes.MapPost("/lidas", MarcarTodas);

        var verificacao = app.MapGroup("/api/conta/verificacao")
            .ComProtecaoDeEscrita()
            .RequireAuthorization();

        verificacao.MapPost("/enviar", EnviarVerificacao).RequireRateLimiting("login");
        verificacao.MapPost("/confirmar", ConfirmarVerificacao).RequireRateLimiting("login");
    }

    // ---------------------------------------------------------------------
    // Configuração pública
    // ---------------------------------------------------------------------
    private static IResult Configuracao(
        IConfiguration configuracao,
        EnviadorEmail email,
        HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";

        string? Valor(string chave) =>
            string.IsNullOrWhiteSpace(configuracao[chave]) ? null : configuracao[chave]!.Trim();

        return Results.Ok(new
        {
            emailAtivo = email.Configurado,
            exigeEmailVerificado = ExigeVerificacao(configuracao, email),
            googleAtivo = LoginExternoEndpoints.GoogleConfigurado(configuracao),
            riotAtivo = LoginExternoEndpoints.RiotConfigurado(configuracao),
            contato = new
            {
                email = email.Atendimento,
                discord = Valor("Arena:Discord"),
                horario = Valor("Arena:HorarioAtendimento")
            },
            empresa = new
            {
                nome = Valor("Arena:Empresa:NomeFantasia") ?? "ARENA",
                razaoSocial = Valor("Arena:Empresa:RazaoSocial"),
                cnpj = Valor("Arena:Empresa:Cnpj"),
                endereco = Valor("Arena:Empresa:Endereco")
            }
        });
    }

    public static bool ExigeVerificacao(IConfiguration configuracao, EnviadorEmail email) =>
        email.Configurado && configuracao.GetValue("Arena:ExigirEmailVerificado", true);

    // null = pode continuar. Só bloqueia quando o envio de e-mails funciona;
    // sem ele ninguém conseguiria verificar.
    public static async Task<IResult?> ExigirEmailVerificado(
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var servicos = context.RequestServices;

        if (!ExigeVerificacao(
                servicos.GetRequiredService<IConfiguration>(),
                servicos.GetRequiredService<EnviadorEmail>()))
        {
            return null;
        }

        await using var comando = ArenaHttp.Comando(
            banco,
            "SELECT email_verificado FROM public.usuarios WHERE id = $1",
            ArenaHttp.UsuarioId(context));

        return await comando.ExecuteScalarAsync(ct) is true
            ? null
            : Results.Json(new
            {
                mensagem = "Confirme o seu e-mail antes de continuar. Enviamos um código para o endereço cadastrado.",
                codigo = "email_nao_verificado"
            }, statusCode: StatusCodes.Status403Forbidden);
    }

    // ---------------------------------------------------------------------
    // Notificações
    // ---------------------------------------------------------------------
    public static async Task Notificar(
        NpgsqlDataSource banco,
        int usuarioId,
        string tipo,
        string titulo,
        string texto,
        string? link,
        CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            "SELECT public.arena_notificar($1, $2::text, $3::text, $4::text, $5::text)",
            usuarioId, tipo, titulo, texto, (object?)link ?? DBNull.Value);

        await comando.ExecuteNonQueryAsync(ct);
    }

    public static async Task NotificarAdministradores(
        NpgsqlDataSource banco,
        string tipo,
        string titulo,
        string texto,
        string? link,
        CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT public.arena_notificar(id, $1::text, $2::text, $3::text, $4::text)
            FROM public.usuarios
            WHERE administrador = TRUE AND desativado = FALSE
            """,
            tipo, titulo, texto, (object?)link ?? DBNull.Value);

        await comando.ExecuteNonQueryAsync(ct);
    }

    private static async Task<IResult> ListarNotificacoes(
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT jsonb_build_object(
                'naoLidas', (
                    SELECT COUNT(*) FROM public.notificacoes
                    WHERE usuario_id = $1 AND lida_em IS NULL
                ),
                'itens', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', n.id,
                        'tipo', n.tipo,
                        'titulo', n.titulo,
                        'texto', n.texto,
                        'link', n.link,
                        'lida', n.lida_em IS NOT NULL,
                        'criadoEm', n.criado_em
                    ) ORDER BY n.criado_em DESC, n.id DESC)
                    FROM (
                        SELECT * FROM public.notificacoes
                        WHERE usuario_id = $1
                        ORDER BY criado_em DESC, id DESC
                        LIMIT 50
                    ) n
                ), '[]'::jsonb)
            )::text
            """,
            ArenaHttp.UsuarioId(context));

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> MarcarLida(
        long id,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.notificacoes
            SET lida_em = COALESCE(lida_em, NOW())
            WHERE id = $1 AND usuario_id = $2
            """,
            id, ArenaHttp.UsuarioId(context));

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Notificação lida." })
            : ArenaHttp.Erro("Notificação não encontrada.", 404);
    }

    private static async Task<IResult> MarcarTodas(
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            "UPDATE public.notificacoes SET lida_em = NOW() WHERE usuario_id = $1 AND lida_em IS NULL",
            ArenaHttp.UsuarioId(context));

        var total = await comando.ExecuteNonQueryAsync(ct);
        return Results.Ok(new { mensagem = total == 1 ? "1 notificação lida." : $"{total} notificações lidas." });
    }

    // ---------------------------------------------------------------------
    // Verificação de e-mail (código de 6 dígitos, 15 minutos, 5 tentativas)
    // ---------------------------------------------------------------------
    private static string Hash(int usuarioId, string codigo) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"arena:{usuarioId}:{codigo}")))
            .ToLowerInvariant();

    public static async Task<bool> EnviarCodigo(
        NpgsqlDataSource banco,
        EnviadorEmail email,
        int usuarioId,
        string endereco,
        string nome,
        CancellationToken ct)
    {
        if (!email.Configurado) return false;

        var codigo = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");

        await using (var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.verificacoes_email (usuario_id, codigo_hash, expira_em)
            VALUES ($1, $2, NOW() + INTERVAL '15 minutes')
            """,
            usuarioId, Hash(usuarioId, codigo)))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }

        return await email.TentarEnviar(
            endereco,
            $"Seu código ARENA: {codigo}",
            $"Olá, {nome}!\n\n" +
            $"O seu código de verificação do ARENA é:\n\n{codigo}\n\n" +
            "Ele vale por 15 minutos. Digite o código na página Confirmar e-mail.\n\n" +
            "Se você não criou uma conta no ARENA, ignore esta mensagem.",
            ct,
            botao: ("Confirmar e-mail", ArenaHttp.SitePrincipal + "/verificar-email"));
    }

    private static async Task<IResult> EnviarVerificacao(
        HttpContext context,
        NpgsqlDataSource banco,
        EnviadorEmail email,
        CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);

        if (!email.Configurado)
            return ArenaHttp.Erro("O envio de e-mails ainda não foi configurado na plataforma.", 503);

        string endereco, nome;

        await using (var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT u.email, u.nome, u.email_verificado,
                   (SELECT MAX(criado_em) > NOW() - INTERVAL '60 seconds'
                    FROM public.verificacoes_email WHERE usuario_id = u.id),
                   (SELECT COUNT(*) FROM public.verificacoes_email
                    WHERE usuario_id = u.id AND criado_em > NOW() - INTERVAL '1 hour')
            FROM public.usuarios u
            WHERE u.id = $1 AND u.desativado = FALSE
            """,
            usuarioId))
        {
            await using var leitor = await comando.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct)) return Results.Unauthorized();

            if (leitor.GetBoolean(2))
                return Results.Ok(new { mensagem = "O seu e-mail já está confirmado.", verificado = true });

            if (!leitor.IsDBNull(3) && leitor.GetBoolean(3))
                return ArenaHttp.Erro("Aguarde um minuto para pedir outro código.", 429);

            if (leitor.GetInt64(4) >= 6)
                return ArenaHttp.Erro("Limite de códigos por hora atingido. Tente mais tarde.", 429);

            endereco = leitor.GetString(0);
            nome = leitor.GetString(1);
        }

        return await EnviarCodigo(banco, email, usuarioId, endereco, nome, ct)
            ? Results.Ok(new { mensagem = $"Enviamos um código para {MascararEmail(endereco)}." })
            : ArenaHttp.Erro("Não foi possível enviar o e-mail agora. Tente novamente em alguns minutos.", 503);
    }

    private static async Task<IResult> ConfirmarVerificacao(
        CodigoRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);
        var codigo = new string((dados.Codigo ?? "").Where(char.IsDigit).ToArray());

        if (codigo.Length != 6) return ArenaHttp.Erro("Digite os 6 números do código.");

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        int id;
        string hashSalvo;
        int tentativas;

        await using (var ler = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT id, codigo_hash, tentativas
            FROM public.verificacoes_email
            WHERE usuario_id = $1 AND utilizado_em IS NULL AND expira_em > NOW()
            ORDER BY criado_em DESC
            LIMIT 1
            FOR UPDATE
            """,
            usuarioId))
        {
            await using var leitor = await ler.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
                return ArenaHttp.Erro("Código expirado. Peça um novo código.");

            id = leitor.GetInt32(0);
            hashSalvo = leitor.GetString(1);
            tentativas = leitor.GetInt16(2);
        }

        if (tentativas >= 5)
            return ArenaHttp.Erro("Muitas tentativas com este código. Peça um novo código.");

        var correto = CryptographicOperations.FixedTimeEquals(
            Encoding.ASCII.GetBytes(hashSalvo),
            Encoding.ASCII.GetBytes(Hash(usuarioId, codigo)));

        if (!correto)
        {
            await using var errar = ArenaHttp.Comando(
                conexao, transacao,
                "UPDATE public.verificacoes_email SET tentativas = tentativas + 1 WHERE id = $1",
                id);
            await errar.ExecuteNonQueryAsync(ct);
            await transacao.CommitAsync(ct);

            return ArenaHttp.Erro($"Código incorreto. Restam {4 - tentativas} tentativa(s).");
        }

        await using (var usar = ArenaHttp.Comando(
            conexao, transacao,
            "UPDATE public.verificacoes_email SET utilizado_em = NOW() WHERE usuario_id = $1 AND utilizado_em IS NULL",
            usuarioId))
        {
            await usar.ExecuteNonQueryAsync(ct);
        }

        await using (var verificar = ArenaHttp.Comando(
            conexao, transacao,
            """
            UPDATE public.usuarios
            SET email_verificado = TRUE, email_verificado_em = NOW()
            WHERE id = $1
            """,
            usuarioId))
        {
            await verificar.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new { mensagem = "E-mail confirmado. Obrigado!", verificado = true });
    }

    public static string MascararEmail(string email)
    {
        var arroba = email.IndexOf('@');
        if (arroba <= 1) return email;
        return email[0] + new string('•', Math.Min(arroba - 1, 6)) + email[arroba..];
    }
}
