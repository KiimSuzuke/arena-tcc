using Microsoft.AspNetCore.RateLimiting;
using Arena.Api.Models;
using Npgsql;
using Microsoft.AspNetCore.Identity;
using System.Net.Mail;
using System.Data.Common;
using System.Linq;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using System.Security.Claims;
using System.Threading.RateLimiting;
using System.Buffers.Binary;
using Microsoft.AspNetCore.Http.Features;
using NpgsqlTypes;
using Arena.Api;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

// Origens aceitas: frontend local + endereços publicados (Arena:Origens).
ArenaHttp.Configurar(builder.Configuration);

// Permite que o frontend local acesse a API.
builder.Services.AddCors(options =>
{
    options.AddPolicy("FrontendLocal", policy =>
    {
        policy
            .WithOrigins(ArenaHttp.OrigensPermitidas)
            .AllowAnyHeader()
            .WithMethods("GET", "POST")
            .AllowCredentials();
    });
});

// Busca a configuração salva no user-secrets.
var connectionString =
    builder.Configuration.GetConnectionString("Arena")
    ?? throw new InvalidOperationException(
        "A conexão 'Arena' não foi configurada."
    );

// Diagnóstico da conexão no log, sem expor a senha.
{
    var partes = ArenaHttp.NormalizarConexao(connectionString)
        .Split(';', StringSplitOptions.RemoveEmptyEntries)
        .Select(p => p.Split('=', 2))
        .Where(p => p.Length == 2)
        .ToDictionary(p => p[0].Trim().ToLowerInvariant(), p => p[1].Trim());

    partes.TryGetValue("password", out var senhaDiagnostico);
    senhaDiagnostico ??= "";

    Console.WriteLine(
        "[ARENA] Conexão: host={0}; banco={1}; usuário={2}; senha com {3} caracteres{4}; formato de origem={5}",
        partes.GetValueOrDefault("host", "?"),
        partes.GetValueOrDefault("database", "?"),
        partes.GetValueOrDefault("username", "?"),
        senhaDiagnostico.Length,
        senhaDiagnostico.StartsWith("npg_") ? " (prefixo npg_)" : senhaDiagnostico.Contains('*') ? " (CONTÉM ASTERISCOS)" : "",
        connectionString.Contains("://") ? "URL" : "chave=valor"
    );
}

// Registra a fonte de conexões com o PostgreSQL.
// Aceita também a URL postgresql:// fornecida por serviços na nuvem.
builder.Services.AddSingleton<NpgsqlDataSource>(_ =>
    NpgsqlDataSource.Create(ArenaHttp.AjustarConexao(ArenaHttp.NormalizarConexao(connectionString)))
);

// Publicado: chaves do cookie de sessão no banco (sobrevivem a reinícios).
if (builder.Configuration.GetValue<bool>("Arena:ChavesNoBanco"))
{
    builder.Services.AddDataProtection().SetApplicationName("ARENA");

    builder.Services.AddSingleton<IConfigureOptions<KeyManagementOptions>>(servicos =>
        new ConfigureOptions<KeyManagementOptions>(opcoes =>
            opcoes.XmlRepository = new RepositorioChavesBanco(
                servicos.GetRequiredService<NpgsqlDataSource>()
            )
        )
    );
}

// Configura respostas padronizadas para erros.
builder.Services.AddProblemDetails();

// Catálogo de campeões (Data Dragon), usado em EstatisticasEndpoints.
// Singleton: mantém o cache de 12h e o HttpClient compartilhados.
builder.Services.AddSingleton<CatalogoCampeoes>();

// Sincroniza o catálogo de campeões do Data Dragon com o PostgreSQL.
builder.Services.AddSingleton<SincronizadorCampeoes>();
builder.Services.AddSingleton<ConjuntoTft>();

// Envio de e-mails (Brevo/Resend por HTTPS ou SMTP). Ver EnviadorEmail.cs.
builder.Services.AddSingleton<EnviadorEmail>();

// Verificação automática das lives (Twitch/YouTube) a cada 2 minutos.
builder.Services.AddSingleton<VerificadorLives>();
builder.Services.AddHostedService(servicos => servicos.GetRequiredService<VerificadorLives>());

// Chat de suporte: canal em tempo real e assistente (ver SuporteEndpoints.cs).
builder.Services.AddSingleton<SuporteCanal>();
builder.Services.AddSingleton<CanalLobby>();
builder.Services.AddSingleton<AssistenteSuporte>();

