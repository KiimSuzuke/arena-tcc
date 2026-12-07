using System.Security.Claims;
using Npgsql;

namespace Arena.Api;

// Utilitários compartilhados pelos endpoints novos.
// Segue as mesmas regras já usadas em ContaEndpoints, ConfrontosEndpoints e
// CandidaturasEndpoints: cookie de sessão + cabeçalho X-Arena-Request + origem.
public static class ArenaHttp
{
    // Endereços do frontend aceitos nas escritas e no CORS. Em produção,
    // acrescente o endereço publicado em Arena:Origens (separado por vírgula)
    // — no Render, RENDER_EXTERNAL_URL é incluído automaticamente.
    public static string[] OrigensPermitidas { get; private set; } =
    {
        "http://localhost:5173",
        "http://localhost:5174"
    };

    // Endereço usado nos links enviados por e-mail.
    public static string SitePrincipal { get; private set; } = "http://localhost:5173";

    public static void Configurar(IConfiguration configuracao)
    {
        var extras = (configuracao["Arena:Origens"] ?? "")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Append(configuracao["RENDER_EXTERNAL_URL"] ?? "")
            .Select(o => o.TrimEnd('/'))
            .Where(o => o.StartsWith("http://") || o.StartsWith("https://"));

        OrigensPermitidas = OrigensPermitidas.Concat(extras).Distinct().ToArray();

        SitePrincipal = (
            configuracao["Arena:FrontendUrl"]
            ?? configuracao["RENDER_EXTERNAL_URL"]
            ?? extras.FirstOrDefault()
            ?? SitePrincipal
        ).TrimEnd('/');
    }

