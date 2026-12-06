using System.Globalization;
using System.Text.Json;
using Npgsql;

namespace Arena.Api;

// Mantém public.lol_campeoes alinhada com o Riot Data Dragon.
//
// * Dados oficiais (id, chave, nome, título, classes, imagem, versão) vêm de
//   https://ddragon.leagueoflegends.com (sem chave de API).
// * O Data Dragon NÃO informa em quais posições cada campeão é jogado. Para
//   não fixar uma única rota por campeão, as posições automáticas vêm das taxas
//   de jogo por posição publicadas pela Meraki Analytics (dados públicos
//   derivados da API da Riot). Posições marcadas como 'manual' por um
//   administrador nunca são sobrescritas.
// * Se a fonte de posições estiver indisponível, o catálogo continua
//   funcionando: os campeões apenas ficam sem posição automática.
public sealed class SincronizadorCampeoes : IDisposable
{
    private const string UrlVersoes =
        "https://ddragon.leagueoflegends.com/api/versions.json";

    private const string UrlPosicoes =
        "https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/championrates.json";

    // Participação mínima de uma posição entre as partidas do campeão para
    // que ela seja considerada jogável (10%).
    private const double ParticipacaoMinima = 0.10;

    private static readonly TimeSpan IntervaloVerificacao = TimeSpan.FromHours(12);

    private readonly HttpClient cliente = new() { Timeout = TimeSpan.FromSeconds(20) };
    private readonly SemaphoreSlim trava = new(1, 1);
    private readonly NpgsqlDataSource banco;
    private readonly ILogger<SincronizadorCampeoes> logger;

    private DateTimeOffset ultimaVerificacao = DateTimeOffset.MinValue;

    public SincronizadorCampeoes(
        NpgsqlDataSource banco,
        ILogger<SincronizadorCampeoes> logger)
    {
        this.banco = banco;
        this.logger = logger;
    }

    public static string UrlImagem(string versao, string arquivo) =>
        $"https://ddragon.leagueoflegends.com/cdn/{versao}/img/champion/{arquivo}";

    // Garante que exista um catálogo. Atualiza no máximo a cada 12 horas.
    // Lança exceção somente quando não há nenhum catálogo salvo e a Riot está
    // inacessível.
    public async Task GarantirCatalogo(bool forcar, CancellationToken ct)
    {
        if (!forcar && DateTimeOffset.UtcNow - ultimaVerificacao < IntervaloVerificacao)
        {
            return;
        }

        await trava.WaitAsync(ct);

        try
        {
            if (!forcar && DateTimeOffset.UtcNow - ultimaVerificacao < IntervaloVerificacao)
            {
                return;
            }

            var versaoSalva = await VersaoSalva(ct);

            try
            {
                await Sincronizar(versaoSalva, forcar, ct);
            }
            catch (Exception ex) when (
                versaoSalva is not null &&
                !ct.IsCancellationRequested &&
                ex is HttpRequestException or TaskCanceledException
                    or JsonException or InvalidOperationException)
            {
                // Já existe catálogo salvo: segue com ele e tenta de novo depois.
                logger.LogWarning(ex, "Não foi possível atualizar os campeões; usando a versão {Versao}.", versaoSalva);
            }

            ultimaVerificacao = DateTimeOffset.UtcNow;
        }
        finally
        {
            trava.Release();
        }
    }

    private async Task<string?> VersaoSalva(CancellationToken ct)
    {
        await using var comando = banco.CreateCommand(
            "SELECT versao FROM public.lol_catalogo WHERE id = 1"
        );

        return await comando.ExecuteScalarAsync(ct) as string;
    }