// Limpeza diária de dados temporários vencidos (ver BancoEndpoints.cs).
builder.Services.AddHostedService<ManutencaoBanco>();

// Foto horária do ranking (histórico do Score e setas ▲▼).
builder.Services.AddHostedService<FotoRanking>();

builder.Services.AddScoped<
    IPasswordHasher<CriarUsuarioRequest>,
    PasswordHasher<CriarUsuarioRequest>
>();

builder.Services
    .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Events.OnSigningIn = ContaEndpoints.PrepararCookie;
        options.Events.OnValidatePrincipal = ContaEndpoints.ValidarCookie;

        options.Cookie.Name = "Arena.Sessao";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;

        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
            ? CookieSecurePolicy.SameAsRequest
            : CookieSecurePolicy.Always;

        options.ExpireTimeSpan = TimeSpan.FromHours(2);
        options.SlidingExpiration = false;

        options.Events.OnRedirectToLogin = context =>
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };

        options.Events.OnRedirectToAccessDenied = context =>
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    });

builder.Services.AddAuthorization();

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

    // Tentativas de login por minuto e por IP (10; os testes usam mais).
    var limiteLogin = Math.Max(1, builder.Configuration.GetValue("Arena:LimiteLoginPorMinuto", 10));

    options.AddPolicy("login", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey:
                context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = limiteLogin,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }
        )
    );
});

builder.Services.AdicionarLimiteContato();

// Criação de salas de Draft rápido (sem conta): limite por IP.
builder.Services.Configure<RateLimiterOptions>(options =>
{
    // Busca global: generosa, mas impede varreduras automáticas.
    options.AddPolicy("busca", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 90,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));

    // Exportação dos dados da conta: consulta pesada, poucas vezes por pessoa.
    options.AddPolicy("exportacao", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 6,
                Window = TimeSpan.FromMinutes(10),
                QueueLimit = 0,
                AutoReplenishment = true
            }));

    // Chat de suporte: mensagens/ações e criação de conversas por IP.
    // Erros enviados pelo navegador: evita que uma página em loop encha o banco.
    options.AddPolicy("erros", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 15,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));

    // ARENA Lobby: mensagens por pessoa (ou IP) e sinalização das chamadas.
    options.AddPolicy("lobby", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
                ?? context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 30,
                Window = TimeSpan.FromSeconds(10),
                QueueLimit = 0,
                AutoReplenishment = true
            }));

    options.AddPolicy("lobby-sinal", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
                ?? context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 600,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));

    options.AddPolicy("suporte", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 40,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));

    options.AddPolicy("suporte-novo", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 8,
                Window = TimeSpan.FromMinutes(10),
                QueueLimit = 0,
                AutoReplenishment = true
            }));

    options.AddPolicy("salas", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "local",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 20,
                Window = TimeSpan.FromMinutes(10),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
});

// Publicado atrás de um proxy (Render, Azure...): usa o IP real do visitante
// no limite de tentativas de login e reconhece o HTTPS do proxy.
var atrasDeProxy = !builder.Environment.IsDevelopment();

if (atrasDeProxy)
{
    builder.Services.Configure<ForwardedHeadersOptions>(options =>
    {
        options.ForwardedHeaders =
            ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();
    });
}

// Não anuncia o servidor web nas respostas.
builder.WebHost.ConfigureKestrel(opcoes => opcoes.AddServerHeader = false);

var app = builder.Build();

// Diagnóstico do envio de e-mails no log (sem mostrar a chave).
{
    var email = app.Services.GetRequiredService<EnviadorEmail>();
    Console.WriteLine(
        "[ARENA] E-mail: {0}; provedor={1}; atendimento={2}",
        email.Configurado ? "ativo" : "DESLIGADO (faltam Email__ChaveApi e Email__Remetente)",
        email.Provedor.Length > 0 ? email.Provedor : "nenhum",
        email.Atendimento ?? "não definido");
}

if (atrasDeProxy)
{
    app.UseForwardedHeaders();
}

app.UseExceptionHandler();

if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
}

// Site publicado: o React compilado fica em wwwroot e é servido pelo próprio
// backend, no mesmo endereço da API (sem CORS e com o cookie de sessão).
var pastaSite = Path.Combine(app.Environment.ContentRootPath, "wwwroot");
var servirSite = File.Exists(Path.Combine(pastaSite, "index.html"));

