using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

// Runas, itens e feitiços de invocador do Data Dragon (pt_BR), na mesma
// versão do catálogo de campeões. Cache de 12 horas por versão.
public static partial class LolDadosEndpoints
{
    private static readonly HttpClient Cliente = new() { Timeout = TimeSpan.FromSeconds(20) };

    private static readonly ConcurrentDictionary<string, (DateTimeOffset Expira, string Json)> Cache = new();

    [GeneratedRegex("<[^>]+>")]
    private static partial Regex TagHtml();

    // Fragmentos de status (não fazem parte do runesReforged.json).
    // Três linhas, como no cliente: ofensa, flex e defesa.
    public static readonly object[] Fragmentos =
    {
        new
        {
            linha = 1,
            opcoes = new[]
            {
                new { id = 5008, nome = "Força Adaptativa", icone = "perk-images/StatMods/StatModsAdaptiveForceIcon.png" },
                new { id = 5005, nome = "Velocidade de Ataque", icone = "perk-images/StatMods/StatModsAttackSpeedIcon.png" },
                new { id = 5007, nome = "Aceleração de Habilidade", icone = "perk-images/StatMods/StatModsCDRScalingIcon.png" }
            }
        },
        new
        {
            linha = 2,
            opcoes = new[]
            {
                new { id = 5008, nome = "Força Adaptativa", icone = "perk-images/StatMods/StatModsAdaptiveForceIcon.png" },
                new { id = 5010, nome = "Velocidade de Movimento", icone = "perk-images/StatMods/StatModsMovementSpeedIcon.png" },
                new { id = 5001, nome = "Vida Progressiva", icone = "perk-images/StatMods/StatModsHealthScalingIcon.png" }
            }
        },
        new
        {
            linha = 3,
            opcoes = new[]
            {
                new { id = 5011, nome = "Vida", icone = "perk-images/StatMods/StatModsHealthPlusIcon.png" },
                new { id = 5013, nome = "Tenacidade e Resistência a Lentidão", icone = "perk-images/StatMods/StatModsTenacityIcon.png" },
                new { id = 5001, nome = "Vida Progressiva", icone = "perk-images/StatMods/StatModsHealthScalingIcon.png" }
            }
        }
    };

    public static void MapearLolDados(this WebApplication app)
    {
        app.MapGet("/api/lol/runas", Runas);
        app.MapGet("/api/lol/itens", Itens);
        app.MapGet("/api/lol/feiticos", Feiticos);
    }

    private static async Task<(string? Versao, IResult? Falha)> Versao(
        NpgsqlDataSource banco, SincronizadorCampeoes sincronizador, CancellationToken ct)
    {
        var falha = await CampeoesEndpoints.PrepararCatalogo(sincronizador, ct);
        if (falha is not null) return (null, falha);

        await using var comando = banco.CreateCommand("SELECT versao FROM public.lol_catalogo WHERE id = 1");
        return ((string?)await comando.ExecuteScalarAsync(ct), null);
    }

    private static async Task<IResult> Servir(
        string tipo,
        HttpContext context,
        NpgsqlDataSource banco,
        SincronizadorCampeoes sincronizador,
        Func<string, Task<object>> montar,
        CancellationToken ct)
    {
        var (versao, falha) = await Versao(banco, sincronizador, ct);
        if (falha is not null) return falha;

        context.Response.Headers.CacheControl = "public, max-age=3600";

        var chave = tipo + "/" + versao;

        if (Cache.TryGetValue(chave, out var guardado) && guardado.Expira > DateTimeOffset.UtcNow)
            return Results.Text(guardado.Json, "application/json");

        try
        {
            var json = JsonSerializer.Serialize(await montar(versao!), new JsonSerializerOptions(JsonSerializerDefaults.Web));
            Cache[chave] = (DateTimeOffset.UtcNow.AddHours(12), json);
            return Results.Text(json, "application/json");
        }
        catch (Exception ex) when ((ex is HttpRequestException or JsonException or KeyNotFoundException or TaskCanceledException) && !ct.IsCancellationRequested)
        {
            return ArenaHttp.Erro("O Data Dragon não respondeu. Tente novamente em instantes.", 503);
        }
    }

    private static async Task<JsonElement> Baixar(string url, CancellationToken ct) =>
        JsonDocument.Parse(await Cliente.GetStringAsync(url, ct)).RootElement.Clone();

    private static string Texto(string? html) =>
        System.Net.WebUtility.HtmlDecode(TagHtml().Replace((html ?? "").Replace("<br>", "\n"), "")).Trim();