    // Aceita o formato do Npgsql (Host=...;Database=...) e também a URL
    // postgresql://usuario:senha@host/banco?sslmode=require (Neon, Render...).
    public static string NormalizarConexao(string conexao)
    {
        // Tolera o que os painéis costumam entregar ao copiar:
        // DATABASE_URL='postgresql://...', psql 'postgresql://...', aspas, espaços.
        var url = System.Text.RegularExpressions.Regex.Match(
            conexao,
            @"postgres(?:ql)?://[^\s'""`]+",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase
        );

        conexao = url.Success ? url.Value : conexao.Trim().Trim('\'', '"', '`');

        if (
            !conexao.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) &&
            !conexao.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase)
        )
        {
            return conexao;
        }

        var uri = new Uri(conexao);
        var credenciais = uri.UserInfo.Split(':', 2);
        var parametros = uri.Query.TrimStart('?')
            .Split('&', StringSplitOptions.RemoveEmptyEntries)
            .Select(p => p.Split('=', 2))
            .ToDictionary(p => Uri.UnescapeDataString(p[0]).ToLowerInvariant(),
                          p => p.Length > 1 ? Uri.UnescapeDataString(p[1]) : "");

        static string Valor(string texto) =>
            texto.IndexOfAny(new[] { ';', '=', '\'', '"' }) >= 0
                ? "'" + texto.Replace("'", "''") + "'"
                : texto;

        var partes = new List<string>
        {
            "Host=" + Valor(uri.Host),
            "Port=" + (uri.Port > 0 ? uri.Port : 5432),
            "Database=" + Valor(Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/'))),
            "Username=" + Valor(Uri.UnescapeDataString(credenciais[0]))
        };

        if (credenciais.Length > 1)
        {
            partes.Add("Password=" + Valor(Uri.UnescapeDataString(credenciais[1])));
        }

        // Serviços na nuvem exigem conexão criptografada.
        var ssl = parametros.TryGetValue("sslmode", out var modo) ? modo : "require";
        partes.Add("SSL Mode=" + (ssl.ToLowerInvariant() switch
        {
            "disable" => "Disable",
            "allow" => "Allow",
            "prefer" => "Prefer",
            "verify-ca" => "VerifyCA",
            "verify-full" => "VerifyFull",
            _ => "Require"
        }));

        return string.Join(';', partes);
    }

    // Limites do pool de conexões: evita esgotar o banco (Neon) e não deixa
    // consultas presas indefinidamente. Valores já informados são mantidos.
    public static string AjustarConexao(string conexao)
    {
        var padroes = new (string Chave, string Valor)[]
        {
            ("Maximum Pool Size", "20"),
            ("Timeout", "20"),
            ("Command Timeout", "30"),
            ("Keepalive", "30"),
            ("Connection Idle Lifetime", "120"),
            ("Application Name", "ARENA")
        };

        var existentes = conexao
            .Split(';', StringSplitOptions.RemoveEmptyEntries)
            .Select(p => p.Split('=', 2)[0].Trim().Replace(" ", "").ToLowerInvariant())
            .ToHashSet();

        foreach (var (chave, valor) in padroes)
        {
            if (!existentes.Contains(chave.Replace(" ", "").ToLowerInvariant()))
            {
                conexao = conexao.TrimEnd(';') + ";" + chave + "=" + valor;
            }
        }

        return conexao;
    }

    // Sem cabeçalho Origin (ex.: ferramentas locais) ou origem conhecida.
    public static bool OrigemPermitida(string origem) =>
        origem.Length == 0 || OrigensPermitidas.Contains(origem.TrimEnd('/'));

    public static readonly string[] Posicoes =
    {
        "TOP", "JGL", "MID", "AD", "SUP"
    };

    public static int UsuarioId(HttpContext context)
    {
        return int.TryParse(
            context.User.FindFirstValue(ClaimTypes.NameIdentifier),
            out var id
        ) ? id : 0;
    }

    public static IResult Erro(string mensagem, int status = 400)
    {
        return Results.Json(new { mensagem }, statusCode: status);
    }

    // null = requisição de escrita válida.
    public static IResult? ValidarEscrita(HttpContext context)
    {
        if (UsuarioId(context) <= 0)
        {
            return Results.Unauthorized();
        }

        var origem = context.Request.Headers.Origin.ToString();

        if (
            context.Request.Headers["X-Arena-Request"] != "1" ||
            !OrigemPermitida(origem)
        )
        {
            return Erro("Requisição inválida.", 403);
        }

        return null;
    }

    // Como ComProtecaoDeEscrita, mas sem exigir login (ex.: chat de
    // suporte de visitantes): escritas só precisam do cabeçalho e da origem.
    public static TBuilder ComProtecaoAnonima<TBuilder>(this TBuilder builder)
        where TBuilder : IEndpointConventionBuilder
    {
        builder.AddEndpointFilter(async (contexto, proximo) =>
        {
            var http = contexto.HttpContext;
            http.Response.Headers.CacheControl = "no-store";

            if (!HttpMethods.IsGet(http.Request.Method) &&
                (http.Request.Headers["X-Arena-Request"] != "1" ||
                 !OrigemPermitida(http.Request.Headers.Origin.ToString())))
            {
                return Erro("Requisição inválida.", 403);
            }

            return await proximo(contexto);
        });

        return builder;
    }

    // Filtro para grupos/rotas: GET passa direto; demais métodos exigem
    // sessão, X-Arena-Request e origem permitida.
    public static TBuilder ComProtecaoDeEscrita<TBuilder>(this TBuilder builder)
        where TBuilder : IEndpointConventionBuilder
    {
        builder.AddEndpointFilter(async (contexto, proximo) =>
        {
            var http = contexto.HttpContext;
            http.Response.Headers.CacheControl = "no-store";

            if (!HttpMethods.IsGet(http.Request.Method))
            {
                var invalida = ValidarEscrita(http);

                if (invalida is not null)
                {
                    return invalida;
                }
            }

            return await proximo(contexto);
        });

        return builder;
    }

    // Filtro para grupos/rotas restritos a administradores.
    public static TBuilder ApenasAdministradores<TBuilder>(this TBuilder builder)
        where TBuilder : IEndpointConventionBuilder
    {
        builder.AddEndpointFilter(async (contexto, proximo) =>
        {
            var http = contexto.HttpContext;
            var banco = http.RequestServices.GetRequiredService<NpgsqlDataSource>();

            if (!await EhAdministrador(banco, UsuarioId(http), http.RequestAborted))
            {
                return Erro("Área restrita a administradores.", 403);
            }

            var resultado = await proximo(contexto);
            await Seguranca.Auditar(http, resultado);
            return resultado;
        });

        return builder;
    }

    // Texto curto para URL: "Título com Acentos!" -> "titulo-com-acentos".
    public static string Slug(string texto)
    {
        var normalizado = texto.Trim().ToLowerInvariant().Normalize(System.Text.NormalizationForm.FormD);
        var saida = new System.Text.StringBuilder();

        foreach (var c in normalizado)
        {
            if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.NonSpacingMark)
                continue;

            if (char.IsAsciiLetterOrDigit(c)) saida.Append(c);
            else if (saida.Length > 0 && saida[^1] != '-') saida.Append('-');
        }

        var slug = saida.ToString().Trim('-');
        return slug.Length > 100 ? slug[..100].Trim('-') : slug;
    }

    // Aceita somente links http(s) absolutos (capas, vídeos).
    public static string? UrlSegura(string? url)
    {
        url = url?.Trim();
        if (string.IsNullOrEmpty(url)) return null;

        return url.Length <= 500 &&
               Uri.TryCreate(url, UriKind.Absolute, out var uri) &&
               (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp)
            ? uri.ToString()
            : null;
    }

    public static NpgsqlCommand Comando(
        NpgsqlConnection conexao,
        NpgsqlTransaction? transacao,
        string sql,
        params object[] valores)
    {
        var comando = new NpgsqlCommand(sql, conexao, transacao);

        foreach (var valor in valores)
        {
            comando.Parameters.AddWithValue(valor);
        }

        return comando;
    }

    public static NpgsqlCommand Comando(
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

    public static async Task<bool> EhAdministrador(
        NpgsqlDataSource banco,
        int usuarioId,
        CancellationToken ct)
    {
        if (usuarioId <= 0) return false;

        await using var comando = Comando(
            banco,
            """
            SELECT administrador
            FROM public.usuarios
            WHERE id = $1 AND desativado = FALSE
            """,
            usuarioId
        );

        return await comando.ExecuteScalarAsync(ct) is true;
    }

    // Organizador do campeonato ou administrador da plataforma.
    // null = campeonato inexistente.
    public static async Task<bool?> PodeGerenciarCampeonato(
        NpgsqlDataSource banco,
        int campeonatoId,
        int usuarioId,
        CancellationToken ct)
    {
        await using var comando = Comando(
            banco,
            """
            SELECT
                EXISTS (
                    SELECT 1
                    FROM public.campeonato_organizadores o
                    WHERE o.campeonato_id = c.id AND o.usuario_id = $2
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.usuarios u
                    WHERE u.id = $2
                      AND u.administrador = TRUE
                      AND u.desativado = FALSE
                )
            FROM public.campeonatos c
            WHERE c.id = $1
            """,
            campeonatoId,
            usuarioId
        );

        var resultado = await comando.ExecuteScalarAsync(ct);

        return resultado is bool permitido ? permitido : null;
    }

    // Mesmas regras de senha do cadastro (Program.cs).
    public static List<string> ValidarSenha(string senha)
    {
        var erros = new List<string>();

        if (senha.Length < 12 || senha.Length > 15)
            erros.Add("A senha deve ter entre 12 e 15 caracteres.");

        if (!senha.Any(char.IsUpper))
            erros.Add("A senha deve conter pelo menos uma letra maiúscula.");

        if (!senha.Any(char.IsDigit))
            erros.Add("A senha deve conter pelo menos um número.");

        if (!senha.Any(c => char.IsPunctuation(c) || char.IsSymbol(c)))
            erros.Add("A senha deve conter pelo menos um caractere especial.");

        if (senha.Any(char.IsWhiteSpace))
            erros.Add("A senha não pode conter espaços, tabulações ou quebras de linha.");

        return erros;
    }
}
