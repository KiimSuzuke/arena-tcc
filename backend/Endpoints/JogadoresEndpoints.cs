using Npgsql;

namespace Arena.Api;

// Perfil público de jogador e rankings calculados a partir dos resultados
// e estatísticas reais registrados no ARENA.
public static class JogadoresEndpoints
{
    public static void MapearJogadores(this WebApplication app)
    {
        app.MapGet("/api/jogadores/{id:int}", Perfil);
        app.MapGet("/api/rankings", Rankings);
    }

    private static async Task<IResult> Perfil(
        int id, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";

        // E-mail, telefone e outros dados de contato nunca entram no perfil público.
        const string sql = """
            SELECT jsonb_build_object(
                'id', u.id,
                'nome', u.nome,
                'bio', NULLIF(u.bio, ''),
                'riotId', NULLIF(u.riot_id, ''),
                'foto', CASE WHEN u.foto_png IS NULL THEN NULL
                    ELSE 'data:image/png;base64,' || encode(u.foto_png, 'base64') END,
                'equipes', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'id', e.id, 'nome', e.nome, 'sigla', e.sigla,
                            'posicao', i.posicao, 'capitao', e.capitao_id = u.id
                        )
                        ORDER BY e.nome
                    )
                    FROM public.equipe_integrantes i
                    JOIN public.equipes e ON e.id = i.equipe_id
                    WHERE i.usuario_id = u.id
                ), '[]'::jsonb),
                'resumo', (
                    SELECT jsonb_build_object(
                        'partidas', COUNT(*),
                        'vitorias', COUNT(*) FILTER (WHERE p.vencedora_id = d.equipe_id),
                        'abates', COALESCE(SUM(d.abates), 0),
                        'mortes', COALESCE(SUM(d.mortes), 0),
                        'assistencias', COALESCE(SUM(d.assistencias), 0)
                    )
                    FROM public.arena_desempenhos d
                    JOIN public.campeonato_partidas p ON p.id = d.partida_id
                    WHERE d.usuario_id = u.id
                ),
                'campeoes', COALESCE((
                    SELECT jsonb_agg(item ORDER BY (item->>'partidas')::int DESC, item->>'campeaoId')
                    FROM (
                        SELECT jsonb_build_object(
                            'campeaoId', d.campeao_id,
                            'nome', COALESCE(lc.nome, d.campeao_id),
                            'imagem', CASE WHEN lc.id IS NULL THEN NULL ELSE
                                'https://ddragon.leagueoflegends.com/cdn/' || lc.versao || '/img/champion/' || lc.imagem END,
                            'partidas', COUNT(*),
                            'vitorias', COUNT(*) FILTER (WHERE p.vencedora_id = d.equipe_id)
                        ) AS item
                        FROM public.arena_desempenhos d
                        JOIN public.campeonato_partidas p ON p.id = d.partida_id
                        LEFT JOIN public.lol_campeoes lc ON lc.id = d.campeao_id
                        WHERE d.usuario_id = u.id
                        GROUP BY d.campeao_id, lc.id, lc.nome, lc.versao, lc.imagem
                        ORDER BY COUNT(*) DESC
                        LIMIT 5
                    ) AS top
                ), '[]'::jsonb),
                'historico', COALESCE((
                    SELECT jsonb_agg(item ORDER BY ordem DESC)
                    FROM (
                        SELECT
                            COALESCE(p.inicio_em, '-infinity'::timestamptz) AS ordem,
                            jsonb_build_object(
                                'partidaId', p.id,
                                'campeonatoId', c.id,
                                'campeonato', c.nome,
                                'inicioEm', p.inicio_em,
                                'equipe', jsonb_build_object('id', e.id, 'sigla', e.sigla, 'nome', e.nome),
                                'campeaoId', d.campeao_id,
                                'campeaoNome', COALESCE(lc.nome, d.campeao_id),
                                'imagem', CASE WHEN lc.id IS NULL THEN NULL ELSE
                                    'https://ddragon.leagueoflegends.com/cdn/' || lc.versao || '/img/champion/' || lc.imagem END,
                                'lane', d.lane,
                                'abates', d.abates, 'mortes', d.mortes, 'assistencias', d.assistencias,
                                'vitoria', p.vencedora_id = d.equipe_id
                            ) AS item
                        FROM public.arena_desempenhos d
                        JOIN public.campeonato_partidas p ON p.id = d.partida_id
                        JOIN public.campeonatos c ON c.id = p.campeonato_id
                        JOIN public.equipes e ON e.id = d.equipe_id
                        LEFT JOIN public.lol_campeoes lc ON lc.id = d.campeao_id
                        WHERE d.usuario_id = u.id
                        ORDER BY p.inicio_em DESC NULLS LAST, p.id DESC
                        LIMIT 30
                    ) AS lista
                ), '[]'::jsonb),
                'campeonatos', COALESCE((
                    SELECT jsonb_agg(DISTINCT jsonb_build_object('id', c.id, 'nome', c.nome, 'status', c.status))
                    FROM public.equipe_integrantes i
                    JOIN public.campeonato_inscricoes ci ON ci.equipe_id = i.equipe_id
                    JOIN public.campeonatos c ON c.id = ci.campeonato_id
                    WHERE i.usuario_id = u.id
                ), '[]'::jsonb)
            )::text
            FROM public.usuarios u
            WHERE u.id = $1 AND u.desativado = FALSE
            """;

        await using var comando = ArenaHttp.Comando(banco, sql, id);

        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Content(json, "application/json")
            : ArenaHttp.Erro("Jogador não encontrado.", 404);
    }

