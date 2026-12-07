using Npgsql;

namespace Arena.Api;

// Mata-mata (playoffs): as melhores equipes da fase de grupos entram em
// chaves de eliminação simples. Cada fase nova é gerada pelo organizador
// quando todas as partidas da fase anterior terminam.
public static class PlayoffsEndpoints
{
    public sealed record PlayoffsRequest(int Equipes, string? FormatoSerie, DateTimeOffset? InicioEm);

    public static void MapearPlayoffs(this WebApplication app)
    {
        app.MapGet("/api/campeonatos/{id:int}/playoffs", Chave);

        app.MapPost("/api/campeonatos/{id:int}/gestao/playoffs", Avancar)
            .RequireAuthorization()
            .ComProtecaoDeEscrita();
    }

    public static string NomeFase(int partidas) => partidas switch
    {
        1 => "Final",
        2 => "Semifinal",
        4 => "Quartas de final",
        8 => "Oitavas de final",
        _ => $"Fase de {partidas * 2}"
    };

    private static async Task<IResult> Chave(int id, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            WITH partidas AS (
                SELECT p.*, COUNT(*) OVER (PARTITION BY p.rodada) AS na_fase
                FROM public.campeonato_partidas p
                WHERE p.campeonato_id = $1 AND p.fase = 'playoffs'
            )
            SELECT jsonb_build_object(
                'fases', COALESCE((
                    SELECT jsonb_agg(f.dados ORDER BY f.rodada)
                    FROM (
                        SELECT p.rodada, jsonb_build_object(
                            'rodada', p.rodada,
                            'partidas', jsonb_agg(jsonb_build_object(
                                'id', p.id,
                                'status', p.status,
                                'formatoSerie', p.formato_serie,
                                'inicioEm', p.inicio_em,
                                'vencedoraId', p.vencedora_id,
                                'equipeA', jsonb_build_object('id', a.id, 'nome', a.nome, 'sigla', a.sigla),
                                'equipeB', jsonb_build_object('id', b.id, 'nome', b.nome, 'sigla', b.sigla),
                                'placar', (
                                    SELECT jsonb_build_object(
                                        'a', COUNT(*) FILTER (WHERE j.vencedora_id = p.equipe_a_id),
                                        'b', COUNT(*) FILTER (WHERE j.vencedora_id = p.equipe_b_id))
                                    FROM public.partida_jogos j WHERE j.partida_id = p.id)
                            ) ORDER BY p.id),
                            'quantidade', COUNT(*)
                        ) AS dados
                        FROM partidas p
                        JOIN public.equipes a ON a.id = p.equipe_a_id
                        JOIN public.equipes b ON b.id = p.equipe_b_id
                        GROUP BY p.rodada
                    ) f
                ), '[]'::jsonb),
                'campeao', (
                    SELECT jsonb_build_object('id', e.id, 'nome', e.nome, 'sigla', e.sigla)
                    FROM partidas p
                    JOIN public.equipes e ON e.id = p.vencedora_id
                    WHERE p.na_fase = 1 AND p.status = 'finalizada'
                      AND p.rodada = (SELECT MAX(rodada) FROM partidas)
                )
            )::text
            """,
            id);

        var json = (string)(await comando.ExecuteScalarAsync(ct))!;
        return Results.Text(json, "application/json");
    }

    private static async Task<IResult> Avancar(
        int id,
        PlayoffsRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        switch (await ArenaHttp.PodeGerenciarCampeonato(banco, id, ArenaHttp.UsuarioId(context), ct))
        {
            case null: return ArenaHttp.Erro("Campeonato não encontrado.", 404);
            case false: return ArenaHttp.Erro("Somente um organizador deste campeonato pode gerar o mata-mata.", 403);
        }

        var formato = dados.FormatoSerie?.Trim().ToUpperInvariant() ?? "MD3";
        if (formato is not ("MD1" or "MD3" or "MD5")) return ArenaHttp.Erro("Formato de série inválido.");

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        await using (var travar = ArenaHttp.Comando(
            conexao, transacao, "SELECT id FROM public.campeonatos WHERE id = $1 FOR UPDATE", id))
        {
            await travar.ExecuteScalarAsync(ct);
        }

        int ultimaRodada;
        long pendentes;
        int? ultimaFasePlayoff;

        await using (var estado = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT
                COALESCE(MAX(rodada), 0),
                COUNT(*) FILTER (WHERE status <> 'finalizada'),
                MAX(rodada) FILTER (WHERE fase = 'playoffs')
            FROM public.campeonato_partidas
            WHERE campeonato_id = $1
            """,
            id))
        {
            await using var leitor = await estado.ExecuteReaderAsync(ct);
            await leitor.ReadAsync(ct);
            ultimaRodada = leitor.GetInt32(0);
            pendentes = leitor.GetInt64(1);
            ultimaFasePlayoff = leitor.IsDBNull(2) ? null : leitor.GetInt32(2);
        }

        if (pendentes > 0)
            return ArenaHttp.Erro($"Ainda há {pendentes} partida(s) sem resultado. Finalize todas antes de avançar.", 409);

        var confrontos = new List<(int A, int B)>();

        if (ultimaFasePlayoff is null)
        {
            // Primeira fase: as N melhores da classificação da fase de grupos.
            if (dados.Equipes is not (2 or 4 or 8))
                return ArenaHttp.Erro("Escolha 2, 4 ou 8 equipes para o mata-mata.");

            var ranking = new List<int>();

            await using (var ler = ArenaHttp.Comando(
                conexao, transacao,
                """
                SELECT i.equipe_id
                FROM public.campeonato_inscricoes i
                JOIN public.equipes e ON e.id = i.equipe_id
                LEFT JOIN LATERAL (
                    SELECT
                        COUNT(*) FILTER (WHERE p.vencedora_id = i.equipe_id) AS vitorias,
                        COUNT(*) AS jogos
                    FROM public.campeonato_partidas p
                    WHERE p.campeonato_id = i.campeonato_id
                      AND p.fase = 'grupos' AND p.status = 'finalizada'
                      AND i.equipe_id IN (p.equipe_a_id, p.equipe_b_id)
                ) r ON TRUE
                WHERE i.campeonato_id = $1
                ORDER BY r.vitorias DESC, r.jogos - r.vitorias, e.nome, e.id
                """,
                id))
            {
                await using var leitor = await ler.ExecuteReaderAsync(ct);
                while (await leitor.ReadAsync(ct)) ranking.Add(leitor.GetInt32(0));
            }

            if (ranking.Count < dados.Equipes)
                return ArenaHttp.Erro($"O campeonato tem {ranking.Count} equipe(s); são necessárias {dados.Equipes}.", 409);

            // Chave clássica: 1x8, 4x5, 2x7, 3x6 (os vencedores se cruzam em ordem).
            int[] ordem = dados.Equipes switch
            {
                2 => new[] { 1, 2 },
                4 => new[] { 1, 4, 2, 3 },
                _ => new[] { 1, 8, 4, 5, 2, 7, 3, 6 }
            };

            for (var i = 0; i < ordem.Length; i += 2)
                confrontos.Add((ranking[ordem[i] - 1], ranking[ordem[i + 1] - 1]));
        }
        else
        {
            var vencedoras = new List<int>();

            await using (var ler = ArenaHttp.Comando(
                conexao, transacao,
                """
                SELECT vencedora_id
                FROM public.campeonato_partidas
                WHERE campeonato_id = $1 AND fase = 'playoffs' AND rodada = $2
                ORDER BY id
                """,
                id, ultimaFasePlayoff.Value))
            {
                await using var leitor = await ler.ExecuteReaderAsync(ct);
                while (await leitor.ReadAsync(ct))
                {
                    if (leitor.IsDBNull(0))
                        return ArenaHttp.Erro("Há uma partida do mata-mata sem vencedora definida.", 409);
                    vencedoras.Add(leitor.GetInt32(0));
                }
            }

            if (vencedoras.Count <= 1)
                return ArenaHttp.Erro("A final já foi disputada: o campeonato tem campeão.", 409);

            for (var i = 0; i + 1 < vencedoras.Count; i += 2)
                confrontos.Add((vencedoras[i], vencedoras[i + 1]));
        }

        var rodada = ultimaRodada + 1;
        var inicio = dados.InicioEm?.UtcDateTime;

        foreach (var (a, b) in confrontos)
        {
            await using var inserir = ArenaHttp.Comando(
                conexao, transacao,
                """
                INSERT INTO public.campeonato_partidas
                    (campeonato_id, rodada, equipe_a_id, equipe_b_id, inicio_em, status, formato_serie, fase)
                VALUES ($1, $2, $3, $4, $5, 'agendada', $6, 'playoffs')
                """,
                id, rodada, a, b, (object?)inicio ?? DBNull.Value, formato);

            inserir.Parameters[4].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.TimestampTz;
            await inserir.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new
        {
            mensagem = $"{NomeFase(confrontos.Count)} gerada: {confrontos.Count} partida(s) em {formato}.",
            rodada
        });
    }
}
