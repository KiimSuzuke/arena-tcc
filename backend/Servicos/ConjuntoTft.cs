using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

// Conjunto (set) atual do Teamfight Tactics: campeões, traços e itens.
//
// * Fonte: CommunityDragon (https://raw.communitydragon.org), que publica os
//   dados do cliente do jogo em português a cada patch, sem chave de API.
// * O arquivo tem ~25 MB e traz todos os sets e modos; aqui fica só o set
//   padrão mais recente (mutador "TFTSetNN"), ou o configurado em
//   Tft:Mutador, já no formato usado pelo site (~200 KB).
// * O resultado fica no banco (public.tft_conjunto) e na memória. A fonte é
//   consultada no máximo a cada 12 horas; se ela cair, o último conjunto
//   salvo continua valendo.
public sealed partial class ConjuntoTft : IDisposable
{
    private const string UrlDados = "https://raw.communitydragon.org/latest/cdragon/tft/pt_br.json";
    private const string UrlArquivos = "https://raw.communitydragon.org/latest/game/";
    private static readonly TimeSpan IntervaloVerificacao = TimeSpan.FromHours(12);

    // Componentes básicos (a "receita" de todos os itens completos).
    private static readonly string[] Componentes =
    {
        "TFT_Item_BFSword", "TFT_Item_RecurveBow", "TFT_Item_NeedlesslyLargeRod",
        "TFT_Item_TearOfTheGoddess", "TFT_Item_ChainVest", "TFT_Item_NegatronCloak",
        "TFT_Item_GiantsBelt", "TFT_Item_SparringGloves", "TFT_Item_Spatula", "TFT_Item_FryingPan"
    };

    private static readonly CultureInfo Br = CultureInfo.GetCultureInfo("pt-BR");

    private readonly HttpClient cliente = new() { Timeout = TimeSpan.FromSeconds(90) };
    private readonly SemaphoreSlim trava = new(1, 1);
    private readonly NpgsqlDataSource banco;
    private readonly ILogger<ConjuntoTft> logger;
    private readonly string? mutadorFixo;

    private string? atual;
    private DateTimeOffset atualizadoEm = DateTimeOffset.MinValue;
    private DateTimeOffset ultimaTentativa = DateTimeOffset.MinValue;

    public ConjuntoTft(NpgsqlDataSource banco, ILogger<ConjuntoTft> logger, IConfiguration configuracao)
    {
        this.banco = banco;
        this.logger = logger;
        mutadorFixo = configuracao["Tft:Mutador"] is { Length: > 0 } m ? m.Trim() : null;
        cliente.DefaultRequestHeaders.UserAgent.ParseAdd("ARENA-TCC/1.0 (+https://arena-tcc.onrender.com)");
    }

    public void Dispose()
    {
        cliente.Dispose();
        trava.Dispose();
    }

    // JSON do conjunto atual, ou null se ainda não foi possível obter.
    public async Task<string?> Obter(CancellationToken ct)
    {
        if (atual is null)
        {
            await CarregarDoBanco(ct);
        }

        var vencido = DateTimeOffset.UtcNow - atualizadoEm > IntervaloVerificacao;
        var podeTentar = DateTimeOffset.UtcNow - ultimaTentativa > TimeSpan.FromMinutes(10);

        if (atual is null || (vencido && podeTentar))
        {
            if (atual is null)
            {
                await Atualizar(forcar: false, ct);
            }
            else
            {
                // Já há dados: atualiza em segundo plano, sem segurar a resposta.
                _ = Task.Run(() => Atualizar(forcar: false, CancellationToken.None), CancellationToken.None);
            }
        }

        return atual;
    }

