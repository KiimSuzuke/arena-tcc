using System.Net;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using Arena.Api.Models;
using Microsoft.AspNetCore.Identity;
using Npgsql;

namespace Arena.Api;

// Envio de e-mail por SMTP. Configuração opcional (user-secrets), por exemplo:
//   dotnet user-secrets set "Email:Host" "smtp.seuprovedor.com"
//   dotnet user-secrets set "Email:Porta" "587"
//   dotnet user-secrets set "Email:Usuario" "..."
//   dotnet user-secrets set "Email:Senha" "..."
//   dotnet user-secrets set "Email:Remetente" "arena@seudominio.com"
// Sem essa configuração nenhum e-mail é enviado.
public sealed class EnviadorEmail
{
    private readonly IConfiguration configuracao;

    public EnviadorEmail(IConfiguration configuracao)
    {
        this.configuracao = configuracao;
    }

    public bool Configurado =>
        !string.IsNullOrWhiteSpace(configuracao["Email:Host"]) &&
        !string.IsNullOrWhiteSpace(configuracao["Email:Remetente"]);

    public async Task Enviar(string para, string assunto, string corpo, CancellationToken ct)
    {
        using var cliente = new SmtpClient(
            configuracao["Email:Host"],
            int.TryParse(configuracao["Email:Porta"], out var porta) ? porta : 587)
        {
            EnableSsl = true,
            Credentials = string.IsNullOrWhiteSpace(configuracao["Email:Usuario"])
                ? null
                : new NetworkCredential(configuracao["Email:Usuario"], configuracao["Email:Senha"])
        };

        using var mensagem = new MailMessage(configuracao["Email:Remetente"]!, para, assunto, corpo);

        await cliente.SendMailAsync(mensagem, ct);
    }
}

// Recuperação de senha com token de uso único (1 hora). Apenas o hash do
// token é gravado. A resposta é sempre a mesma, exista ou não a conta.
public static class RecuperacaoSenhaEndpoints
{
    public sealed record EsqueciRequest(string? Email);

    public sealed record RedefinirRequest(string? Token, string? NovaSenha);

    public static void MapearRecuperacaoSenha(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/senha");

        grupo.AddEndpointFilter(async (contexto, proximo) =>
        {
            var http = contexto.HttpContext;
            var origem = http.Request.Headers.Origin.ToString();

            if (
                http.Request.Headers["X-Arena-Request"] != "1" ||
                !ArenaHttp.OrigemPermitida(origem)
            )
            {
                return ArenaHttp.Erro("Requisição inválida.", 403);
            }

            http.Response.Headers.CacheControl = "no-store";
            return await proximo(contexto);
        });

        grupo.MapPost("/esqueci", Esqueci).RequireRateLimiting("login");
        grupo.MapPost("/redefinir", Redefinir).RequireRateLimiting("login");
    }

    private static string Hash(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();

    private static async Task<IResult> Esqueci(
        EsqueciRequest dados,
        NpgsqlDataSource banco,
        EnviadorEmail email,
        IConfiguration configuracao,
        IWebHostEnvironment ambiente,
        ILoggerFactory logs,
        CancellationToken ct)
    {
        var resposta = Results.Ok(new
        {
            mensagem = "Se existir uma conta com esse e-mail, enviaremos as instruções para redefinir a senha."
        });

        var endereco = dados.Email?.Trim().ToLowerInvariant() ?? "";

        if (endereco.Length is 0 or > 254) return resposta;

        if (!email.Configurado && !ambiente.IsDevelopment())
        {
            return ArenaHttp.Erro(
                "A recuperação de senha ainda não está disponível: o envio de e-mails não foi configurado.",
                503
            );
        }

        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .Replace('+', '-').Replace('/', '_').TrimEnd('=');

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.recuperacoes_senha (usuario_id, token_hash, expira_em)
            SELECT id, $2, NOW() + INTERVAL '1 hour'
            FROM public.usuarios
            WHERE lower(email) = $1 AND desativado = FALSE
            RETURNING usuario_id
            """,
            endereco, Hash(token)
        );

        if (await comando.ExecuteScalarAsync(ct) is not int) return resposta;

        var site = ArenaHttp.SitePrincipal;
        var link = $"{site.TrimEnd('/')}/redefinir-senha?token={token}";

        if (email.Configurado)
        {
            await email.Enviar(
                endereco,
                "ARENA — redefinição de senha",
                $"Recebemos um pedido para redefinir a sua senha no ARENA.\n\n" +
                $"Abra o link abaixo em até 1 hora:\n{link}\n\n" +
                "Se você não fez esse pedido, ignore esta mensagem.",
                ct
            );
        }
        else
        {
            // Somente em desenvolvimento, sem SMTP: o link aparece no terminal da API.
            logs.CreateLogger("Arena.RecuperacaoSenha").LogWarning(
                "SMTP não configurado. Link de redefinição (apenas desenvolvimento): {Link}", link);
        }

        return resposta;
    }

    private static async Task<IResult> Redefinir(
        RedefinirRequest dados,
        NpgsqlDataSource banco,
        IPasswordHasher<CriarUsuarioRequest> hasher,
        CancellationToken ct)
    {
        var token = dados.Token?.Trim() ?? "";
        var senha = dados.NovaSenha ?? "";

        if (token.Length is < 20 or > 200)
            return ArenaHttp.Erro("Link inválido ou expirado.");

        var erros = ArenaHttp.ValidarSenha(senha);

        if (erros.Count > 0)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["novaSenha"] = erros.ToArray() });

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        int usuarioId;

        await using (var ler = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT r.usuario_id
            FROM public.recuperacoes_senha r
            JOIN public.usuarios u ON u.id = r.usuario_id
            WHERE r.token_hash = $1
              AND r.utilizado_em IS NULL
              AND r.expira_em > NOW()
              AND u.desativado = FALSE
            FOR UPDATE OF r
            """,
            Hash(token)))
        {
            await using var leitor = await ler.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
                return ArenaHttp.Erro("Link inválido ou expirado. Peça um novo.");

            usuarioId = leitor.GetInt32(0);
        }

        // Troca a senha e derruba as sessões abertas (versao_sessao).
        await using (var atualizar = ArenaHttp.Comando(
            conexao, transacao,
            """
            UPDATE public.usuarios
            SET senha_hash = $2, versao_sessao = versao_sessao + 1
            WHERE id = $1
            """,
            usuarioId, hasher.HashPassword(new CriarUsuarioRequest(), senha)))
        {
            await atualizar.ExecuteNonQueryAsync(ct);
        }

        await using (var usar = ArenaHttp.Comando(
            conexao, transacao,
            """
            UPDATE public.recuperacoes_senha
            SET utilizado_em = NOW()
            WHERE usuario_id = $1 AND utilizado_em IS NULL
            """,
            usuarioId))
        {
            await usar.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new { mensagem = "Senha redefinida. Entre com a nova senha." });
    }
}
