using Npgsql;

namespace Arena.Api;

// Análise de Desempenho: números calculados somente a partir das partidas
// e dos Drafts registrados no ARENA. Nada é estimado ou inventado.
public static class AnaliseEndpoints
{
    public static void MapearAnalise(this WebApplication app)
    {
        app.MapGet("/api/analise", VisaoGeral);
        app.MapGet("/api/analise/jogadores/{id:int}", Jogador);
    }

    private static async Task<IResult> VisaoGeral(
        int? campeonatoId,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            WITH acoes AS (
                SELECT a.tipo, a.lado, a.campeao_id, j.id AS jogo_id, j.vencedora_id,
                       CASE a.lado WHEN 'AZUL' THEN j.equipe_azul_id ELSE j.equipe_vermelha_id END AS equipe_id
                FROM public.draft_acoes a
                JOIN public.drafts d ON d.id = a.draft_id AND d.status = 'concluido'
                JOIN public.partida_jogos j ON j.id = d.jogo_id
                JOIN public.campeonato_partidas p ON p.id = j.partida_id
                WHERE a.campeao_id IS NOT NULL
                  AND ($1::int IS NULL OR p.campeonato_id = $1::int)
            ),
            total AS (SELECT COUNT(DISTINCT jogo_id) AS jogos FROM acoes),
            jogos AS (
                SELECT j.*
                FROM public.partida_jogos j
                JOIN public.campeonato_partidas p ON p.id = j.partida_id
                WHERE j.status = 'finalizado'
                  AND ($1::int IS NULL OR p.campeonato_id = $1::int)
            )
            SELECT jsonb_build_object(
                'campeonatos', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome) ORDER BY c.id DESC)
                    FROM public.campeonatos c
                ), '[]'::jsonb),
                'jogadores', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'partidas', x.partidas)
                                     ORDER BY x.partidas DESC, x.nome)
                    FROM (
                        SELECT u.id, u.nome, COUNT(*) AS partidas
                        FROM public.arena_desempenhos d
                        JOIN public.usuarios u ON u.id = d.usuario_id AND u.desativado = FALSE
                        GROUP BY u.id, u.nome
                        ORDER BY COUNT(*) DESC, u.nome
                        LIMIT 200
                    ) x
                ), '[]'::jsonb),
                'drafts', jsonb_build_object(
                    'jogos', (SELECT jogos FROM total),
                    'lados', jsonb_build_object(
                        'jogos', (SELECT COUNT(*) FROM jogos),
                        'vitoriasAzul', (SELECT COUNT(*) FROM jogos WHERE vencedora_id = equipe_azul_id),
                        'vitoriasVermelho', (SELECT COUNT(*) FROM jogos WHERE vencedora_id = equipe_vermelha_id)
                    ),
                    'campeoes', COALESCE((
                        SELECT jsonb_agg(jsonb_build_object(
                            'id', s.campeao_id,
                            'nome', COALESCE(c.nome, s.campeao_id),
                            'imagem', CASE WHEN c.id IS NULL THEN NULL ELSE
                                'https://ddragon.leagueoflegends.com/cdn/' || c.versao || '/img/champion/' || c.imagem END,
                            'picks', s.picks,
                            'bans', s.bans,
                            'vitorias', s.vitorias,
                            'presenca', CASE WHEN t.jogos = 0 THEN 0
                                ELSE round(100.0 * (s.picks + s.bans) / t.jogos, 1) END
                        ) ORDER BY s.picks + s.bans DESC, s.picks DESC, s.campeao_id)
                        FROM (
                            SELECT campeao_id,
                                   COUNT(*) FILTER (WHERE tipo = 'PICK') AS picks,
                                   COUNT(*) FILTER (WHERE tipo = 'BAN') AS bans,
                                   COUNT(*) FILTER (WHERE tipo = 'PICK' AND vencedora_id = equipe_id) AS vitorias
                            FROM acoes
                            GROUP BY campeao_id
                            ORDER BY COUNT(*) DESC
                            LIMIT 30
                        ) s
                        CROSS JOIN total t
                        LEFT JOIN public.lol_campeoes c ON c.id = s.campeao_id
                    ), '[]'::jsonb)
                )
            )::text
            """,
            (object?)campeonatoId ?? DBNull.Value);

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Jogador(
        int id,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            WITH base AS (
                SELECT d.partida_id, d.campeao_id, d.lane, d.abates, d.mortes, d.assistencias,
                       p.campeonato_id, p.rodada, p.inicio_em, p.status,
                       (p.status = 'finalizada' AND p.vencedora_id = d.equipe_id) AS vitoria,
                       (p.status = 'finalizada') AS decidida
                FROM public.arena_desempenhos d
                JOIN public.campeonato_partidas p ON p.id = d.partida_id
                WHERE d.usuario_id = $1
            ),
            media_plataforma AS (
                SELECT d.lane,
                       round(AVG(d.abates)::numeric, 2) AS abates,
                       round(AVG(d.mortes)::numeric, 2) AS mortes,
                       round(AVG(d.assistencias)::numeric, 2) AS assistencias,
                       round((SUM(d.abates + d.assistencias)::numeric / GREATEST(SUM(d.mortes), 1)), 2) AS kda
                FROM public.arena_desempenhos d
                GROUP BY d.lane
            ),
            ordenado AS (
                SELECT b.*, row_number() OVER (ORDER BY b.inicio_em NULLS LAST, b.partida_id) AS n,
                       COUNT(*) OVER () AS total
                FROM base b
            )
            SELECT jsonb_build_object(
                'jogador', (
                    SELECT jsonb_build_object('id', u.id, 'nome', u.nome)
                    FROM public.usuarios u WHERE u.id = $1 AND u.desativado = FALSE
                ),
                'resumo', (
                    SELECT jsonb_build_object(
                        'partidas', COUNT(*),
                        'decididas', COUNT(*) FILTER (WHERE decidida),
                        'vitorias', COUNT(*) FILTER (WHERE vitoria),
                        'abates', COALESCE(SUM(abates), 0),
                        'mortes', COALESCE(SUM(mortes), 0),
                        'assistencias', COALESCE(SUM(assistencias), 0),
                        'kda', round(COALESCE(SUM(abates + assistencias), 0)::numeric / GREATEST(COALESCE(SUM(mortes), 0), 1), 2),
                        'kdaRecente', (
                            SELECT round(COALESCE(SUM(abates + assistencias), 0)::numeric / GREATEST(COALESCE(SUM(mortes), 0), 1), 2)
                            FROM ordenado WHERE n > total - 5),
                        'kdaAnterior', (
                            SELECT CASE WHEN COUNT(*) = 0 THEN NULL ELSE
                                round(SUM(abates + assistencias)::numeric / GREATEST(SUM(mortes), 1), 2) END
                            FROM ordenado WHERE n <= total - 5)
                    )
                    FROM base
                ),
                'porCampeao', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', s.campeao_id,
                        'nome', COALESCE(c.nome, s.campeao_id),
                        'imagem', CASE WHEN c.id IS NULL THEN NULL ELSE
                            'https://ddragon.leagueoflegends.com/cdn/' || c.versao || '/img/champion/' || c.imagem END,
                        'partidas', s.partidas,
                        'vitorias', s.vitorias,
                        'decididas', s.decididas,
                        'kda', s.kda,
                        'abates', s.abates, 'mortes', s.mortes, 'assistencias', s.assistencias
                    ) ORDER BY s.partidas DESC, s.kda DESC)
                    FROM (
                        SELECT campeao_id, COUNT(*) AS partidas,
                               COUNT(*) FILTER (WHERE vitoria) AS vitorias,
                               COUNT(*) FILTER (WHERE decidida) AS decididas,
                               round(AVG(abates)::numeric, 1) AS abates,
                               round(AVG(mortes)::numeric, 1) AS mortes,
                               round(AVG(assistencias)::numeric, 1) AS assistencias,
                               round(SUM(abates + assistencias)::numeric / GREATEST(SUM(mortes), 1), 2) AS kda
                        FROM base GROUP BY campeao_id
                    ) s
                    LEFT JOIN public.lol_campeoes c ON c.id = s.campeao_id
                ), '[]'::jsonb),
                'porPosicao', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'posicao', s.lane,
                        'partidas', s.partidas,
                        'vitorias', s.vitorias,
                        'decididas', s.decididas,
                        'kda', s.kda,
                        'abates', s.abates, 'mortes', s.mortes, 'assistencias', s.assistencias,
                        'mediaPlataforma', jsonb_build_object(
                            'abates', m.abates, 'mortes', m.mortes, 'assistencias', m.assistencias, 'kda', m.kda)
                    ) ORDER BY s.partidas DESC)
                    FROM (
                        SELECT lane, COUNT(*) AS partidas,
                               COUNT(*) FILTER (WHERE vitoria) AS vitorias,
                               COUNT(*) FILTER (WHERE decidida) AS decididas,
                               round(AVG(abates)::numeric, 2) AS abates,
                               round(AVG(mortes)::numeric, 2) AS mortes,
                               round(AVG(assistencias)::numeric, 2) AS assistencias,
                               round(SUM(abates + assistencias)::numeric / GREATEST(SUM(mortes), 1), 2) AS kda
                        FROM base GROUP BY lane
                    ) s
                    LEFT JOIN media_plataforma m ON m.lane = s.lane
                ), '[]'::jsonb),
                'evolucao', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'partidaId', o.partida_id,
                        'campeonatoId', o.campeonato_id,
                        'rodada', o.rodada,
                        'data', o.inicio_em,
                        'campeao', COALESCE(c.nome, o.campeao_id),
                        'abates', o.abates, 'mortes', o.mortes, 'assistencias', o.assistencias,
                        'kda', round((o.abates + o.assistencias)::numeric / GREATEST(o.mortes, 1), 2),
                        'vitoria', CASE WHEN o.decidida THEN o.vitoria END
                    ) ORDER BY o.n)
                    FROM ordenado o
                    LEFT JOIN public.lol_campeoes c ON c.id = o.campeao_id
                    WHERE o.n > o.total - 30
                ), '[]'::jsonb)
            )::text
            """,
            id);

        var json = (string)(await comando.ExecuteScalarAsync(ct))!;

        return json.Contains("\"jogador\": null")
            ? ArenaHttp.Erro("Jogador não encontrado.", 404)
            : Results.Text(json, "application/json");
    }
}
