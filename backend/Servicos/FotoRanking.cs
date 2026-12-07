using Npgsql;

namespace Arena.Api;

// Grava a posição de cada jogador e time no ranking uma vez por hora (a
// tabela guarda uma linha por dia). Assim o histórico do Score não depende
// de visitas à página de rankings.
public sealed class FotoRanking(NpgsqlDataSource banco, ILogger<FotoRanking> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        try
        {
            // Dá tempo das migrações terminarem.
            await Task.Delay(TimeSpan.FromMinutes(2), ct);
            using var relogio = new PeriodicTimer(TimeSpan.FromHours(1));
            do
            {
                try
                {
                    await ScoreEndpoints.GravarFotoDoDia(banco, ct);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    log.LogWarning("Não foi possível gravar a foto do ranking: {Erro}", ex.Message);
                }
            }
            while (await relogio.WaitForNextTickAsync(ct));
        }
        catch (OperationCanceledException)
        {
            // Aplicação encerrando.
        }
    }
}
