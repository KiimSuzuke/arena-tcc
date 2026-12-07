using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Arena.Api;

// Conversa com o provedor de IA configurado. Basta colar a chave em
// Suporte__ChaveIA: o provedor é reconhecido pelo formato da chave.
//   * Google Gemini (gratuito no Google AI Studio) — chave "AIza..."
//   * Groq (gratuito, compatível com OpenAI) — chave "gsk_..."
//   * OpenRouter (modelos gratuitos, compatível com OpenAI) — chave "sk-or-..."
//   * Anthropic (pago) — chave "sk-ant-..."
// Suporte__ProvedorIA, Suporte__ModeloIA e Suporte__UrlIA permitem forçar
// outro provedor, modelo ou endereço.
public static class ClienteIA
{
    public sealed record Turno(string Papel, string Texto); // Papel: "user" | "assistant"

    private static readonly HttpClient Cliente = new() { Timeout = TimeSpan.FromSeconds(30) };

    public static string Provedor(string chave, string? forcado, string? url)
    {
        if (!string.IsNullOrWhiteSpace(forcado)) return forcado.Trim().ToLowerInvariant();
        if (chave.StartsWith("AIza", StringComparison.Ordinal)) return "gemini";
        if (chave.StartsWith("gsk_", StringComparison.Ordinal)) return "groq";
        if (chave.StartsWith("sk-or-", StringComparison.Ordinal)) return "openrouter";
        if (chave.StartsWith("sk-ant-", StringComparison.Ordinal)) return "anthropic";
        if (url?.Contains("generativelanguage", StringComparison.OrdinalIgnoreCase) == true) return "gemini";
        if (url?.Contains("/chat/completions", StringComparison.OrdinalIgnoreCase) == true) return "openai";
        return "anthropic";
    }

    public static string NomeProvedor(string provedor) => provedor switch
    {
        "gemini" => "Google Gemini (gratuito)",
        "groq" => "Groq (gratuito)",
        "openrouter" => "OpenRouter",
        "openai" => "Compatível com OpenAI",
        _ => "Anthropic"
    };

    // Modelos padrão; o segundo é usado se o primeiro estiver sem cota (429)
    // ou não existir mais (404).
    public static string[] Modelos(string provedor, string? configurado)
    {
        if (!string.IsNullOrWhiteSpace(configurado))
            return configurado.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        return provedor switch
        {
            "gemini" => new[] { "gemini-3.5-flash", "gemini-3.1-flash-lite" },
            "groq" => new[] { "llama-3.3-70b-versatile", "llama-3.1-8b-instant" },
            // OpenRouter: escolha um modelo gratuito em Suporte__ModeloIA.
            "openrouter" => Array.Empty<string>(),
            "openai" => new[] { "gpt-4o-mini" },
            _ => new[] { "claude-haiku-5-5" }
        };
    }

    public static async Task<string> Gerar(
        string provedor, string chave, string modelo, string? url,
        string sistema, IReadOnlyList<Turno> conversa, CancellationToken ct)
    {
        using var pedido = provedor switch
        {
            "gemini" => PedidoGemini(chave, modelo, url, sistema, conversa),
            "groq" or "openrouter" or "openai" => PedidoOpenAI(provedor, chave, modelo, url, sistema, conversa),
            _ => PedidoAnthropic(chave, modelo, url, sistema, conversa)
        };

        using var resposta = await Cliente.SendAsync(pedido, ct);
        var texto = await resposta.Content.ReadAsStringAsync(ct);

        if (!resposta.IsSuccessStatusCode)
            throw new ErroIA((int)resposta.StatusCode, texto.Length > 300 ? texto[..300] : texto);

        using var doc = JsonDocument.Parse(texto);
        var raiz = doc.RootElement;

        return provedor switch
        {
            "gemini" => string.Concat(raiz.GetProperty("candidates")[0].GetProperty("content").GetProperty("parts")
                .EnumerateArray().Where(p => p.TryGetProperty("text", out _)).Select(p => p.GetProperty("text").GetString())),
            "groq" or "openrouter" or "openai" =>
                raiz.GetProperty("choices")[0].GetProperty("message").GetProperty("content").GetString() ?? "",
            _ => string.Concat(raiz.GetProperty("content").EnumerateArray()
                .Where(b => b.TryGetProperty("type", out var t) && t.GetString() == "text")
                .Select(b => b.GetProperty("text").GetString()))
        };
    }

    public sealed class ErroIA(int status, string detalhe) : Exception($"IA respondeu {status}: {detalhe}")
    {
        public int Status { get; } = status;
    }

    private static StringContent Json(object corpo) =>
        new(JsonSerializer.Serialize(corpo), Encoding.UTF8, "application/json");

    private static HttpRequestMessage PedidoGemini(
        string chave, string modelo, string? url, string sistema, IReadOnlyList<Turno> conversa)
    {
        var endereco = (url ?? "https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent")
            .Replace("{modelo}", Uri.EscapeDataString(modelo));

        var pedido = new HttpRequestMessage(HttpMethod.Post, endereco)
        {
            Content = Json(new
            {
                systemInstruction = new { parts = new[] { new { text = sistema } } },
                contents = conversa.Select(t => new
                {
                    role = t.Papel == "assistant" ? "model" : "user",
                    parts = new[] { new { text = t.Texto } }
                }),
                generationConfig = new { temperature = 0.4, maxOutputTokens = 900, responseMimeType = "application/json" }
            })
        };
        pedido.Headers.Add("x-goog-api-key", chave);
        return pedido;
    }

    private static HttpRequestMessage PedidoOpenAI(
        string provedor, string chave, string modelo, string? url, string sistema, IReadOnlyList<Turno> conversa)
    {
        var endereco = url ?? provedor switch
        {
            "groq" => "https://api.groq.com/openai/v1/chat/completions",
            "openrouter" => "https://openrouter.ai/api/v1/chat/completions",
            _ => "https://api.openai.com/v1/chat/completions"
        };

        var mensagens = new List<object> { new { role = "system", content = sistema } };
        mensagens.AddRange(conversa.Select(t => new { role = t.Papel, content = t.Texto }));

        var pedido = new HttpRequestMessage(HttpMethod.Post, endereco)
        {
            Content = Json(new
            {
                model = modelo,
                messages = mensagens,
                temperature = 0.4,
                max_tokens = 900,
                response_format = new { type = "json_object" }
            })
        };
        pedido.Headers.Authorization = new AuthenticationHeaderValue("Bearer", chave);
        if (provedor == "openrouter")
        {
            pedido.Headers.Add("HTTP-Referer", ArenaHttp.SitePrincipal);
            pedido.Headers.Add("X-Title", "ARENA");
        }
        return pedido;
    }

    private static HttpRequestMessage PedidoAnthropic(
        string chave, string modelo, string? url, string sistema, IReadOnlyList<Turno> conversa)
    {
        var pedido = new HttpRequestMessage(HttpMethod.Post, url ?? "https://api.anthropic.com/v1/messages")
        {
            Content = Json(new
            {
                model = modelo,
                max_tokens = 900,
                system = sistema,
                messages = conversa.Select(t => new { role = t.Papel, content = t.Texto })
            })
        };
        pedido.Headers.Add("x-api-key", chave);
        pedido.Headers.Add("anthropic-version", "2023-06-01");
        pedido.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return pedido;
    }
}