    public async Task<bool> Atualizar(bool forcar, CancellationToken ct)
    {
        await trava.WaitAsync(ct);
        try
        {
            if (!forcar && atual is not null && DateTimeOffset.UtcNow - atualizadoEm < IntervaloVerificacao)
            {
                return true;
            }

            ultimaTentativa = DateTimeOffset.UtcNow;

            using var resposta = await cliente.GetAsync(UrlDados, HttpCompletionOption.ResponseHeadersRead, ct);
            resposta.EnsureSuccessStatusCode();
            await using var fluxo = await resposta.Content.ReadAsStreamAsync(ct);
            using var documento = await JsonDocument.ParseAsync(fluxo, cancellationToken: ct);

            var (mutador, json) = Processar(documento.RootElement, mutadorFixo);

            await using (var comando = ArenaHttp.Comando(
                banco,
                """
                INSERT INTO public.tft_conjunto (chave, mutador, dados, atualizado_em)
                VALUES ('atual', $1, $2, now())
                ON CONFLICT (chave) DO UPDATE
                SET mutador = EXCLUDED.mutador, dados = EXCLUDED.dados, atualizado_em = now()
                """,
                mutador, json))
            {
                await comando.ExecuteNonQueryAsync(ct);
            }

            atual = json;
            atualizadoEm = DateTimeOffset.UtcNow;
            logger.LogInformation("Conjunto do TFT atualizado: {Mutador} ({Tamanho} KB).", mutador, json.Length / 1024);
            return true;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException
            or InvalidOperationException or KeyNotFoundException or NpgsqlException)
        {
            logger.LogWarning("Não foi possível atualizar o conjunto do TFT: {Erro}", ex.Message);
            return false;
        }
        finally
        {
            trava.Release();
        }
    }

    private async Task CarregarDoBanco(CancellationToken ct)
    {
        try
        {
            await using var comando = ArenaHttp.Comando(
                banco, "SELECT dados, atualizado_em FROM public.tft_conjunto WHERE chave = 'atual'");
            await using var leitor = await comando.ExecuteReaderAsync(ct);
            if (await leitor.ReadAsync(ct))
            {
                atual = leitor.GetString(0);
                atualizadoEm = new DateTimeOffset(leitor.GetDateTime(1), TimeSpan.Zero);
            }
        }
        catch (NpgsqlException ex)
        {
            logger.LogWarning("Conjunto do TFT indisponível no banco: {Erro}", ex.Message);
        }
    }

