using System.Text.Json;

namespace Arena.Api;

public sealed class CatalogoCampeoes : IDisposable
{
    private readonly HttpClient cliente = new()
    {
        Timeout = TimeSpan.FromSeconds(15)
    };

    private readonly SemaphoreSlim trava = new(1, 1);

    private HashSet<string> ids = new(StringComparer.Ordinal);
    private DateTimeOffset atualizadoEm = DateTimeOffset.MinValue;

    public async Task<bool> Existe(
        string id,
        CancellationToken cancellationToken)
    {
        await trava.WaitAsync(cancellationToken);

        try
        {
            if (
                ids.Count == 0 ||
                DateTimeOffset.UtcNow - atualizadoEm > TimeSpan.FromHours(12)
            )
            {
                var versoesJson = await cliente.GetStringAsync(
                    "https://ddragon.leagueoflegends.com/api/versions.json",
                    cancellationToken
                );

                using var versoes = JsonDocument.Parse(versoesJson);

                var versao = versoes.RootElement[0].GetString()
                    ?? throw new InvalidOperationException(
                        "Catálogo de campeões indisponível."
                    );

                var catalogoJson = await cliente.GetStringAsync(
                    $"https://ddragon.leagueoflegends.com/cdn/{versao}/data/pt_BR/champion.json",
                    cancellationToken
                );

                using var catalogo = JsonDocument.Parse(catalogoJson);

                var novosIds = new HashSet<string>(StringComparer.Ordinal);

                foreach (
                    var campeao in catalogo.RootElement
                        .GetProperty("data")
                        .EnumerateObject()
                )
                {
                    var campeaoId = campeao.Value
                        .GetProperty("id")
                        .GetString();

                    if (!string.IsNullOrWhiteSpace(campeaoId))
                    {
                        novosIds.Add(campeaoId);
                    }
                }

                if (novosIds.Count == 0)
                {
                    throw new InvalidOperationException(
                        "Catálogo de campeões vazio."
                    );
                }

                ids = novosIds;
                atualizadoEm = DateTimeOffset.UtcNow;
            }

            return ids.Contains(id);
        }
        finally
        {
            trava.Release();
        }
    }

    public void Dispose()
    {
        cliente.Dispose();
        trava.Dispose();
    }
}