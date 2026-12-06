using Arena.Api.Models;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Npgsql;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;

namespace Arena.Api;

public static class ContaEndpoints
{
    public sealed record PerfilRequest(
        string? Nome,
        string? Sobrenome,
        string? Telefone,
        string? Discord,
        string? Bio,
        string? RiotId
    );

    public sealed record SenhaRequest(
        string? SenhaAtual,
        string? NovaSenha
    );

    public sealed record ExcluirRequest(
        string? SenhaAtual,
        string? Confirmacao
    );

    public sealed record ChaveRequest(string? Codigo);

    private static int UsuarioId(HttpContext context)
    {
        return int.TryParse(
            context.User.FindFirstValue(ClaimTypes.NameIdentifier),
            out var id
        ) ? id : 0;
    }

    private static IResult Erro(string mensagem, int status = 400)
    {
        return Results.Json(new { mensagem }, statusCode: status);
    }

    private static NpgsqlCommand Comando(
        NpgsqlDataSource banco,
        string sql,
        params object[] valores)
    {
        var comando = banco.CreateCommand(sql);

        foreach (var valor in valores)
        {
            comando.Parameters.AddWithValue(valor);
        }

        return comando;
    }

    // Acrescenta a versão da sessão ao cookie emitido no login.
    public static async Task PrepararCookie(
        CookieSigningInContext context)
    {
        var id = context.Principal?
            .FindFirstValue(ClaimTypes.NameIdentifier);

        if (!int.TryParse(id, out var usuarioId))
        {
            throw new InvalidOperationException("Usuário inválido.");
        }

        var banco = context.HttpContext.RequestServices
            .GetRequiredService<NpgsqlDataSource>();

        await using var comando = Comando(
            banco,
            """
            SELECT versao_sessao
            FROM public.usuarios
            WHERE id = $1 AND desativado = FALSE
            """,
            usuarioId
        );

        var versao = await comando.ExecuteScalarAsync(
            context.HttpContext.RequestAborted
        );

        if (versao is not int numero)
        {
            throw new InvalidOperationException("Conta indisponível.");
        }

        var identidade = (ClaimsIdentity)context.Principal!.Identity!;

        foreach (var claim in identidade.FindAll("arena_versao").ToArray())
        {
            identidade.RemoveClaim(claim);
        }

        identidade.AddClaim(
            new Claim("arena_versao", numero.ToString())
        );
    }

    // Revoga cookies antigos após troca de senha ou exclusão.
    public static async Task ValidarCookie(
        CookieValidatePrincipalContext context)
    {
        var idValido = int.TryParse(
            context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier),
            out var usuarioId
        );

        var versaoValida = int.TryParse(
            context.Principal?.FindFirstValue("arena_versao"),
            out var versaoCookie
        );

        if (idValido && versaoValida)
        {
            var banco = context.HttpContext.RequestServices
                .GetRequiredService<NpgsqlDataSource>();

            await using var comando = Comando(
                banco,
                """
                SELECT versao_sessao
                FROM public.usuarios
                WHERE id = $1 AND desativado = FALSE
                """,
                usuarioId
            );

            var resultado = await comando.ExecuteScalarAsync(
                context.HttpContext.RequestAborted
            );

            if (resultado is int atual && atual == versaoCookie)
            {
                return;
            }
        }

        context.RejectPrincipal();

