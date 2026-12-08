using System.Text.Json;

namespace Arena.Api;

// Versão mais nova dos aplicativos (publicada pelo GitHub Actions na versão
// "aplicativos" do repositório). O app Android compara com a sua e mostra
// "Atualizar" — a instalação é por cima, sem desinstalar.
public static class AplicativoEndpoints
{
    private const string Downloads = "https://github.com/KiimSuzuke/arena-tcc/releases/download/aplicativos";
    private static readonly HttpClient Cliente = CriarCliente();
    private static readonly SemaphoreSlim Trava = new(1, 1);
    private static readonly Dictionary<string, (DateTime Quando, int? Versao)> Cache = new();

    public static void MapearAplicativo(this WebApplication app)
    {
        app.MapGet("/api/aplicativo/android", VersaoAndroid);
    }

    private static HttpClient CriarCliente()
    {
        var cliente = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        cliente.DefaultRequestHeaders.UserAgent.ParseAdd("ARENA/1.0 (+https://arena-tcc.onrender.com)");
        return cliente;
    }

    // ?app=lobby: o app separado ARENA Lobby; sem parâmetro: o app ARENA.
    private static async Task<IResult> VersaoAndroid(string? app, HttpContext context, CancellationToken ct)
    {
        var lobby = string.Equals(app, "lobby", StringComparison.OrdinalIgnoreCase);
        var versao = await UltimaVersao(lobby ? "versao-lobby-android.json" : "versao-android.json", ct);
        context.Response.Headers.CacheControl = "public, max-age=600";
        return Results.Ok(new { versao, url = $"{Downloads}/{(lobby ? "ARENA-Lobby.apk" : "ARENA.apk")}" });
    }

    private static async Task<int?> UltimaVersao(string arquivo, CancellationToken ct)
    {
        if (Cache.TryGetValue(arquivo, out var guardado) && DateTime.UtcNow - guardado.Quando < TimeSpan.FromMinutes(10))
            return guardado.Versao;
        await Trava.WaitAsync(ct);
        try
        {
            if (Cache.TryGetValue(arquivo, out guardado) && DateTime.UtcNow - guardado.Quando < TimeSpan.FromMinutes(10))
                return guardado.Versao;
            int? versao = null;
            try
            {
                using var resposta = await Cliente.GetAsync($"{Downloads}/{arquivo}", ct);
                if (resposta.IsSuccessStatusCode)
                {
                    using var documento = JsonDocument.Parse(await resposta.Content.ReadAsStringAsync(ct));
                    if (documento.RootElement.TryGetProperty("versao", out var v) && v.TryGetInt32(out var n) && n > 0)
                        versao = n;
                }
            }
            catch (Exception erro) when (erro is HttpRequestException or TaskCanceledException or JsonException)
            {
                // GitHub fora do ar: tenta de novo em alguns minutos
            }
            // Sem resposta, guarda por menos tempo para tentar logo de novo.
            var anterior = Cache.TryGetValue(arquivo, out var velho) ? velho.Versao : null;
            Cache[arquivo] = (versao is null ? DateTime.UtcNow.AddMinutes(-8) : DateTime.UtcNow, versao ?? anterior);
            return Cache[arquivo].Versao;
        }
        finally
        {
            Trava.Release();
        }
    }
}