    // -----------------------------------------------------------------------
    // Conversão do arquivo da CommunityDragon para o formato do site.
    // Público e estático para os testes.
    // -----------------------------------------------------------------------
    public static (string Mutador, string Json) Processar(JsonElement raiz, string? mutadorFixo = null)
    {
        JsonElement? escolhido = null;
        var maior = -1;

        foreach (var conjunto in raiz.GetProperty("setData").EnumerateArray())
        {
            var mutador = Texto(conjunto, "mutator");
            if (mutadorFixo is not null)
            {
                if (string.Equals(mutador, mutadorFixo, StringComparison.OrdinalIgnoreCase))
                {
                    escolhido = conjunto;
                    break;
                }
                continue;
            }

            var padrao = MutadorPadrao().Match(mutador);
            if (padrao.Success && int.Parse(padrao.Groups[1].Value, CultureInfo.InvariantCulture) > maior)
            {
                maior = int.Parse(padrao.Groups[1].Value, CultureInfo.InvariantCulture);
                escolhido = conjunto;
            }
        }

        if (escolhido is not JsonElement set)
        {
            throw new InvalidOperationException(mutadorFixo is null
                ? "Nenhum conjunto padrão do TFT encontrado."
                : $"Conjunto {mutadorFixo} não encontrado.");
        }

        var mutadorEscolhido = Texto(set, "mutator");
        var numero = set.TryGetProperty("number", out var n) && n.ValueKind == JsonValueKind.Number ? n.GetInt32() : 0;

        // Campeões jogáveis: custo 1 a 5 e com ao menos um traço.
        var campeoes = new JsonArray();
        var tracosUsados = new Dictionary<string, List<string>>(StringComparer.Ordinal);

        foreach (var c in set.GetProperty("champions").EnumerateArray())
        {
            var custo = c.TryGetProperty("cost", out var cc) && cc.ValueKind == JsonValueKind.Number ? cc.GetInt32() : 0;
            if (custo is < 1 or > 5) continue;
            if (!c.TryGetProperty("traits", out var tr) || tr.ValueKind != JsonValueKind.Array || tr.GetArrayLength() == 0) continue;

            var id = Texto(c, "apiName");
            var nome = Texto(c, "name");
            if (id.Length == 0 || nome.Length == 0) continue;

            var tracos = tr.EnumerateArray().Select(t => t.GetString() ?? "").Where(t => t.Length > 0).ToList();
            foreach (var t in tracos)
            {
                if (!tracosUsados.TryGetValue(t, out var lista)) tracosUsados[t] = lista = new List<string>();
                lista.Add(id);
            }

            JsonObject? habilidade = null;
            if (c.TryGetProperty("ability", out var ab) && ab.ValueKind == JsonValueKind.Object)
            {
                var variaveis = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                if (ab.TryGetProperty("variables", out var vs) && vs.ValueKind == JsonValueKind.Array)
                {
                    foreach (var v in vs.EnumerateArray())
                    {
                        var nomeVar = Texto(v, "name");
                        if (nomeVar.Length == 0 || !v.TryGetProperty("value", out var valores) || valores.ValueKind != JsonValueKind.Array) continue;
                        // Índices 1, 2 e 3 = valores com 1, 2 e 3 estrelas.
                        var estrelas = valores.EnumerateArray().Skip(1).Take(3)
                            .Select(x => x.ValueKind == JsonValueKind.Number ? x.GetDouble() : 0).ToList();
                        if (estrelas.Count == 0) continue;
                        variaveis[nomeVar] = string.Join("/", (estrelas.Distinct().Count() == 1 ? estrelas.Take(1) : estrelas).Select(Numero));
                    }
                }

                habilidade = new JsonObject
                {
                    ["nome"] = Texto(ab, "name"),
                    ["descricao"] = Formatar(Texto(ab, "desc"), variaveis)
                };
            }

            JsonObject? atributos = null;
            if (c.TryGetProperty("stats", out var st) && st.ValueKind == JsonValueKind.Object)
            {
                atributos = new JsonObject
                {
                    ["vida"] = Num(st, "hp"),
                    ["mana"] = Num(st, "mana"),
                    ["manaInicial"] = Num(st, "initialMana"),
                    ["dano"] = Num(st, "damage"),
                    ["velocidadeAtaque"] = Num(st, "attackSpeed"),
                    ["armadura"] = Num(st, "armor"),
                    ["resistenciaMagica"] = Num(st, "magicResist"),
                    ["alcance"] = Num(st, "range")
                };
            }

            campeoes.Add(new JsonObject
            {
                ["id"] = id,
                ["nome"] = nome,
                ["custo"] = custo,
                ["tracos"] = new JsonArray(tracos.Select(t => (JsonNode?)JsonValue.Create(t)).ToArray()),
                ["funcao"] = Texto(c, "role") is { Length: > 0 } f ? f : null,
                ["imagem"] = Arquivo(Texto(c, "tileIcon")),
                ["splash"] = Arquivo(Texto(c, "squareIcon")),
                ["habilidade"] = habilidade,
                ["atributos"] = atributos
            });
        }

        // Traços usados pelos campeões jogáveis.
        var nomesDosTracos = tracosUsados.Keys.ToHashSet(StringComparer.Ordinal);
        var tracosJson = new JsonArray();
        foreach (var t in set.GetProperty("traits").EnumerateArray())
        {
            var nome = Texto(t, "name");
            if (!tracosUsados.TryGetValue(nome, out var membros)) continue;
            tracosUsados.Remove(nome);

            var descricao = Texto(t, "desc");
            var linhas = Linha().Matches(descricao).Select(m => m.Groups[1].Value).ToList();
            var introducao = Linha().Replace(descricao, "");

            var niveis = new JsonArray();
            var i = 0;
            if (t.TryGetProperty("effects", out var efeitos) && efeitos.ValueKind == JsonValueKind.Array)
            {
                foreach (var e in efeitos.EnumerateArray())
                {
                    var minimo = e.TryGetProperty("minUnits", out var mn) && mn.ValueKind == JsonValueKind.Number ? mn.GetInt32() : 0;
                    var maximo = e.TryGetProperty("maxUnits", out var mx) && mx.ValueKind == JsonValueKind.Number ? Math.Min(mx.GetInt32(), 99) : minimo;
                    var estilo = e.TryGetProperty("style", out var es) && es.ValueKind == JsonValueKind.Number ? es.GetInt32() : 1;
                    if (minimo <= 0) continue;

                    var variaveis = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["MinUnits"] = minimo.ToString(CultureInfo.InvariantCulture),
                        ["MaxUnits"] = maximo.ToString(CultureInfo.InvariantCulture)
                    };
                    var numeros = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
                    if (e.TryGetProperty("variables", out var vs) && vs.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var v in vs.EnumerateObject())
                        {
                            if (v.Value.ValueKind == JsonValueKind.Number) numeros[v.Name] = v.Value.GetDouble();
                        }
                    }

                    var modelo = linhas.Count == 0 ? "" : linhas[Math.Min(i, linhas.Count - 1)];
                    var texto = Formatar(modelo, variaveis, numeros);
                    // Tira o "(2)" do começo: o número de unidades já vai em "minimo".
                    texto = Prefixo().Replace(texto, "").Trim();

                    niveis.Add(new JsonObject
                    {
                        ["minimo"] = minimo,
                        ["maximo"] = maximo,
                        ["estilo"] = estilo switch { 1 => "bronze", 3 => "prata", 4 => "unico", 5 => "ouro", 6 => "prisma", _ => "bronze" },
                        ["texto"] = texto
                    });
                    i++;
                }
            }