    private static Task<IResult> Runas(HttpContext context, NpgsqlDataSource banco, SincronizadorCampeoes sincronizador, CancellationToken ct) =>
        Servir("runas", context, banco, sincronizador, async versao =>
        {
            var arvores = await Baixar($"https://ddragon.leagueoflegends.com/cdn/{versao}/data/pt_BR/runesReforged.json", ct);

            return new
            {
                versao,
                cdn = "https://ddragon.leagueoflegends.com/cdn/img/",
                arvores = arvores.EnumerateArray().Select(a => new
                {
                    id = a.GetProperty("id").GetInt32(),
                    chave = a.GetProperty("key").GetString(),
                    nome = a.GetProperty("name").GetString(),
                    icone = a.GetProperty("icon").GetString(),
                    linhas = a.GetProperty("slots").EnumerateArray().Select(l =>
                        l.GetProperty("runes").EnumerateArray().Select(r => new
                        {
                            id = r.GetProperty("id").GetInt32(),
                            nome = r.GetProperty("name").GetString(),
                            icone = r.GetProperty("icon").GetString(),
                            resumo = Texto(r.TryGetProperty("shortDesc", out var d) ? d.GetString() : "")
                        }).ToArray()).ToArray()
                }).ToArray(),
                fragmentos = Fragmentos
            };
        }, ct);

    private static Task<IResult> Itens(HttpContext context, NpgsqlDataSource banco, SincronizadorCampeoes sincronizador, CancellationToken ct) =>
        Servir("itens", context, banco, sincronizador, async versao =>
        {
            var dados = (await Baixar($"https://ddragon.leagueoflegends.com/cdn/{versao}/data/pt_BR/item.json", ct))
                .GetProperty("data");

            bool Verdadeiro(JsonElement e, string nome) =>
                e.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.True;

            var itens = dados.EnumerateObject()
                .Where(p => int.TryParse(p.Name, out var n) && n < 100_000)
                .Select(p => (Id: int.Parse(p.Name), Dados: p.Value))
                .Where(i =>
                    i.Dados.TryGetProperty("maps", out var mapas) && Verdadeiro(mapas, "11") &&
                    i.Dados.GetProperty("gold").TryGetProperty("purchasable", out var compravel) && compravel.ValueKind == JsonValueKind.True &&
                    !(i.Dados.TryGetProperty("inStore", out var loja) && loja.ValueKind == JsonValueKind.False) &&
                    !Verdadeiro(i.Dados, "hideFromAll") &&
                    !i.Dados.TryGetProperty("requiredChampion", out _) &&
                    !i.Dados.TryGetProperty("requiredAlly", out _))
                .GroupBy(i => i.Dados.GetProperty("name").GetString())
                .Select(g => g.OrderBy(i => i.Id).First())
                .Select(i =>
                {
                    var tags = i.Dados.TryGetProperty("tags", out var t)
                        ? t.EnumerateArray().Select(x => x.GetString()!).ToArray()
                        : Array.Empty<string>();
                    var custo = i.Dados.GetProperty("gold").GetProperty("total").GetInt32();
                    var melhora = i.Dados.TryGetProperty("into", out var into) && into.GetArrayLength() > 0;

                    return new
                    {
                        id = i.Id,
                        nome = i.Dados.GetProperty("name").GetString(),
                        resumo = i.Dados.TryGetProperty("plaintext", out var pt) ? pt.GetString() : "",
                        imagem = $"https://ddragon.leagueoflegends.com/cdn/{versao}/img/item/{i.Dados.GetProperty("image").GetProperty("full").GetString()}",
                        custo,
                        tags,
                        categoria = tags.Contains("Boots") ? "botas"
                            : tags.Contains("Consumable") || tags.Contains("Trinket") ? "consumivel"
                            : !melhora && custo >= 2000 ? "lendario"
                            : custo <= 500 && !melhora ? "inicial"
                            : "componente"
                    };
                })
                .OrderBy(i => i.categoria).ThenByDescending(i => i.custo)
                .ToArray();

            return new { versao, itens };
        }, ct);

    private static Task<IResult> Feiticos(HttpContext context, NpgsqlDataSource banco, SincronizadorCampeoes sincronizador, CancellationToken ct) =>
        Servir("feiticos", context, banco, sincronizador, async versao =>
        {
            var dados = (await Baixar($"https://ddragon.leagueoflegends.com/cdn/{versao}/data/pt_BR/summoner.json", ct))
                .GetProperty("data");

            var feiticos = dados.EnumerateObject()
                .Select(p => p.Value)
                .Where(f => f.GetProperty("modes").EnumerateArray().Any(m => m.GetString() == "CLASSIC"))
                .Select(f => new
                {
                    id = f.GetProperty("id").GetString(),
                    nome = f.GetProperty("name").GetString(),
                    resumo = Texto(f.GetProperty("description").GetString()),
                    recarga = f.TryGetProperty("cooldownBurn", out var cd) ? cd.GetString() : null,
                    imagem = $"https://ddragon.leagueoflegends.com/cdn/{versao}/img/spell/{f.GetProperty("image").GetProperty("full").GetString()}"
                })
                .OrderBy(f => f.nome)
                .ToArray();

            return new { versao, feiticos };
        }, ct);
}