    private async Task Sincronizar(string? versaoSalva, bool forcar, CancellationToken ct)
    {
        using var versoes = JsonDocument.Parse(
            await cliente.GetStringAsync(UrlVersoes, ct)
        );

        var versao = versoes.RootElement[0].GetString()
            ?? throw new InvalidOperationException("Versão do Data Dragon indisponível.");

        if (!forcar && versao == versaoSalva)
        {
            return;
        }

        using var catalogo = JsonDocument.Parse(
            await cliente.GetStringAsync(
                $"https://ddragon.leagueoflegends.com/cdn/{versao}/data/pt_BR/champion.json",
                ct
            )
        );

        var campeoes = new List<(string Id, int Chave, string Nome, string Titulo, string[] Tags, string Imagem)>();

        foreach (var item in catalogo.RootElement.GetProperty("data").EnumerateObject())
        {
            var c = item.Value;

            campeoes.Add((
                c.GetProperty("id").GetString()!,
                int.Parse(c.GetProperty("key").GetString()!, CultureInfo.InvariantCulture),
                c.GetProperty("name").GetString()!,
                c.GetProperty("title").GetString() ?? "",
                c.GetProperty("tags").EnumerateArray().Select(t => t.GetString()!).ToArray(),
                c.GetProperty("image").GetProperty("full").GetString()!
            ));
        }

        if (campeoes.Count == 0)
        {
            throw new InvalidOperationException("Catálogo de campeões vazio.");
        }

        var posicoes = await BaixarPosicoes(ct);

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        foreach (var c in campeoes)
        {
            await using var comando = ArenaHttp.Comando(
                conexao,
                transacao,
                """
                INSERT INTO public.lol_campeoes
                    (id, chave, nome, titulo, tags, imagem, versao, ativo, atualizado_em)
                VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, NOW())
                ON CONFLICT (id) DO UPDATE SET
                    chave = EXCLUDED.chave,
                    nome = EXCLUDED.nome,
                    titulo = EXCLUDED.titulo,
                    tags = EXCLUDED.tags,
                    imagem = EXCLUDED.imagem,
                    versao = EXCLUDED.versao,
                    ativo = TRUE,
                    atualizado_em = NOW()
                """,
                c.Id, c.Chave, c.Nome, c.Titulo, c.Tags, c.Imagem, versao
            );

            await comando.ExecuteNonQueryAsync(ct);
        }

        // Campeões que saíram do Data Dragon continuam no banco (podem estar
        // em Drafts antigos), mas deixam de aparecer na seleção.
        await using (var desativar = ArenaHttp.Comando(
            conexao,
            transacao,
            "UPDATE public.lol_campeoes SET ativo = FALSE WHERE NOT (id = ANY($1))",
            // (object): sem o cast, o C# espalharia o array em vários parâmetros.
            (object)campeoes.Select(c => c.Id).ToArray()))
        {
            await desativar.ExecuteNonQueryAsync(ct);
        }

        if (posicoes is not null)
        {
            await using (var limpar = ArenaHttp.Comando(
                conexao,
                transacao,
                """
                DELETE FROM public.lol_campeao_posicoes
                WHERE origem = 'automatica'
                """))
            {
                await limpar.ExecuteNonQueryAsync(ct);
            }

            foreach (var c in campeoes)
            {
                if (!posicoes.TryGetValue(c.Chave, out var lista)) continue;

                foreach (var (posicao, taxa) in lista)
                {
                    // Campeões com posições manuais não recebem automáticas.
                    await using var inserir = ArenaHttp.Comando(
                        conexao,
                        transacao,
                        """
                        INSERT INTO public.lol_campeao_posicoes
                            (campeao_id, posicao, origem, taxa)
                        SELECT $1::varchar, $2::varchar, 'automatica', $3
                        WHERE NOT EXISTS (
                            SELECT 1 FROM public.lol_campeao_posicoes
                            WHERE campeao_id = $1::varchar AND origem = 'manual'
                        )
                        ON CONFLICT DO NOTHING
                        """,
                        c.Id, posicao, (decimal)Math.Round(taxa, 4)
                    );

                    await inserir.ExecuteNonQueryAsync(ct);
                }
            }
        }

        await using (var salvarVersao = ArenaHttp.Comando(
            conexao,
            transacao,
            """
            INSERT INTO public.lol_catalogo (id, versao, atualizado_em)
            VALUES (1, $1, NOW())
            ON CONFLICT (id) DO UPDATE
            SET versao = EXCLUDED.versao, atualizado_em = NOW()
            """,
            versao))
        {
            await salvarVersao.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        logger.LogInformation(
            "Catálogo de campeões sincronizado: {Total} campeões, versão {Versao}, posições automáticas: {Posicoes}.",
            campeoes.Count,
            versao,
            posicoes is null ? "indisponíveis" : "atualizadas"
        );
    }

    // Retorna chave numérica do campeão -> posições com participação >= 10%.
    // null quando a fonte não respondeu (posições existentes são mantidas).
    private async Task<Dictionary<int, List<(string Posicao, double Taxa)>>?> BaixarPosicoes(
        CancellationToken ct)
    {
        var mapa = new Dictionary<string, string>
        {
            ["TOP"] = "TOP",
            ["JUNGLE"] = "JGL",
            ["MIDDLE"] = "MID",
            ["BOTTOM"] = "AD",
            ["UTILITY"] = "SUP"
        };

        try
        {
            using var doc = JsonDocument.Parse(
                await cliente.GetStringAsync(UrlPosicoes, ct)
            );

            var resultado = new Dictionary<int, List<(string, double)>>();

            foreach (var campeao in doc.RootElement.GetProperty("data").EnumerateObject())
            {
                if (!int.TryParse(campeao.Name, out var chave)) continue;

                var taxas = new List<(string Posicao, double Taxa)>();

                foreach (var (origem, destino) in mapa)
                {
                    if (
                        campeao.Value.TryGetProperty(origem, out var dados) &&
                        dados.TryGetProperty("playRate", out var taxa) &&
                        taxa.TryGetDouble(out var valor) &&
                        valor > 0
                    )
                    {
                        taxas.Add((destino, valor));
                    }
                }

                var total = taxas.Sum(t => t.Taxa);

                if (total <= 0) continue;

                resultado[chave] = taxas
                    .Where(t => t.Taxa / total >= ParticipacaoMinima)
                    .Select(t => (t.Posicao, t.Taxa / total))
                    .ToList();
            }

            return resultado;
        }
        catch (Exception ex) when (
            !ct.IsCancellationRequested &&
            ex is HttpRequestException or TaskCanceledException or JsonException
                or KeyNotFoundException or InvalidOperationException)
        {
            logger.LogWarning(ex, "Fonte de posições indisponível; posições automáticas mantidas.");
            return null;
        }
    }

    public void Dispose()
    {
        cliente.Dispose();
        trava.Dispose();
    }
}
