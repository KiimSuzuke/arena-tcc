using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Npgsql;

namespace Arena.Api;

// Entrar com Google (OpenID Connect) e Riot Sign On (RSO), pelo fluxo
// "authorization code" feito inteiramente no servidor: nenhum token da
// Google ou da Riot chega ao navegador nem é gravado no banco.
//
// Configuração (variáveis de ambiente; os botões só aparecem quando existem):
//   Autenticacao__Google__ClientId / Autenticacao__Google__ClientSecret
//   Autenticacao__Riot__ClientId   / Autenticacao__Riot__ClientSecret
// URLs de retorno a cadastrar nos dois provedores:
//   https://SEU-SITE/api/auth/google/retorno
//   https://SEU-SITE/api/auth/riot/retorno
public static class LoginExternoEndpoints
{
    private static readonly HttpClient Cliente = new() { Timeout = TimeSpan.FromSeconds(15) };

    private const string CookieEstado = "Arena.OAuth";

    private sealed record Estado(
        string Provedor, string State, string Verificador, string Modo,
        int UsuarioId, string Voltar, long ExpiraEm);

    public static bool GoogleConfigurado(IConfiguration c) =>
        !string.IsNullOrWhiteSpace(c["Autenticacao:Google:ClientId"]) &&
        !string.IsNullOrWhiteSpace(c["Autenticacao:Google:ClientSecret"]);

    public static bool RiotConfigurado(IConfiguration c) =>
        !string.IsNullOrWhiteSpace(c["Autenticacao:Riot:ClientId"]) &&
        !string.IsNullOrWhiteSpace(c["Autenticacao:Riot:ClientSecret"]);

    public static void MapearLoginExterno(this WebApplication app)
    {
        app.MapGet("/api/auth/{provedor}", Iniciar).RequireRateLimiting("login");
        app.MapGet("/api/auth/{provedor}/retorno", Retorno).RequireRateLimiting("login");

        app.MapPost("/api/auth/{provedor}/desvincular", Desvincular)
            .ComProtecaoDeEscrita()
            .RequireAuthorization();
    }

    // Hash impossível de conferir: conta criada pelo Google, sem senha própria.
    // (O PasswordHasher responde "Failed" para o marcador 0xFF.)
    public static string SenhaInutilizavel() =>
        Convert.ToBase64String(new byte[] { 0xFF }.Concat(RandomNumberGenerator.GetBytes(32)).ToArray());

    public static bool TemSenha(string hash)
    {
        try
        {
            var bytes = Convert.FromBase64String(hash);
            return bytes.Length > 0 && bytes[0] != 0xFF;
        }
        catch (FormatException)
        {
            return false;
        }
    }

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static string UrlRetorno(HttpContext context, string provedor) =>
        $"{context.Request.Scheme}://{context.Request.Host}/api/auth/{provedor}/retorno";

    private static IResult VoltarAoSite(string caminho, string? erro = null)
    {
        var destino = ArenaHttp.SitePrincipal.TrimEnd('/') + caminho;

        if (erro is not null)
            destino += (destino.Contains('?') ? "&" : "?") + "erro=" + Uri.EscapeDataString(erro);

        return Results.Redirect(destino);
    }

    private static string CaminhoSeguro(string? voltar) =>
        voltar is { Length: > 0 and < 200 } v && v.StartsWith('/') && !v.StartsWith("//") && !v.Contains('\\')
            ? v
            : "/dashboard";