        await context.HttpContext.SignOutAsync(
            CookieAuthenticationDefaults.AuthenticationScheme
        );
    }

    public static void MapearConta(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/conta")
            .RequireAuthorization();

        grupo.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            http.Response.Headers.CacheControl = "no-store";

            if (!HttpMethods.IsGet(http.Request.Method))
            {
                var origem = http.Request.Headers.Origin.ToString();

                if (
                    http.Request.Headers["X-Arena-Request"] != "1" ||
                    (
                        !ArenaHttp.OrigemPermitida(origem)
                    )
                )
                {
                    return Erro("Requisição inválida.", 403);
                }
            }

            return await next(context);
        });

        grupo.MapGet("/", Consultar);
        grupo.MapPost("/perfil", SalvarPerfil);
        grupo.MapPost("/senha", AlterarSenha)
            .RequireRateLimiting("login");
        grupo.MapPost("/excluir", Excluir)
            .RequireRateLimiting("login");
        grupo.MapPost("/capitao", AtivarChave)
            .RequireRateLimiting("login");
    }

    private static async Task<IResult> Consultar(
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var id = UsuarioId(context);

        object perfil;

        await using (var comando = Comando(
            banco,
            """
            SELECT
                COALESCE(NULLIF(primeiro_nome, ''), nome),
                sobrenome,
                telefone,
                discord,
                bio,
                riot_id
            FROM public.usuarios
            WHERE id = $1 AND desativado = FALSE
            """,
            id))
        {
            await using var leitor = await comando.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
            {
                return Results.Unauthorized();
            }

            perfil = new
            {
                nome = leitor.GetString(0),
                sobrenome = leitor.GetString(1),
                telefone = leitor.GetString(2),
                discord = leitor.GetString(3),
                bio = leitor.GetString(4),
                riotId = leitor.GetString(5)
            };
        }

        var equipes = new List<object>();

        await using (var comando = Comando(
            banco,
            """
            SELECT e.id, e.nome, e.sigla, e.capitao_id = $1
            FROM public.equipes e
            WHERE e.capitao_id = $1
               OR EXISTS (
                    SELECT 1
                    FROM public.equipe_integrantes i
                    WHERE i.equipe_id = e.id
                      AND i.usuario_id = $1
               )
            ORDER BY e.nome
            """,
            id))
        {
            await using var leitor = await comando.ExecuteReaderAsync(ct);

            while (await leitor.ReadAsync(ct))
            {
                equipes.Add(new
                {
                    id = leitor.GetInt32(0),
                    nome = leitor.GetString(1),
                    sigla = leitor.GetString(2),
                    capitao = leitor.GetBoolean(3)
                });
            }
        }

        return Results.Ok(new { perfil, equipes });
    }

    private static async Task<IResult> SalvarPerfil(
        PerfilRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var nome = dados.Nome?.Trim() ?? "";
        var sobrenome = dados.Sobrenome?.Trim() ?? "";
        var telefone = dados.Telefone?.Trim() ?? "";
        var discord = dados.Discord?.Trim() ?? "";
        var bio = dados.Bio?.Trim() ?? "";
        var riotId = dados.RiotId?.Trim() ?? "";

        var nomeCompleto = string.Join(
            " ",
            new[] { nome, sobrenome }.Where(x => x.Length > 0)
        );

        if (nome.Length < 3 || nomeCompleto.Length > 80)
        {
            return Erro(
                "Informe um nome com pelo menos 3 caracteres. " +
                "Nome e sobrenome juntos devem ter até 80 caracteres."
            );
        }

        if (
            telefone.Length > 25 ||
            discord.Length > 80 ||
            bio.Length > 200 ||
            riotId.Length > 100
        )
        {
            return Erro("Um dos campos ultrapassou o limite permitido.");
        }

        if (
            telefone.Length > 0 &&
            (
                telefone.Count(char.IsDigit) < 8 ||
                telefone.Count(char.IsDigit) > 15 ||
                telefone.Any(c => !char.IsDigit(c) && !" +()-".Contains(c))
            )
        )
        {
            return Erro("Informe um telefone válido ou deixe em branco.");
        }

        if (riotId.Length > 0)
        {
            var partes = riotId.Split('#');

            if (
                partes.Length != 2 ||
                partes.Any(p => string.IsNullOrWhiteSpace(p))
            )
            {
                return Erro("Use o formato Nome#TAG no Riot ID.");
            }
        }

        await using var comando = Comando(
            banco,
            """
            UPDATE public.usuarios
            SET nome = $1,
                primeiro_nome = $2,
                sobrenome = $3,
                telefone = $4,
                discord = $5,
                bio = $6,
                riot_id = $7
            WHERE id = $8 AND desativado = FALSE
            """,
            nomeCompleto,
            nome,
            sobrenome,
            telefone,
            discord,
            bio,
            riotId,
            UsuarioId(context)
        );

        if (await comando.ExecuteNonQueryAsync(ct) == 0)
        {
            return Results.Unauthorized();
        }

        return Results.Ok(new
        {
            nome = nomeCompleto,
            mensagem = "Perfil salvo com sucesso."
        });
    }

    private static bool SenhaValida(string senha)
    {
        return senha.Length is >= 12 and <= 15
            && senha.Any(char.IsUpper)
            && senha.Any(char.IsDigit)
            && senha.Any(c => char.IsPunctuation(c) || char.IsSymbol(c))
            && !senha.Any(char.IsWhiteSpace);
    }

    private static async Task<string?> ConsultarHash(
        int id,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        await using var comando = Comando(
            banco,
            """
            SELECT senha_hash
            FROM public.usuarios
            WHERE id = $1 AND desativado = FALSE
            """,
            id
        );

        return await comando.ExecuteScalarAsync(ct) as string;
    }

    private static bool ConferirSenha(
        string? senha,
        string hash,
        IPasswordHasher<CriarUsuarioRequest> hasher)
    {
        return !string.IsNullOrEmpty(senha)
            && senha.Length <= 128
            && hasher.VerifyHashedPassword(
                new CriarUsuarioRequest(),
                hash,
                senha
            ) != PasswordVerificationResult.Failed;
    }

    private static async Task<IResult> AlterarSenha(
        SenhaRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        IPasswordHasher<CriarUsuarioRequest> hasher,
        CancellationToken ct)
    {
        var id = UsuarioId(context);
        var hash = await ConsultarHash(id, banco, ct);

        if (hash is null) return Results.Unauthorized();

        if (!ConferirSenha(dados.SenhaAtual, hash, hasher))
        {
            return Erro("Senha atual incorreta.");
        }

        var novaSenha = dados.NovaSenha ?? "";

        if (!SenhaValida(novaSenha))
        {
            return Erro(
                "A nova senha deve ter de 12 a 15 caracteres, " +
                "maiúscula, número e caractere especial, sem espaços."
            );
        }

        if (novaSenha == dados.SenhaAtual)
        {
            return Erro("Escolha uma senha diferente da atual.");
        }

        var novoHash = hasher.HashPassword(
            new CriarUsuarioRequest(),
            novaSenha
        );

        await using var comando = Comando(
            banco,
            """
            UPDATE public.usuarios
            SET senha_hash = $1,
                versao_sessao = versao_sessao + 1
            WHERE id = $2
              AND senha_hash = $3
              AND desativado = FALSE
            """,
            novoHash,
            id,
            hash
        );

        if (await comando.ExecuteNonQueryAsync(ct) == 0)
        {
            return Erro("A conta mudou. Entre novamente.", 409);
        }

        await context.SignOutAsync(
            CookieAuthenticationDefaults.AuthenticationScheme
        );

        return Results.Ok(new
        {
            mensagem = "Senha alterada. Entre novamente."
        });
    }

    private static async Task<IResult> AtivarChave(
        ChaveRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var codigo = dados.Codigo?.Trim() ?? "";

        if (codigo.Length is < 16 or > 128)
        {
            return Erro("Chave inválida.");
        }

        var hash = Convert.ToHexString(
            SHA256.HashData(Encoding.UTF8.GetBytes(codigo))
        ).ToLowerInvariant();

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        int chaveId;
        int equipeId;

        await using (var comando = new NpgsqlCommand(
            """
            SELECT id, equipe_id
            FROM public.chaves_capitao
            WHERE codigo_hash = $1
              AND usuario_id = $2
              AND utilizado_em IS NULL
              AND expira_em > NOW()
            FOR UPDATE
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(hash);
            comando.Parameters.AddWithValue(UsuarioId(context));

            await using var leitor = await comando.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
            {
                return Erro(
                    "Chave inválida, expirada, utilizada ou destinada a outra conta."
                );
            }

            chaveId = leitor.GetInt32(0);
            equipeId = leitor.GetInt32(1);
        }

        await using (var comando = new NpgsqlCommand(
            """
            UPDATE public.equipes
            SET capitao_id = $1
            WHERE id = $2
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(UsuarioId(context));
            comando.Parameters.AddWithValue(equipeId);
            await comando.ExecuteNonQueryAsync(ct);
        }

        await using (var comando = new NpgsqlCommand(
            """
            INSERT INTO public.equipe_integrantes (equipe_id, usuario_id)
            VALUES ($1, $2)
            ON CONFLICT (equipe_id, usuario_id) DO NOTHING
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(equipeId);
            comando.Parameters.AddWithValue(UsuarioId(context));
            await comando.ExecuteNonQueryAsync(ct);
        }

        await using (var comando = new NpgsqlCommand(
            """
            UPDATE public.chaves_capitao
            SET utilizado_em = NOW()
            WHERE id = $1
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(chaveId);
            await comando.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new
        {
            equipeId,
            mensagem = "Chave ativada. Você é o capitão da equipe."
        });
    }

    private static async Task<IResult> Excluir(
        ExcluirRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        IPasswordHasher<CriarUsuarioRequest> hasher,
        CancellationToken ct)
    {
        if (dados.Confirmacao != "EXCLUIR")
        {
            return Erro("Digite EXCLUIR para confirmar.");
        }

        var id = UsuarioId(context);
        var hash = await ConsultarHash(id, banco, ct);

        if (hash is null) return Results.Unauthorized();

        if (!ConferirSenha(dados.SenhaAtual, hash, hasher))
        {
            return Erro("Senha atual incorreta.");
        }

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        await using (var verificar = new NpgsqlCommand(
            """
            SELECT id FROM public.equipes
            WHERE capitao_id = $1
            FOR UPDATE
            """,
            conexao,
            transacao))
        {
            verificar.Parameters.AddWithValue(id);

            if (await verificar.ExecuteScalarAsync(ct) is not null)
            {
                return Erro(
                    "Transfira a função de capitão antes de excluir sua conta.",
                    409
                );
            }
        }

        var hashInutilizavel = hasher.HashPassword(
            new CriarUsuarioRequest(),
            Convert.ToHexString(RandomNumberGenerator.GetBytes(48))
        );

        await using (var comando = new NpgsqlCommand(
            """
            UPDATE public.usuarios
            SET nome = 'Conta excluída',
                primeiro_nome = '',
                sobrenome = '',
                telefone = '',
                discord = '',
                bio = '',
                riot_id = '',
                foto_png = NULL,
                email = $1,
                senha_hash = $2,
                desativado = TRUE,
                versao_sessao = versao_sessao + 1
            WHERE id = $3
              AND senha_hash = $4
              AND desativado = FALSE
            """,
            conexao,
            transacao))
        {
            comando.Parameters.AddWithValue(
                $"excluida-{Guid.NewGuid():N}@arena.invalid"
            );
            comando.Parameters.AddWithValue(hashInutilizavel);
            comando.Parameters.AddWithValue(id);
            comando.Parameters.AddWithValue(hash);

            if (await comando.ExecuteNonQueryAsync(ct) == 0)
            {
                return Erro("A conta mudou. Entre novamente.", 409);
            }
        }

        foreach (var tabela in new[]
        {
            "equipe_integrantes",
            "equipe_candidaturas",
            "campeonato_organizadores",
            "chaves_capitao",
            "usuario_campeoes_favoritos",
            "recuperacoes_senha"
        })
        {
            // Nomes fixos definidos no código, nunca recebidos do usuário.
            await using var comando = new NpgsqlCommand(
                $"DELETE FROM public.{tabela} WHERE usuario_id = $1",
                conexao,
                transacao
            );

            comando.Parameters.AddWithValue(id);
            await comando.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        await context.SignOutAsync(
            CookieAuthenticationDefaults.AuthenticationScheme
        );

        return Results.Ok(new
        {
            mensagem = "Conta encerrada e dados do perfil removidos."
        });
    }
}