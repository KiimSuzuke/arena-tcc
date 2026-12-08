using System.Text.Json;
using System.Threading.Channels;

namespace Arena.Api;

// Tempo real do ARENA Lobby (bate-papo):
// * cada pessoa conectada tem um ou mais canais de eventos (abas/aparelhos);
// * presença: online enquanto houver conexão; o status escolhido
//   (online, ausente, ocupado, invisivel) fica em memória;
// * salas de voz ("c<canal>" ou "d<direta>"): quem está dentro e o estado de
//   microfone, áudio, tela e câmera. Áudio e vídeo vão direto entre os
//   navegadores (WebRTC); aqui só passa a sinalização.
public sealed class CanalLobby
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public sealed record EstadoVoz(int UsuarioId, bool Mudo, bool Surdo, bool Tela, bool Camera, DateTimeOffset Entrou);

    private readonly object trava = new();
    private readonly Dictionary<int, List<Channel<string>>> ouvintes = new();
    private readonly Dictionary<int, string> status = new();
    private readonly Dictionary<string, Dictionary<int, EstadoVoz>> salas = new();

    private static Channel<string> NovoCanal() =>
        Channel.CreateBounded<string>(new BoundedChannelOptions(500)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true
        });

    // Conecta. Devolve o canal e se a pessoa acabou de ficar online.
    public (Channel<string> Canal, bool Chegou) Conectar(int usuarioId)
    {
        var canal = NovoCanal();
        lock (trava)
        {
            if (!ouvintes.TryGetValue(usuarioId, out var lista)) ouvintes[usuarioId] = lista = new();
            lista.Add(canal);
            return (canal, lista.Count == 1);
        }
    }

    // Desconecta. Devolve se a pessoa ficou offline e as salas de voz que ela
    // deixou (sem nenhuma conexão não dá para continuar numa chamada).
    public (bool Saiu, List<string> SalasDeixadas) Desconectar(int usuarioId, Channel<string> canal)
    {
        lock (trava)
        {
            canal.Writer.TryComplete();
            if (!ouvintes.TryGetValue(usuarioId, out var lista)) return (false, new());
            lista.Remove(canal);
            if (lista.Count > 0) return (false, new());

            ouvintes.Remove(usuarioId);
            var deixadas = new List<string>();
            foreach (var (sala, membros) in salas)
            {
                if (membros.Remove(usuarioId)) deixadas.Add(sala);
            }
            foreach (var sala in deixadas.Where(s => salas[s].Count == 0)) salas.Remove(sala);
            return (true, deixadas);
        }
    }

    public bool Conectado(int usuarioId)
    {
        lock (trava) return ouvintes.ContainsKey(usuarioId);
    }

    // Presença visível para os outros: "offline" quando desconectado ou invisível.
    public string Presenca(int usuarioId)
    {
        lock (trava)
        {
            if (!ouvintes.ContainsKey(usuarioId)) return "offline";
            var escolhido = status.GetValueOrDefault(usuarioId, "online");
            return escolhido == "invisivel" ? "offline" : escolhido;
        }
    }

    public string StatusEscolhido(int usuarioId)
    {
        lock (trava) return status.GetValueOrDefault(usuarioId, "online");
    }

    public void DefinirStatus(int usuarioId, string novo)
    {
        lock (trava) status[usuarioId] = novo;
    }

    public void Enviar(int usuarioId, object evento) => Enviar(new[] { usuarioId }, evento);

    public void Enviar(IEnumerable<int> usuarios, object evento)
    {
        var texto = JsonSerializer.Serialize(evento, Json);
        lock (trava)
        {
            foreach (var id in usuarios.Distinct())
            {
                if (!ouvintes.TryGetValue(id, out var lista)) continue;
                foreach (var canal in lista) canal.Writer.TryWrite(texto);
            }
        }
    }

    // ------------------------------------------------------------------
    // Salas de voz
    // ------------------------------------------------------------------
    public List<EstadoVoz> Entrar(string sala, int usuarioId, out List<string> salasAnteriores)
    {
        lock (trava)
        {
            // Uma chamada por vez: entrar numa sala tira a pessoa das outras.
            salasAnteriores = new List<string>();
            foreach (var (nome, membros) in salas)
            {
                if (nome != sala && membros.Remove(usuarioId)) salasAnteriores.Add(nome);
            }
            foreach (var vazia in salasAnteriores.Where(s => salas[s].Count == 0)) salas.Remove(vazia);

            if (!salas.TryGetValue(sala, out var participantes)) salas[sala] = participantes = new();
            participantes[usuarioId] = participantes.TryGetValue(usuarioId, out var atual)
                ? atual
                : new EstadoVoz(usuarioId, false, false, false, false, DateTimeOffset.UtcNow);
            return participantes.Values.ToList();
        }
    }

    public bool Sair(string sala, int usuarioId)
    {
        lock (trava)
        {
            if (!salas.TryGetValue(sala, out var participantes) || !participantes.Remove(usuarioId)) return false;
            if (participantes.Count == 0) salas.Remove(sala);
            return true;
        }
    }

    public EstadoVoz? Atualizar(string sala, int usuarioId, bool mudo, bool surdo, bool tela, bool camera)
    {
        lock (trava)
        {
            if (!salas.TryGetValue(sala, out var participantes) || !participantes.TryGetValue(usuarioId, out var atual))
                return null;
            var novo = atual with { Mudo = mudo, Surdo = surdo, Tela = tela, Camera = camera };
            participantes[usuarioId] = novo;
            return novo;
        }
    }

    public bool NaSala(string sala, int usuarioId)
    {
        lock (trava) return salas.TryGetValue(sala, out var p) && p.ContainsKey(usuarioId);
    }

    public List<EstadoVoz> Participantes(string sala)
    {
        lock (trava) return salas.TryGetValue(sala, out var p) ? p.Values.ToList() : new();
    }

    // Todas as salas com gente (para o estado inicial do cliente).
    public Dictionary<string, List<EstadoVoz>> Salas(Func<string, bool> filtro)
    {
        lock (trava)
        {
            return salas.Where(s => filtro(s.Key)).ToDictionary(s => s.Key, s => s.Value.Values.ToList());
        }
    }
}
