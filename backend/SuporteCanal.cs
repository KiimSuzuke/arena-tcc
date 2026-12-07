using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Http.Features;

namespace Arena.Api;

// Entrega em tempo real (Server-Sent Events) das mensagens do chat de
// suporte: cada conversa tem seus ouvintes, e o painel dos atendentes ouve
// todas. Fica em memória (o ARENA roda numa instância só).
public sealed class SuporteCanal
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly object trava = new();
    private readonly Dictionary<long, List<Channel<string>>> conversas = new();
    private readonly List<Channel<string>> atendentes = new();

    private static Channel<string> NovoCanal() =>
        Channel.CreateBounded<string>(new BoundedChannelOptions(200)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true
        });

    public Channel<string> OuvirConversa(long conversaId)
    {
        var canal = NovoCanal();
        lock (trava)
        {
            if (!conversas.TryGetValue(conversaId, out var lista))
            {
                conversas[conversaId] = lista = new List<Channel<string>>();
            }
            lista.Add(canal);
        }
        return canal;
    }

    public Channel<string> OuvirAtendentes()
    {
        var canal = NovoCanal();
        lock (trava) atendentes.Add(canal);
        return canal;
    }

    public void Sair(long? conversaId, Channel<string> canal)
    {
        lock (trava)
        {
            if (conversaId is long id && conversas.TryGetValue(id, out var lista))
            {
                lista.Remove(canal);
                if (lista.Count == 0) conversas.Remove(id);
            }
            atendentes.Remove(canal);
        }
        canal.Writer.TryComplete();
    }

    public bool ConversaConectada(long conversaId)
    {
        lock (trava) return conversas.ContainsKey(conversaId);
    }

    public int AtendentesConectados
    {
        get { lock (trava) return atendentes.Count; }
    }

    // Envia o evento para quem acompanha a conversa e para os atendentes.
    public void Publicar(long conversaId, object evento, bool paraAtendentes = true)
    {
        var texto = JsonSerializer.Serialize(evento, Json);
        lock (trava)
        {
            if (conversas.TryGetValue(conversaId, out var lista))
            {
                foreach (var canal in lista) canal.Writer.TryWrite(texto);
            }
            if (paraAtendentes)
            {
                foreach (var canal in atendentes) canal.Writer.TryWrite(texto);
            }
        }
    }

    // Mantém a resposta HTTP aberta enviando os eventos assim que chegam,
    // com um "pulso" a cada 20 s para a conexão não ser cortada.
    public static async Task Transmitir(HttpContext http, ChannelReader<string> leitor, CancellationToken ct)
    {
        http.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
        http.Response.Headers.CacheControl = "no-cache, no-transform";
        http.Response.Headers["X-Accel-Buffering"] = "no";
        http.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();

        await http.Response.WriteAsync(": conectado\n\n", ct);
        await http.Response.Body.FlushAsync(ct);

        Task<bool>? espera = null;

        try
        {
            while (!ct.IsCancellationRequested)
            {
                espera ??= leitor.WaitToReadAsync(ct).AsTask();
                var pulso = Task.Delay(TimeSpan.FromSeconds(20), ct);

                if (await Task.WhenAny(espera, pulso) == pulso)
                {
                    await http.Response.WriteAsync(": pulso\n\n", ct);
                    await http.Response.Body.FlushAsync(ct);
                    continue;
                }

                var temMais = await espera;
                espera = null;
                if (!temMais) break;

                while (leitor.TryRead(out var evento))
                {
                    await http.Response.WriteAsync("data: " + evento + "\n\n", ct);
                }
                await http.Response.Body.FlushAsync(ct);
            }
        }
        catch (OperationCanceledException)
        {
            // A pessoa fechou a página ou o chat.
        }
    }
}
