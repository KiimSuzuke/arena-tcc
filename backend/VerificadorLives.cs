using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

// Verifica sozinho, a cada 2 minutos, se os canais cadastrados em
// Transmissões estão ao vivo. Ninguém precisa marcar "ao vivo".
//
//   Twitch:  decapi.me (serviço público que consulta a Twitch).
//   YouTube: página /live do canal (@canal ou UC...), lida no servidor.
//
// Um vídeo específico do YouTube (id de 11 caracteres) não é monitorado:
// fica como vídeo/reprise.
public sealed partial class VerificadorLives : BackgroundService
{
    private static readonly HttpClient Cliente = CriarCliente();

    private readonly NpgsqlDataSource banco;
    private readonly ILogger<VerificadorLives> logger;

    public VerificadorLives(NpgsqlDataSource banco, ILogger<VerificadorLives> logger)
    {
        this.banco = banco;
        this.logger = logger;
    }

    [GeneratedRegex("\"isLiveNow\"\\s*:\\s*true")]
    private static partial Regex AoVivoYoutube();

    [GeneratedRegex("<link rel=\"canonical\" href=\"https://www\\.youtube\\.com/watch\\?v=([A-Za-z0-9_-]{11})\"")]
    private static partial Regex VideoCanonico();

    [GeneratedRegex("<meta name=\"title\" content=\"([^\"]{1,200})\"")]
    private static partial Regex TituloMeta();

    private static HttpClient CriarCliente()
    {
        var cliente = new HttpClient(new HttpClientHandler { UseCookies = false }) { Timeout = TimeSpan.FromSeconds(12) };
        cliente.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (compatible; ARENA-lives/1.0)");
        cliente.DefaultRequestHeaders.AcceptLanguage.ParseAdd("pt-BR,pt;q=0.9");
        return cliente;
    }

    public sealed record Situacao(bool AoVivo, string? Titulo, string? Video);

    public static async Task<Situacao?> Consultar(string plataforma, string canal, CancellationToken ct)
    {
        try
        {
            if (plataforma == "twitch")
            {
                var uptime = (await Cliente.GetStringAsync($"https://decapi.me/twitch/uptime/{canal}", ct)).Trim();
                var aoVivo = uptime.Length > 0 &&
                             !uptime.Contains("offline", StringComparison.OrdinalIgnoreCase) &&
                             !uptime.Contains("not found", StringComparison.OrdinalIgnoreCase) &&
                             !uptime.Contains("error", StringComparison.OrdinalIgnoreCase);

                string? titulo = null;
                if (aoVivo)
                {
                    titulo = (await Cliente.GetStringAsync($"https://decapi.me/twitch/title/{canal}", ct)).Trim();
                    if (titulo.Length > 200) titulo = titulo[..200];
                }

                return new Situacao(aoVivo, titulo, null);
            }

            // YouTube: só canais (@handle ou UC...). Vídeo avulso não é monitorado.
            if (canal.Length == 11 && !canal.StartsWith('@')) return null;

            var caminho = canal.StartsWith('@') ? canal : "channel/" + canal;
            using var pedido = new HttpRequestMessage(HttpMethod.Get, $"https://www.youtube.com/{caminho}/live");
            pedido.Headers.Add("Cookie", "CONSENT=YES+1; SOCS=CAI");
            using var resposta = await Cliente.SendAsync(pedido, ct);
            var html = await resposta.Content.ReadAsStringAsync(ct);

            var ao = AoVivoYoutube().IsMatch(html);
            var video = VideoCanonico().Match(html);
            var titulo2 = TituloMeta().Match(html);

            return new Situacao(
                ao && video.Success,
                titulo2.Success ? System.Net.WebUtility.HtmlDecode(titulo2.Groups[1].Value) : null,
                video.Success ? video.Groups[1].Value : null);
        }
        catch (Exception ex) when ((ex is HttpRequestException or TaskCanceledException) && !ct.IsCancellationRequested)
        {
            return null; // Sem resposta agora: mantém o último estado conhecido.
        }
    }

    public async Task VerificarTodas(CancellationToken ct, int? somente = null)
    {
        var lista = new List<(int Id, string Plataforma, string Canal, string Status, int? Campeonato)>();

        await using (var ler = ArenaHttp.Comando(
            banco,
            """
            SELECT id, plataforma, canal, status, campeonato_id
            FROM public.transmissoes
            WHERE $1::int IS NULL OR id = $1::int
            ORDER BY verificado_em NULLS FIRST
            LIMIT 60
            """,
            (object?)somente ?? DBNull.Value))
        {
            await using var leitor = await ler.ExecuteReaderAsync(ct);
            while (await leitor.ReadAsync(ct))
            {
                lista.Add((leitor.GetInt32(0), leitor.GetString(1), leitor.GetString(2), leitor.GetString(3),
                    leitor.IsDBNull(4) ? null : leitor.GetInt32(4)));
            }
        }

        foreach (var t in lista)
        {
            var situacao = await Consultar(t.Plataforma, t.Canal, ct);

            if (situacao is null)
            {
                await using var marcar = ArenaHttp.Comando(
                    banco, "UPDATE public.transmissoes SET verificado_em = NOW() WHERE id = $1", t.Id);
                await marcar.ExecuteNonQueryAsync(ct);
                continue;
            }

            await using (var salvar = ArenaHttp.Comando(
                banco,
                """
                UPDATE public.transmissoes
                SET status = CASE
                        WHEN $2 THEN 'ao_vivo'
                        WHEN inicio_previsto > NOW() THEN 'agendada'
                        ELSE 'encerrada' END,
                    ao_vivo_desde = CASE WHEN $2 THEN COALESCE(ao_vivo_desde, NOW()) END,
                    titulo_live = CASE WHEN $2 THEN $3::varchar ELSE titulo_live END,
                    video_live = CASE WHEN $2 THEN $4::varchar ELSE NULL END,
                    verificado_em = NOW()
                WHERE id = $1
                """,
                t.Id, situacao.AoVivo,
                (object?)situacao.Titulo ?? DBNull.Value,
                (object?)situacao.Video ?? DBNull.Value))
            {
                await salvar.ExecuteNonQueryAsync(ct);
            }

            // Entrou ao vivo agora: avisa quem participa do campeonato.
            if (situacao.AoVivo && t.Status != "ao_vivo" && t.Campeonato is int campeonato)
            {
                await using var avisar = ArenaHttp.Comando(
                    banco,
                    """
                    SELECT public.arena_notificar(d.usuario_id, 'transmissao', '🔴 Ao vivo: ' || t.titulo,
                           'A transmissão começou agora.', '/transmissoes')
                    FROM public.transmissoes t
                    JOIN (
                        SELECT o.usuario_id FROM public.campeonato_organizadores o WHERE o.campeonato_id = $2
                        UNION
                        SELECT i.usuario_id
                        FROM public.campeonato_inscricoes ci
                        JOIN public.equipe_integrantes i ON i.equipe_id = ci.equipe_id
                        WHERE ci.campeonato_id = $2
                    ) d ON TRUE
                    WHERE t.id = $1
                    """,
                    t.Id, campeonato);
                await avisar.ExecuteNonQueryAsync(ct);
            }
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Dá tempo para as migrações rodarem antes da primeira verificação.
        await Task.Delay(TimeSpan.FromSeconds(20), stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await VerificarTodas(stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Verificação de lives falhou: {Erro}", ex.Message);
            }

            await Task.Delay(TimeSpan.FromMinutes(2), stoppingToken);
        }
    }
}