    private static async Task<IResult> Rankings(
        HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";

        const string sql = """
            SELECT jsonb_build_object(
                'equipes', COALESCE((
                    SELECT jsonb_agg(item ORDER BY (item->>'vitorias')::int DESC, (item->>'partidas')::int, item->>'nome')
                    FROM (
                        SELECT jsonb_build_object(
                            'id', e.id, 'nome', e.nome, 'sigla', e.sigla,
                            'partidas', COUNT(*),
                            'vitorias', COUNT(*) FILTER (WHERE p.vencedora_id = e.id),
                            'derrotas', COUNT(*) FILTER (WHERE p.vencedora_id <> e.id)
                        ) AS item
                        FROM public.equipes e
                        JOIN public.campeonato_partidas p
                            ON e.id IN (p.equipe_a_id, p.equipe_b_id)
                           AND p.status = 'finalizada'
                        GROUP BY e.id
                        ORDER BY COUNT(*) FILTER (WHERE p.vencedora_id = e.id) DESC
                        LIMIT 20
                    ) AS lista
                ), '[]'::jsonb),
                'jogadores', COALESCE((
                    SELECT jsonb_agg(item ORDER BY (item->>'kda')::numeric DESC, (item->>'partidas')::int DESC)
                    FROM (
                        SELECT jsonb_build_object(
                            'id', u.id, 'nome', u.nome,
                            'partidas', COUNT(*),
                            'vitorias', COUNT(*) FILTER (WHERE p.status = 'finalizada' AND p.vencedora_id = d.equipe_id),
                            'decididas', COUNT(*) FILTER (WHERE p.status = 'finalizada'),
                            'abates', SUM(d.abates), 'mortes', SUM(d.mortes),
                            'assistencias', SUM(d.assistencias),
                            'kda', ROUND((SUM(d.abates) + SUM(d.assistencias))::numeric / GREATEST(SUM(d.mortes), 1), 2),
                            'lane', (
                                SELECT d3.lane FROM public.arena_desempenhos d3
                                WHERE d3.usuario_id = u.id
                                GROUP BY d3.lane ORDER BY COUNT(*) DESC, d3.lane LIMIT 1),
                            'equipe', (
                                SELECT jsonb_build_object('id', e.id, 'sigla', e.sigla, 'nome', e.nome)
                                FROM public.equipe_integrantes i
                                JOIN public.equipes e ON e.id = i.equipe_id
                                WHERE i.usuario_id = u.id
                                ORDER BY i.entrou_em LIMIT 1),
                            'principal', (
                                SELECT jsonb_build_object(
                                    'id', lc.id, 'nome', lc.nome,
                                    'imagem', 'https://ddragon.leagueoflegends.com/cdn/' || lc.versao || '/img/champion/' || lc.imagem)
                                FROM public.arena_desempenhos d2
                                JOIN public.lol_campeoes lc ON lc.id = d2.campeao_id
                                WHERE d2.usuario_id = u.id
                                GROUP BY lc.id
                                ORDER BY COUNT(*) DESC, lc.nome LIMIT 1)
                        ) AS item
                        FROM public.arena_desempenhos d
                        JOIN public.usuarios u ON u.id = d.usuario_id AND u.desativado = FALSE
                        JOIN public.campeonato_partidas p ON p.id = d.partida_id
                        GROUP BY u.id
                        ORDER BY (SUM(d.abates) + SUM(d.assistencias))::numeric / GREATEST(SUM(d.mortes), 1) DESC
                        LIMIT 20
                    ) AS lista
                ), '[]'::jsonb),
                'campeoesDraft', COALESCE((
                    SELECT jsonb_agg(item ORDER BY (item->>'total')::int DESC, item->>'nome')
                    FROM (
                        SELECT jsonb_build_object(
                            'campeaoId', lc.id, 'nome', lc.nome,
                            'imagem', 'https://ddragon.leagueoflegends.com/cdn/' || lc.versao || '/img/champion/' || lc.imagem,
                            'picks', COUNT(*) FILTER (WHERE a.tipo = 'PICK'),
                            'bans', COUNT(*) FILTER (WHERE a.tipo = 'BAN'),
                            'total', COUNT(*)
                        ) AS item
                        FROM public.draft_acoes a
                        JOIN public.lol_campeoes lc ON lc.id = a.campeao_id
                        GROUP BY lc.id
                        ORDER BY COUNT(*) DESC
                        LIMIT 15
                    ) AS lista
                ), '[]'::jsonb)
            )::text
            """;

        await using var comando = banco.CreateCommand(sql);

        return Results.Content((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }
}