    // ---------------------------------------------------------------------
    // 1. Ida ao provedor
    // ---------------------------------------------------------------------
    private static IResult Iniciar(
        string provedor,
        string? modo,
        string? voltar,
        HttpContext context,
        IConfiguration configuracao,
        IDataProtectionProvider protecao,
        IWebHostEnvironment ambiente)
    {
        provedor = provedor.ToLowerInvariant();
        var vincular = modo == "vincular";
        var paginaErro = vincular ? "/configuracoes" : "/login";

        if (provedor is not ("google" or "riot"))
            return VoltarAoSite(paginaErro, "Provedor de login desconhecido.");

        if (provedor == "google" && !GoogleConfigurado(configuracao))
            return VoltarAoSite(paginaErro, "O login com Google ainda não foi ativado.");

        if (provedor == "riot" && !RiotConfigurado(configuracao))
            return VoltarAoSite(paginaErro, "O Riot Sign On ainda não foi ativado.");

        var usuarioId = ArenaHttp.UsuarioId(context);

        if (vincular && usuarioId <= 0)
            return VoltarAoSite("/login", "Entre na sua conta para vincular.");

        if (!vincular && usuarioId > 0)
            return VoltarAoSite("/dashboard");

        var state = Base64Url(RandomNumberGenerator.GetBytes(24));
        var verificador = Base64Url(RandomNumberGenerator.GetBytes(48));

        var estado = new Estado(
            provedor, state, verificador, vincular ? "vincular" : "entrar",
            usuarioId, CaminhoSeguro(voltar ?? (vincular ? "/configuracoes" : null)),
            DateTimeOffset.UtcNow.AddMinutes(10).ToUnixTimeSeconds());

        // SameSite=Lax: o cookie precisa voltar na navegação vinda do provedor.
        context.Response.Cookies.Append(
            CookieEstado,
            protecao.CreateProtector("Arena.OAuth").Protect(JsonSerializer.Serialize(estado)),
            new CookieOptions
            {
                HttpOnly = true,
                Secure = !ambiente.IsDevelopment(),
                SameSite = SameSiteMode.Lax,
                Path = "/api/auth",
                MaxAge = TimeSpan.FromMinutes(10),
                IsEssential = true
            });

        var retorno = Uri.EscapeDataString(UrlRetorno(context, provedor));

        if (provedor == "google")
        {
            var desafio = Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verificador)));

            return Results.Redirect(
                "https://accounts.google.com/o/oauth2/v2/auth" +
                $"?client_id={Uri.EscapeDataString(configuracao["Autenticacao:Google:ClientId"]!)}" +
                $"&redirect_uri={retorno}" +
                "&response_type=code&scope=openid%20email%20profile" +
                $"&state={state}&code_challenge={desafio}&code_challenge_method=S256" +
                "&prompt=select_account");
        }

        return Results.Redirect(
            "https://auth.riotgames.com/authorize" +
            $"?client_id={Uri.EscapeDataString(configuracao["Autenticacao:Riot:ClientId"]!)}" +
            $"&redirect_uri={retorno}" +
            $"&response_type=code&scope=openid&state={state}");
    }

    // ---------------------------------------------------------------------
    // 2. Volta do provedor
    // ---------------------------------------------------------------------
    private static async Task<IResult> Retorno(
        string provedor,
        string? code,
        string? state,
        string? error,
        HttpContext context,
        IConfiguration configuracao,
        IDataProtectionProvider protecao,
        NpgsqlDataSource banco,
        ILoggerFactory logs,
        CancellationToken ct)
    {
        provedor = provedor.ToLowerInvariant();
        var logger = logs.CreateLogger("Arena.LoginExterno");

        Estado? estado = null;

        try
        {
            var cookie = context.Request.Cookies[CookieEstado];

            if (cookie is not null)
            {
                estado = JsonSerializer.Deserialize<Estado>(
                    protecao.CreateProtector("Arena.OAuth").Unprotect(cookie));
            }
        }
        catch (CryptographicException)
        {
            estado = null;
        }

        context.Response.Cookies.Delete(CookieEstado, new CookieOptions { Path = "/api/auth" });

        var paginaErro = estado?.Modo == "vincular" ? "/configuracoes" : "/login";

        if (error is not null)
            return VoltarAoSite(paginaErro, "Login cancelado.");

        if (
            estado is null ||
            estado.Provedor != provedor ||
            state is null ||
            !CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(state), Encoding.ASCII.GetBytes(estado.State)) ||
            DateTimeOffset.UtcNow.ToUnixTimeSeconds() > estado.ExpiraEm ||
            string.IsNullOrWhiteSpace(code))
        {
            return VoltarAoSite(paginaErro, "A sessão de login expirou. Tente de novo.");
        }

        try
        {
            return provedor == "google"
                ? await RetornoGoogle(code, estado, context, configuracao, banco, ct)
                : await RetornoRiot(code, estado, context, configuracao, banco, ct);
        }
        catch (Exception ex) when ((ex is HttpRequestException or JsonException or KeyNotFoundException or InvalidOperationException or TaskCanceledException) && !ct.IsCancellationRequested)
        {
            logger.LogWarning("Falha no login com {Provedor}: {Erro}", provedor, ex.Message);
            return VoltarAoSite(paginaErro, "Não foi possível concluir o login. Tente de novo.");
        }
    }

    private static async Task<JsonElement> PostarFormulario(
        string url, Dictionary<string, string> campos, AuthenticationHeaderValue? autorizacao, CancellationToken ct)
    {
        using var pedido = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new FormUrlEncodedContent(campos)
        };

        pedido.Headers.Authorization = autorizacao;

        using var resposta = await Cliente.SendAsync(pedido, ct);
        var texto = await resposta.Content.ReadAsStringAsync(ct);

        if (!resposta.IsSuccessStatusCode)
            throw new HttpRequestException($"Token HTTP {(int)resposta.StatusCode}");

        return JsonDocument.Parse(texto).RootElement.Clone();
    }

    private static async Task<JsonElement> ObterComToken(string url, string token, CancellationToken ct)
    {
        using var pedido = new HttpRequestMessage(HttpMethod.Get, url);
        pedido.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

        using var resposta = await Cliente.SendAsync(pedido, ct);

        if (!resposta.IsSuccessStatusCode)
            throw new HttpRequestException($"Perfil HTTP {(int)resposta.StatusCode}");

        return JsonDocument.Parse(await resposta.Content.ReadAsStringAsync(ct)).RootElement.Clone();
    }

    private static async Task<IResult> RetornoGoogle(
        string code, Estado estado, HttpContext context, IConfiguration configuracao,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        var token = await PostarFormulario(
            "https://oauth2.googleapis.com/token",
            new Dictionary<string, string>
            {
                ["code"] = code,
                ["client_id"] = configuracao["Autenticacao:Google:ClientId"]!,
                ["client_secret"] = configuracao["Autenticacao:Google:ClientSecret"]!,
                ["redirect_uri"] = UrlRetorno(context, "google"),
                ["grant_type"] = "authorization_code",
                ["code_verifier"] = estado.Verificador
            },
            null, ct);

        var perfil = await ObterComToken(
            "https://openidconnect.googleapis.com/v1/userinfo",
            token.GetProperty("access_token").GetString()!, ct);

        var sujeito = perfil.GetProperty("sub").GetString()!;
        var email = perfil.TryGetProperty("email", out var e) ? e.GetString()?.Trim().ToLowerInvariant() ?? "" : "";
        var verificado = perfil.TryGetProperty("email_verified", out var v) && v.ValueKind == JsonValueKind.True;
        var nome = perfil.TryGetProperty("name", out var n) ? n.GetString()?.Trim() ?? "" : "";

        if (estado.Modo == "vincular")
        {
            var erro = await Vincular(banco, estado.UsuarioId, "google", sujeito, email, ct);
            if (erro is not null) return VoltarAoSite("/configuracoes", erro);

            if (verificado)
            {
                await using var marcar = ArenaHttp.Comando(
                    banco,
                    """
                    UPDATE public.usuarios
                    SET email_verificado = TRUE, email_verificado_em = COALESCE(email_verificado_em, NOW())
                    WHERE id = $1 AND lower(email) = $2
                    """,
                    estado.UsuarioId, email);
                await marcar.ExecuteNonQueryAsync(ct);
            }

            return VoltarAoSite(estado.Voltar + (estado.Voltar.Contains('?') ? "&" : "?") + "vinculado=google");
        }

        // Entrar: conta já vinculada → conta com o mesmo e-mail verificado → conta nova.
        var usuarioId = await BuscarVinculo(banco, "google", sujeito, ct);

        if (usuarioId is null && verificado && email.Length > 0)
        {
            await using var porEmail = ArenaHttp.Comando(
                banco,
                "SELECT id FROM public.usuarios WHERE lower(email) = $1 AND desativado = FALSE",
                email);

            if (await porEmail.ExecuteScalarAsync(ct) is int existente)
            {
                usuarioId = existente;
                await Vincular(banco, existente, "google", sujeito, email, ct);

                await using var marcar = ArenaHttp.Comando(
                    banco,
                    """
                    UPDATE public.usuarios
                    SET email_verificado = TRUE, email_verificado_em = COALESCE(email_verificado_em, NOW())
                    WHERE id = $1
                    """,
                    existente);
                await marcar.ExecuteNonQueryAsync(ct);
            }
        }

        if (usuarioId is null)
        {
            if (!verificado || email.Length is 0 or > 254)
                return VoltarAoSite("/login", "A conta Google precisa ter um e-mail verificado.");

            if (nome.Length < 3) nome = email.Split('@')[0];
            if (nome.Length < 3) nome = "Jogador " + nome;
            if (nome.Length > 80) nome = nome[..80];

            await using var conexao = await banco.OpenConnectionAsync(ct);
            await using var transacao = await conexao.BeginTransactionAsync(ct);

            await using (var criar = ArenaHttp.Comando(
                conexao, transacao,
                """
                INSERT INTO public.usuarios (nome, email, senha_hash, email_verificado, email_verificado_em)
                VALUES ($1, $2, $3, TRUE, NOW())
                ON CONFLICT ON CONSTRAINT usuarios_email_unico DO NOTHING
                RETURNING id
                """,
                nome, email, SenhaInutilizavel()))
            {
                usuarioId = await criar.ExecuteScalarAsync(ct) as int?;
            }

            if (usuarioId is null)
                return VoltarAoSite("/login", "Já existe uma conta com este e-mail. Entre com a senha e vincule o Google em Minha conta.");

            await using (var vinculo = ArenaHttp.Comando(
                conexao, transacao,
                """
                INSERT INTO public.usuario_logins_externos (provedor, sujeito, usuario_id, rotulo)
                VALUES ('google', $1, $2, $3)
                """,
                sujeito, usuarioId.Value, email))
            {
                await vinculo.ExecuteNonQueryAsync(ct);
            }

            await transacao.CommitAsync(ct);

            var admin = context.RequestServices.GetRequiredService<IConfiguration>()["Arena:AdministradorEmail"];
            if (admin is not null && string.Equals(admin.Trim(), email, StringComparison.OrdinalIgnoreCase))
                await MigradorBanco.DefinirAdministrador(banco, admin);
        }

        return await Entrar(context, banco, usuarioId.Value, estado.Voltar, ct);
    }

    private static async Task<IResult> RetornoRiot(
        string code, Estado estado, HttpContext context, IConfiguration configuracao,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        var credenciais = Convert.ToBase64String(Encoding.UTF8.GetBytes(
            configuracao["Autenticacao:Riot:ClientId"] + ":" + configuracao["Autenticacao:Riot:ClientSecret"]));

        var token = await PostarFormulario(
            "https://auth.riotgames.com/token",
            new Dictionary<string, string>
            {
                ["grant_type"] = "authorization_code",
                ["code"] = code,
                ["redirect_uri"] = UrlRetorno(context, "riot")
            },
            new AuthenticationHeaderValue("Basic", credenciais), ct);

        var conta = await ObterComToken(
            "https://americas.api.riotgames.com/riot/account/v1/accounts/me",
            token.GetProperty("access_token").GetString()!, ct);

        var puuid = conta.GetProperty("puuid").GetString()!;
        var riotId = $"{conta.GetProperty("gameName").GetString()}#{conta.GetProperty("tagLine").GetString()}";

        if (estado.Modo == "vincular")
        {
            var erro = await Vincular(banco, estado.UsuarioId, "riot", puuid, riotId, ct);
            if (erro is not null) return VoltarAoSite("/configuracoes", erro);

            await using var atualizar = ArenaHttp.Comando(
                banco,
                "UPDATE public.usuarios SET riot_id = $2 WHERE id = $1",
                estado.UsuarioId, riotId.Length > 100 ? riotId[..100] : riotId);
            await atualizar.ExecuteNonQueryAsync(ct);

            return VoltarAoSite(estado.Voltar + (estado.Voltar.Contains('?') ? "&" : "?") + "vinculado=riot");
        }

        var usuarioId = await BuscarVinculo(banco, "riot", puuid, ct);

        if (usuarioId is null)
        {
            return VoltarAoSite(
                "/login",
                $"A conta Riot {riotId} ainda não está vinculada. Entre com e-mail ou Google e vincule em Minha conta.");
        }

        return await Entrar(context, banco, usuarioId.Value, estado.Voltar, ct);
    }

    private static async Task<int?> BuscarVinculo(
        NpgsqlDataSource banco, string provedor, string sujeito, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT l.usuario_id
            FROM public.usuario_logins_externos l
            JOIN public.usuarios u ON u.id = l.usuario_id AND u.desativado = FALSE
            WHERE l.provedor = $1 AND l.sujeito = $2
            """,
            provedor, sujeito);

        return await comando.ExecuteScalarAsync(ct) as int?;
    }

    // null = vinculado.
    private static async Task<string?> Vincular(
        NpgsqlDataSource banco, int usuarioId, string provedor, string sujeito, string rotulo, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.usuario_logins_externos (provedor, sujeito, usuario_id, rotulo)
            SELECT $1, $2, $3, $4
            WHERE EXISTS (SELECT 1 FROM public.usuarios WHERE id = $3 AND desativado = FALSE)
            ON CONFLICT (provedor, sujeito) DO UPDATE
                SET rotulo = EXCLUDED.rotulo
                WHERE public.usuario_logins_externos.usuario_id = EXCLUDED.usuario_id
            RETURNING usuario_id
            """,
            provedor, sujeito, usuarioId, rotulo.Length > 254 ? rotulo[..254] : rotulo);

        try
        {
            return await comando.ExecuteScalarAsync(ct) is int
                ? null
                : "Esta conta já está vinculada a outro usuário do ARENA.";
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return "Você já tem outra conta deste provedor vinculada. Desvincule-a primeiro em Minha conta.";
        }
    }

    private static async Task<IResult> Entrar(
        HttpContext context, NpgsqlDataSource banco, int usuarioId, string voltar, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            "SELECT nome, email FROM public.usuarios WHERE id = $1 AND desativado = FALSE",
            usuarioId);

        await using var leitor = await comando.ExecuteReaderAsync(ct);

        if (!await leitor.ReadAsync(ct))
            return VoltarAoSite("/login", "Esta conta está desativada.");

        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, usuarioId.ToString()),
            new Claim(ClaimTypes.Name, leitor.GetString(0)),
            new Claim(ClaimTypes.Email, leitor.GetString(1))
        };

        await leitor.DisposeAsync();

        await context.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)),
            new AuthenticationProperties { IsPersistent = false });

        return VoltarAoSite(voltar);
    }

    private static async Task<IResult> Desvincular(
        string provedor,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        provedor = provedor.ToLowerInvariant();
        if (provedor is not ("google" or "riot")) return ArenaHttp.Erro("Provedor desconhecido.", 404);

        var usuarioId = ArenaHttp.UsuarioId(context);

        // Não deixa a conta sem nenhuma forma de entrar.
        await using (var conferir = ArenaHttp.Comando(
            banco,
            """
            SELECT u.senha_hash,
                   (SELECT COUNT(*) FROM public.usuario_logins_externos l
                    WHERE l.usuario_id = u.id AND l.provedor <> $2)
            FROM public.usuarios u WHERE u.id = $1
            """,
            usuarioId, provedor))
        {
            await using var leitor = await conferir.ExecuteReaderAsync(ct);

            if (await leitor.ReadAsync(ct) && !TemSenha(leitor.GetString(0)) && leitor.GetInt64(1) == 0)
            {
                return ArenaHttp.Erro(
                    "Crie uma senha antes (Esqueci minha senha, na página de login) para não perder o acesso à conta.");
            }
        }

        await using var remover = ArenaHttp.Comando(
            banco,
            "DELETE FROM public.usuario_logins_externos WHERE usuario_id = $1 AND provedor = $2",
            usuarioId, provedor);

        return await remover.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = provedor == "google" ? "Conta Google desvinculada." : "Conta Riot desvinculada." })
            : ArenaHttp.Erro("Nenhuma conta vinculada.", 404);
    }
}