            var numerosGerais = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            if (t.TryGetProperty("effects", out var primeiros) && primeiros.ValueKind == JsonValueKind.Array && primeiros.GetArrayLength() > 0
                && primeiros[0].TryGetProperty("variables", out var pv) && pv.ValueKind == JsonValueKind.Object)
            {
                foreach (var v in pv.EnumerateObject())
                {
                    if (v.Value.ValueKind == JsonValueKind.Number) numerosGerais[v.Name] = v.Value.GetDouble();
                }
            }

            tracosJson.Add(new JsonObject
            {
                ["id"] = Texto(t, "apiName"),
                ["nome"] = nome,
                ["icone"] = Arquivo(Texto(t, "icon")),
                ["descricao"] = Formatar(introducao, new Dictionary<string, string>(), numerosGerais),
                ["niveis"] = niveis,
                ["campeoes"] = new JsonArray(membros.Select(m => (JsonNode?)JsonValue.Create(m)).ToArray())
            });
        }

        // Itens do set (lista "items" do próprio set). Alguns sets usam uma
        // família própria de componentes (ex.: DA_Component_BFSword); a
        // família segue o prefixo dos campeões.
        var itensDoSet = set.TryGetProperty("items", out var listaItens) && listaItens.ValueKind == JsonValueKind.Array
            ? listaItens.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x.Length > 0).ToHashSet(StringComparer.Ordinal)
            : null;
        var familiaPropria = campeoes.Any(c => (c?["id"]?.GetValue<string>() ?? "").StartsWith("DA_", StringComparison.Ordinal));
        var todos = raiz.GetProperty("items").EnumerateArray().ToList();

        bool NoSet(string id) => itensDoSet is null || itensDoSet.Contains(id);

        var idsComponentes = todos
            .Select(i => Texto(i, "apiName"))
            .Where(id => NoSet(id) && Componente().IsMatch(id)
                && (familiaPropria ? id.StartsWith("DA_", StringComparison.Ordinal) : id.StartsWith("TFT_Item_", StringComparison.Ordinal)))
            .ToHashSet(StringComparer.Ordinal);
        if (idsComponentes.Count == 0)
        {
            idsComponentes = Componentes.ToHashSet(StringComparer.Ordinal);
        }

        var componentes = new JsonArray();
        var porReceita = new Dictionary<string, (string Id, JsonObject Item)>(StringComparer.Ordinal);
        var vistos = new HashSet<string>(StringComparer.Ordinal);

        foreach (var item in todos)
        {
            var id = Texto(item, "apiName");
            var nome = Texto(item, "name");
            if (id.Length == 0 || nome.Length == 0 || !vistos.Add(id) || !NoSet(id)) continue;
            if (id.Contains("Corrupted", StringComparison.OrdinalIgnoreCase)) continue;

            var receita = item.TryGetProperty("composition", out var comp) && comp.ValueKind == JsonValueKind.Array
                ? comp.EnumerateArray().Select(x => x.GetString() ?? "").ToList()
                : new List<string>();

            var ehComponente = idsComponentes.Contains(id);
            var ehCompleto = receita.Count == 2 && receita.All(idsComponentes.Contains);
            if (!ehComponente && !ehCompleto) continue;

            var efeitos = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            if (item.TryGetProperty("effects", out var ef) && ef.ValueKind == JsonValueKind.Object)
            {
                foreach (var v in ef.EnumerateObject())
                {
                    if (v.Value.ValueKind == JsonValueKind.Number) efeitos[v.Name] = v.Value.GetDouble();
                }
            }

            var emblema = id.Contains("Emblem", StringComparison.OrdinalIgnoreCase);
            var tracoDoEmblema = emblema ? NomeDoEmblema().Match(nome) : null;
            var objeto = new JsonObject
            {
                ["id"] = id,
                ["nome"] = nome,
                ["descricao"] = Formatar(Texto(item, "desc"), new Dictionary<string, string>(), efeitos),
                ["imagem"] = Arquivo(Texto(item, "icon")),
                ["emblema"] = emblema,
                // Traço que o emblema concede (pelo nome: "Emblema de Caçador").
                ["traco"] = tracoDoEmblema is { Success: true } && nomesDosTracos.Contains(tracoDoEmblema.Groups[1].Value.Trim())
                    ? tracoDoEmblema.Groups[1].Value.Trim()
                    : null
            };

            if (ehComponente)
            {
                componentes.Add(objeto);
                continue;
            }

            if (objeto["descricao"]?.GetValue<string>() is { Length: 0 } && emblema && objeto["traco"] is not null)
            {
                objeto["descricao"] = $"O portador ganha o traço {objeto["traco"]!.GetValue<string>()}.";
            }

            objeto["receita"] = new JsonArray(receita.Select(r => (JsonNode?)JsonValue.Create(r)).ToArray());
            objeto["unico"] = item.TryGetProperty("unique", out var u) && u.ValueKind == JsonValueKind.True;

            // Um item por combinação de componentes (o de nome de API mais curto).
            var chave = string.Join("+", receita.OrderBy(r => r, StringComparer.Ordinal));
            if (!porReceita.TryGetValue(chave, out var atual) || id.Length < atual.Id.Length)
            {
                porReceita[chave] = (id, objeto);
            }
        }

        var completos = new JsonArray(porReceita.Values
            .OrderBy(v => v.Item["emblema"]!.GetValue<bool>())
            .ThenBy(v => v.Item["nome"]!.GetValue<string>(), StringComparer.Create(Br, true))
            .Select(v => (JsonNode?)v.Item)
            .ToArray());

        var resultado = new JsonObject
        {
            ["conjunto"] = new JsonObject
            {
                ["mutador"] = mutadorEscolhido,
                ["numero"] = numero,
                ["nome"] = numero > 0 ? $"Set {numero}" : mutadorEscolhido
            },
            ["atualizadoEm"] = DateTimeOffset.UtcNow.ToString("O"),
            ["campeoes"] = campeoes,
            ["tracos"] = tracosJson,
            ["itens"] = new JsonObject { ["componentes"] = componentes, ["completos"] = completos }
        };

        return (mutadorEscolhido, resultado.ToJsonString());
    }

    private static string Texto(JsonElement e, string nome) =>
        e.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    private static JsonNode? Num(JsonElement e, string nome) =>
        e.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.Number
            ? JsonValue.Create(Math.Round(v.GetDouble(), 2))
            : null;

    // "ASSETS/…/x.tex" → URL do PNG na CommunityDragon.
    public static string? Arquivo(string caminho)
    {
        if (caminho.Length == 0 || caminho.StartsWith('{') || caminho == "None") return null;
        var limpo = caminho.Replace('\\', '/').TrimStart('/').ToLowerInvariant();
        limpo = Regex.Replace(limpo, @"\.(tex|dds)$", ".png");
        return UrlArquivos + limpo;
    }

    private static string Numero(double valor)
    {
        var arredondado = Math.Abs(valor) >= 10 ? Math.Round(valor) : Math.Round(valor, 2);
        return arredondado.ToString("0.##", Br);
    }

    // Troca @Variavel@ (e @Variavel*100@) pelos valores conhecidos e limpa a
    // marcação do cliente do jogo. Valores desconhecidos viram "?".
    public static string Formatar(
        string texto,
        IReadOnlyDictionary<string, string> textos,
        IReadOnlyDictionary<string, double>? numeros = null)
    {
        if (string.IsNullOrWhiteSpace(texto)) return "";

        var s = texto.Replace("\r", "").Replace("\\n", "\n");
        s = Variavel().Replace(s, m =>
        {
            var nome = m.Groups[1].Value;
            var multiplicador = m.Groups[2].Success
                ? double.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture)
                : 1;

            if (numeros is not null && numeros.TryGetValue(nome, out var n)) return Numero(n * multiplicador);
            if (textos.TryGetValue(nome, out var t))
            {
                if (multiplicador == 1) return t;
                return string.Join("/", t.Split('/').Select(p =>
                    double.TryParse(p, NumberStyles.Float, Br, out var x) ? Numero(x * multiplicador) : p));
            }
            return "?";
        });

        s = Icone().Replace(s, "");
        s = Chaves().Replace(s, "");
        s = Quebra().Replace(s, "\n");
        s = Regra().Replace(s, "\n$1");
        s = Tag().Replace(s, "");
        s = s.Replace("&nbsp;", " ").Replace("&amp;", "&");

        var linhas = s.Split('\n').Select(l => Espacos().Replace(l, " ").Trim());
        var juntas = string.Join("\n", linhas);
        return VariasLinhas().Replace(juntas, "\n\n").Trim();
    }

    [GeneratedRegex(@"^(?:TFT_Item_|DA_Component_)(BFSword|RecurveBow|NeedlesslyLargeRod|TearOfTheGoddess|ChainVest|NegatronCloak|GiantsBelt|SparringGloves|Spatula|FryingPan)$")]
    private static partial Regex Componente();

    [GeneratedRegex(@"^Emblema d[eoa]s? (.+)$")]
    private static partial Regex NomeDoEmblema();

    [GeneratedRegex(@"^TFTSet(\d+)$")]
    private static partial Regex MutadorPadrao();

    [GeneratedRegex(@"<row>(.*?)</row>", RegexOptions.Singleline)]
    private static partial Regex Linha();

    [GeneratedRegex(@"^\(\d+\)\s*")]
    private static partial Regex Prefixo();

    [GeneratedRegex(@"@([A-Za-z0-9_{}.]+)(?:\*(\d+(?:\.\d+)?))?@")]
    private static partial Regex Variavel();

    [GeneratedRegex(@"%i:[A-Za-z0-9_]+%")]
    private static partial Regex Icone();

    [GeneratedRegex(@"\{\{[^}]*\}\}")]
    private static partial Regex Chaves();

    [GeneratedRegex(@"<br\s*/?>", RegexOptions.IgnoreCase)]
    private static partial Regex Quebra();

    [GeneratedRegex(@"<rules>(.*?)</rules>", RegexOptions.Singleline | RegexOptions.IgnoreCase)]
    private static partial Regex Regra();

    [GeneratedRegex(@"<[^>]+>")]
    private static partial Regex Tag();

    [GeneratedRegex(@"\n{3,}")]
    private static partial Regex VariasLinhas();

    [GeneratedRegex(@"[ \t]+")]
    private static partial Regex Espacos();
}