app.UsarCabecalhos(comPoliticaDeConteudo: servirSite);

if (servirSite)
{
    // Sem UseDefaultFiles: "/" também passa pelo MapFallback (prévia social).

    // Arquivos com hash no nome (/assets/...) nunca mudam: cache longo.
    // O resto (index.html, manifest, ícones) é sempre revalidado.
    var tiposArquivo = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
    tiposArquivo.Mappings[".webmanifest"] = "application/manifest+json";

    app.UseStaticFiles(new StaticFileOptions
    {
        ContentTypeProvider = tiposArquivo,
        OnPrepareResponse = arquivo =>
        {
            arquivo.Context.Response.Headers.CacheControl =
                arquivo.Context.Request.Path.StartsWithSegments("/assets")
                    ? "public, max-age=31536000, immutable"
                    : "no-cache";
        }
    });
}

app.UseCors("FrontendLocal");
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.Use(async (context, next) =>
{
    var caminho = context.Request.Path.Value?
        .TrimEnd('/')
        .ToLowerInvariant();

    var loginOuCadastro =
        caminho == "/api/login" ||
        caminho == "/api/usuarios";

    if (
        HttpMethods.IsPost(context.Request.Method) &&
        loginOuCadastro &&
        context.User.Identity?.IsAuthenticated == true
    )
    {
        context.Response.StatusCode = StatusCodes.Status409Conflict;

        await context.Response.WriteAsJsonAsync(new
        {
            mensagem = "Saia da conta atual antes de entrar em outra ou criar uma conta."
        });

        return;
    }

    await next(context);
});

// Rotas centrais (campeonatos, contas, sessão e equipes): Endpoints/NucleoEndpoints.cs.
app.MapearNucleo();
app.MapCandidaturasEndpoints();

app.MapearContato();
app.MapearInscricoes();
app.MapearInformacoesTorneio();
app.MapearClassificacao();
app.MapearTabelaClassificacao();
app.MapearConfrontos();
app.MapearConta();
app.MapearInicio();
app.MapearEstatisticas();

// Módulos adicionados na evolução do ARENA (campeões, Draft e gestão).
app.MapearCampeoes();
app.MapearSeries();
app.MapearDraft();
app.MapearGestaoCampeonatos();
app.MapearGestaoEquipes();
app.MapearJogadores();
app.MapearAdministracao();
app.MapearRecuperacaoSenha();
app.MapearPlataforma();
app.MapearLoginExterno();
app.MapearAtendimento();
app.MapearBlog();
app.MapearTransmissoes();
app.MapearAcademia();
app.MapearAnalise();
app.MapearCoach();
app.MapearPlayoffs();
app.MapearSalasDraft();
app.MapearScore();
app.MapearSeguranca();
app.MapearBanco();
app.MapearSuporte();
app.MapearLobby();
app.MapearAplicativo();
app.MapearElite();
app.MapearDiagnostico();
app.MapearLolDados();
app.MapearTft();

// Baixa o conjunto do TFT logo depois de subir (a primeira visita não espera).
app.Lifetime.ApplicationStarted.Register(() => _ = Task.Run(async () =>
{
    try
    {
        await Task.Delay(TimeSpan.FromSeconds(20), app.Lifetime.ApplicationStopping);
        await app.Services.GetRequiredService<ConjuntoTft>().Obter(app.Lifetime.ApplicationStopping);
    }
    catch (OperationCanceledException)
    {
        // Aplicação encerrando.
    }
}));

if (servirSite)
{
    // Rotas do React (/drafts/1, /campeoes...) devolvem o index.html;
    // caminhos /api inexistentes continuam respondendo 404.
    app.MapFallback(async context =>
    {
        if (context.Request.Path.StartsWithSegments("/api"))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }

        context.Response.ContentType = "text/html; charset=utf-8";
        context.Response.Headers.CacheControl = "no-cache";

        // Título e descrição certos quando o link é compartilhado
        // (WhatsApp, Discord, X…), que não executam o JavaScript do site.
        var banco = context.RequestServices.GetRequiredService<NpgsqlDataSource>();
        await PreviaSocial.Enviar(context, Path.Combine(pastaSite, "index.html"), banco);
    });
}

// Migrações, demonstração e administrador (somente quando configurado).
await MigradorBanco.Preparar(app);

app.Run();