using System.Text.Json.Nodes;
using Npgsql;

namespace Arena.Api;

// Ranking por Score (0 a 100), calculado pela view public.arena_notas a
// partir das estatísticas reais das partidas. Filtros: split e rota.
public static class ScoreEndpoints
{
    private static readonly string[] Rotas = { "TOP", "JGL", "MID", "AD", "SUP" };

    public static void MapearScore(this WebApplication app)
    {
        app.MapGet("/api/rankings/score", Consultar);

        // Score atual, posição e evolução diária de um jogador ou de um time.
        app.MapGet("/api/rankings/jogadores/{id:int}", (int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct) =>
            Detalhe("j", id, banco, context, ct));
        app.MapGet("/api/rankings/times/{id:int}", (int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct) =>
            Detalhe("t", id, banco, context, ct));

        // Administrador coloca a equipe numa divisão (ou tira, com null).
        app.MapPut("/api/admin/equipes/{id:int}/divisao", async (
                int id, DivisaoEquipeRequest dados, NpgsqlDataSource banco, CancellationToken ct) =>
            {
                var divisao = string.IsNullOrWhiteSpace(dados.Divisao)
                    ? null
                    : dados.Divisao.Trim().ToUpperInvariant();

                if (divisao is not null && divisao is not ("S" or "A" or "B" or "C" or "D"))
                {
                    return Results.BadRequest(new { mensagem = "Divisão inválida. Use S, A, B, C ou D." });
                }

                await using var comando = ArenaHttp.Comando(
                    banco,
                    "UPDATE public.equipes SET divisao = $2::char(1) WHERE id = $1 RETURNING nome",
                    id, (object?)divisao ?? DBNull.Value);

                var nome = await comando.ExecuteScalarAsync(ct) as string;
                return nome is null
                    ? Results.NotFound(new { mensagem = "Equipe não encontrada." })
                    : Results.Ok(new { id, nome, divisao });
            })
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();
    }

    public sealed record DivisaoEquipeRequest(string? Divisao);

    private static async Task<IResult> Consultar(
        string? split,
        string? rota,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "public, max-age=30";
        var json = await CarregarJson(banco, split, rota, ct);

        // Sem filtros: guarda a foto do dia e mostra quanto cada um subiu/desceu.
        var semFiltro = string.IsNullOrWhiteSpace(split) && !Rotas.Contains(rota);
        if (semFiltro)
        {
            try { json = await ComVariacao(banco, json, ct); }
            catch (Exception ex) when (ex is NpgsqlException or InvalidOperationException) { /* ranking segue sem setas */ }
        }

        return Results.Text(json, "application/json");
    }

    private static async Task<IResult> Detalhe(
        string tipo, int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "public, max-age=60";

        var json = await CarregarJson(banco, null, null, ct);
        try { json = await ComVariacao(banco, json, ct); }
        catch (Exception ex) when (ex is NpgsqlException or InvalidOperationException) { /* segue sem setas */ }

        var raiz = JsonNode.Parse(json)!.AsObject();
        var lista = raiz[tipo == "j" ? "jogadores" : "times"]!.AsArray();

        JsonNode? atual = null;
        int? posicao = null;
        for (var i = 0; i < lista.Count; i++)
        {
            if (lista[i]?["id"]?.GetValue<int>() != id) continue;
            atual = lista[i]!.DeepClone();
            posicao = i + 1;
            break;
        }

        var historico = new JsonArray();
        await using (var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT dia, posicao, score
            FROM public.ranking_posicoes
            WHERE tipo = $1 AND ref_id = $2 AND dia >= current_date - 90
            ORDER BY dia
            """,
            tipo, id))
        await using (var leitor = await comando.ExecuteReaderAsync(ct))
        {
            while (await leitor.ReadAsync(ct))
            {
                historico.Add(new JsonObject
                {
                    ["dia"] = leitor.GetDateTime(0).ToString("yyyy-MM-dd"),
                    ["posicao"] = leitor.GetInt32(1),
                    ["score"] = leitor.IsDBNull(2) ? null : leitor.GetDecimal(2)
                });
            }
        }

        var resposta = new JsonObject
        {
            ["atual"] = atual,
            ["posicao"] = posicao,
            ["total"] = lista.Count,
            ["temHistorico"] = raiz["temHistorico"]?.GetValue<bool>() ?? false,
            ["historico"] = historico
        };
        return Results.Text(resposta.ToJsonString(), "application/json");
    }

    // Foto diária do ranking feita em segundo plano (as setas ▲▼ e a evolução
    // não dependem de alguém abrir a página de rankings).
    public static async Task GravarFotoDoDia(NpgsqlDataSource banco, CancellationToken ct)
    {
        var json = await CarregarJson(banco, null, null, ct);
        await ComVariacao(banco, json, ct);
    }

    private static DateTime ultimaFoto = DateTime.MinValue;
    private static readonly SemaphoreSlim travaFoto = new(1, 1);

    // Posição de hoje comparada com a última foto de um dia anterior.
    // variacao > 0 = subiu; < 0 = desceu; 0 = manteve; null = estreou.
    private static async Task<string> ComVariacao(NpgsqlDataSource banco, string json, CancellationToken ct)
    {
        var raiz = JsonNode.Parse(json)!.AsObject();
        var listas = new[] { ("j", raiz["jogadores"]!.AsArray()), ("t", raiz["times"]!.AsArray()) };

        var anteriores = new Dictionary<(string, int), int>();
        await using (var comando = banco.CreateCommand(
            """
            SELECT tipo, ref_id, posicao FROM public.ranking_posicoes
            WHERE dia = (SELECT max(dia) FROM public.ranking_posicoes WHERE dia < current_date)
            """))
        await using (var leitor = await comando.ExecuteReaderAsync(ct))
        {
            while (await leitor.ReadAsync(ct))
                anteriores[(leitor.GetString(0), leitor.GetInt32(1))] = leitor.GetInt32(2);
        }

        var temHistorico = anteriores.Count > 0;
        foreach (var (tipo, lista) in listas)
        {
            for (var i = 0; i < lista.Count; i++)
            {
                var item = lista[i]!.AsObject();
                var id = item["id"]!.GetValue<int>();
                item["variacao"] = !temHistorico ? null
                    : anteriores.TryGetValue((tipo, id), out var antes) ? antes - (i + 1) : null;
                item["novo"] = temHistorico && !anteriores.ContainsKey((tipo, id));
            }
        }
        raiz["temHistorico"] = temHistorico;

        // Grava a foto de hoje no máximo a cada 10 minutos.
        if (DateTime.UtcNow - ultimaFoto > TimeSpan.FromMinutes(10) && await travaFoto.WaitAsync(0, ct))
        {
            try
            {
                ultimaFoto = DateTime.UtcNow;
                var tipos = new List<string>();
                var ids = new List<int>();
                var posicoes = new List<int>();
                var scores = new List<decimal>();
                foreach (var (tipo, lista) in listas)
                {
                    for (var i = 0; i < lista.Count; i++)
                    {
                        var item = lista[i]!.AsObject();
                        tipos.Add(tipo);
                        ids.Add(item["id"]!.GetValue<int>());
                        posicoes.Add(i + 1);
                        scores.Add(item["score"] is JsonValue v ? v.GetValue<decimal>() : 0m);
                    }
                }

                if (ids.Count > 0)
                {
                    await using var gravar = ArenaHttp.Comando(
                        banco,
                        """
                        INSERT INTO public.ranking_posicoes (dia, tipo, ref_id, posicao, score)
                        SELECT current_date, t, i, p, s
                        FROM unnest($1::text[], $2::int[], $3::int[], $4::numeric[]) AS x(t, i, p, s)
                        ON CONFLICT (dia, tipo, ref_id) DO UPDATE
                        SET posicao = EXCLUDED.posicao, score = EXCLUDED.score
                        """,
                        tipos.ToArray(), ids.ToArray(), posicoes.ToArray(), scores.ToArray());
                    await gravar.ExecuteNonQueryAsync(ct);
                }
            }
            finally
            {
                travaFoto.Release();
            }
        }

        return raiz.ToJsonString();
    }

    // Também usado pelo assistente do chat de suporte (divisões, destaques).
    public static async Task<string> CarregarJson(
        NpgsqlDataSource banco, string? split, string? rota, CancellationToken ct)
    {
        var filtroSplit = string.IsNullOrWhiteSpace(split) || split.Length > 20 ? null : split.Trim();
        var filtroRota = Rotas.Contains(rota) ? rota : null;

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            WITH n AS (
                SELECT a.*
                FROM public.arena_notas a
                JOIN public.usuarios u ON u.id = a.usuario_id AND u.desativado = FALSE
                WHERE ($1::varchar IS NULL OR a.split = $1::varchar)
                  AND ($2::varchar IS NULL OR a.lane = $2::varchar)
            ),
            jog AS (
                SELECT usuario_id,
                       COUNT(*) AS partidas,
                       ROUND(AVG(nota), 1) AS score,
                       ROUND(COALESCE(STDDEV_SAMP(nota), 0)::numeric, 1) AS desvio,
                       ROUND((100 * AVG(combate))::numeric) AS combate,
                       ROUND((100 * AVG(p_dano))::numeric) AS dano,
                       ROUND((100 * AVG(p_farm))::numeric) AS farm,
                       ROUND((100 * AVG(p_visao))::numeric) AS visao,
                       ROUND((100 * AVG(p_objetivos))::numeric) AS objetivos
                FROM n GROUP BY usuario_id
            ),
            ultima AS (
                SELECT DISTINCT ON (usuario_id) usuario_id, equipe_id, divisao
                FROM n
                ORDER BY usuario_id, data_partida DESC NULLS LAST, partida_id DESC
            ),
            rota_principal AS (
                SELECT DISTINCT ON (usuario_id) usuario_id, lane
                FROM n GROUP BY usuario_id, lane
                ORDER BY usuario_id, COUNT(*) DESC, lane
            ),
            campeoes AS (
                SELECT usuario_id, campeao_id,
                       row_number() OVER (PARTITION BY usuario_id ORDER BY COUNT(*) DESC, campeao_id) AS ordem
                FROM n GROUP BY usuario_id, campeao_id
            ),
            times_base AS (
                SELECT n.equipe_id,
                       COUNT(DISTINCT n.partida_id) AS partidas,
                       ROUND(AVG(n.nota), 1) AS score,
                       ROUND((100 * AVG(n.combate))::numeric) AS combate,
                       ROUND((100 * AVG(n.p_dano))::numeric) AS dano,
                       ROUND((100 * AVG(n.p_farm))::numeric) AS farm,
                       ROUND((100 * AVG(n.p_visao))::numeric) AS visao,
                       ROUND((100 * AVG(n.p_objetivos))::numeric) AS objetivos
                FROM n GROUP BY n.equipe_id
            ),
            -- Divisão automática: times ordenados pelo Score e repartidos em
            -- 5 faixas iguais (os melhores na S, depois A, B, C e D).
            -- Uma divisão fixada pelo administrador, se houver, tem prioridade.
            times AS (
                SELECT t.*,
                       COALESCE(
                           (SELECT e.divisao FROM public.equipes e WHERE e.id = t.equipe_id),
                           substr('SABCD',
                                  ((row_number() OVER (ORDER BY t.score DESC, t.partidas DESC, t.equipe_id) - 1) * 5
                                   / COUNT(*) OVER ())::int + 1, 1)
                       ) AS divisao
                FROM times_base t
            ),
            jogadores AS (
                SELECT j.*, ul.equipe_id, t.divisao, rp.lane,
                       u.nome, e.nome AS equipe_nome, e.sigla AS equipe_sigla
                FROM jog j
                JOIN public.usuarios u ON u.id = j.usuario_id
                JOIN ultima ul ON ul.usuario_id = j.usuario_id
                JOIN rota_principal rp ON rp.usuario_id = j.usuario_id
                JOIN public.equipes e ON e.id = ul.equipe_id
                LEFT JOIN times t ON t.equipe_id = ul.equipe_id
            ),
            resultados AS (
                SELECT e.id AS equipe_id,
                       COUNT(*) FILTER (WHERE p.vencedora_id = e.id) AS vitorias,
                       COUNT(*) FILTER (WHERE p.vencedora_id IS NOT NULL AND p.vencedora_id <> e.id) AS derrotas
                FROM public.equipes e
                JOIN public.campeonato_partidas p
                  ON e.id IN (p.equipe_a_id, p.equipe_b_id) AND p.status = 'finalizada'
                JOIN public.campeonatos c ON c.id = p.campeonato_id
                WHERE $1::varchar IS NULL OR c.split = $1::varchar
                GROUP BY e.id
            ),
            divisao_times AS (
                SELECT e.id, e.nome, e.sigla,
                       COALESCE(t.divisao, e.divisao) AS divisao,
                       t.score, COALESCE(t.partidas, 0) AS partidas
                FROM public.equipes e
                LEFT JOIN times t ON t.equipe_id = e.id
                WHERE t.equipe_id IS NOT NULL OR e.divisao IS NOT NULL
            ),
            ref AS (
                SELECT CASE WHEN EXISTS (SELECT 1 FROM jog WHERE partidas >= 3) THEN 3 ELSE 1 END AS minimo
            )
            SELECT jsonb_build_object(
                'splits', COALESCE((
                    SELECT jsonb_agg(s ORDER BY s DESC)
                    FROM (SELECT DISTINCT split AS s FROM public.campeonatos WHERE split IS NOT NULL) x
                ), '[]'::jsonb),
                'jogadores', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', j.usuario_id,
                        'nome', j.nome,
                        'equipe', jsonb_build_object('id', j.equipe_id, 'nome', j.equipe_nome, 'sigla', j.equipe_sigla),
                        'divisao', j.divisao,
                        'lane', j.lane,
                        'partidas', j.partidas,
                        'score', j.score,
                        'radar', jsonb_build_object('combate', j.combate, 'dano', j.dano, 'farm', j.farm,
                                                    'visao', j.visao, 'objetivos', j.objetivos),
                        'campeoes', COALESCE((
                            SELECT jsonb_agg(jsonb_build_object(
                                'id', c.campeao_id,
                                'imagem', CASE WHEN lc.id IS NULL THEN NULL ELSE
                                    'https://ddragon.leagueoflegends.com/cdn/' || lc.versao || '/img/champion/' || lc.imagem END)
                                ORDER BY c.ordem)
                            FROM campeoes c
                            LEFT JOIN public.lol_campeoes lc ON lc.id = c.campeao_id
                            WHERE c.usuario_id = j.usuario_id AND c.ordem <= 3
                        ), '[]'::jsonb)
                    ) ORDER BY j.score DESC, j.partidas DESC, j.nome)
                    FROM jogadores j
                ), '[]'::jsonb),
                'times', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', e.id, 'nome', e.nome, 'sigla', e.sigla,
                        'divisao', t.divisao,
                        'partidas', t.partidas,
                        'score', t.score,
                        'vitorias', COALESCE(r.vitorias, 0),
                        'derrotas', COALESCE(r.derrotas, 0),
                        'radar', jsonb_build_object('combate', t.combate, 'dano', t.dano, 'farm', t.farm,
                                                    'visao', t.visao, 'objetivos', t.objetivos)
                    ) ORDER BY t.score DESC, e.nome)
                    FROM times t
                    JOIN public.equipes e ON e.id = t.equipe_id
                    LEFT JOIN resultados r ON r.equipe_id = t.equipe_id
                ), '[]'::jsonb),
                'ligas', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', c.id, 'nome', c.nome, 'split', c.split, 'divisao', c.divisao,
                        'status', c.status, 'equipes', c.equipes_inscritas,
                        'partidas', (SELECT COUNT(*) FROM public.campeonato_partidas p
                                     WHERE p.campeonato_id = c.id AND p.status = 'finalizada'),
                        'score', (SELECT ROUND(AVG(x.nota), 1) FROM n x WHERE x.campeonato_id = c.id),
                        'lider', (
                            SELECT jsonb_build_object('id', u.id, 'nome', u.nome, 'score', ROUND(AVG(x.nota), 1))
                            FROM n x JOIN public.usuarios u ON u.id = x.usuario_id
                            WHERE x.campeonato_id = c.id
                            GROUP BY u.id, u.nome
                            ORDER BY AVG(x.nota) DESC, COUNT(*) DESC
                            LIMIT 1)
                    ) ORDER BY c.split DESC NULLS LAST, c.divisao NULLS LAST, c.id DESC)
                    FROM public.campeonatos c
                    WHERE $1::varchar IS NULL OR c.split = $1::varchar
                ), '[]'::jsonb),
                'divisoes', (
                    -- As 5 divisões sempre aparecem, com os times de cada uma.
                    -- Times com divisão definida mas ainda sem partidas também entram.
                    SELECT jsonb_agg(jsonb_build_object(
                        'divisao', d.letra,
                        'score', (SELECT ROUND(AVG(x.score), 0) FROM divisao_times x
                                  WHERE x.divisao = d.letra AND x.score IS NOT NULL),
                        'jogadores', (SELECT COUNT(*) FROM jogadores j WHERE j.divisao = d.letra),
                        'times', COALESCE((
                            SELECT jsonb_agg(jsonb_build_object(
                                'id', x.id, 'nome', x.nome, 'sigla', x.sigla,
                                'score', x.score, 'partidas', x.partidas)
                                ORDER BY x.score DESC NULLS LAST, x.nome)
                            FROM divisao_times x WHERE x.divisao = d.letra
                        ), '[]'::jsonb)
                    ) ORDER BY d.ordem)
                    FROM (VALUES ('S', 1), ('A', 2), ('B', 3), ('C', 4), ('D', 5)) d(letra, ordem)
                ),
                'semDivisao', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', x.id, 'nome', x.nome, 'sigla', x.sigla,
                        'score', x.score, 'partidas', x.partidas)
                        ORDER BY x.score DESC NULLS LAST, x.nome)
                    FROM divisao_times x WHERE x.divisao IS NULL
                ), '[]'::jsonb),
                'destaques', jsonb_build_object(
                    'melhorMedia', (
                        SELECT jsonb_build_object('id', usuario_id, 'nome', nome, 'valor', score)
                        FROM jogadores, ref WHERE partidas >= ref.minimo
                        ORDER BY score DESC, partidas DESC LIMIT 1),
                    'melhorNota', (
                        SELECT jsonb_build_object('id', u.id, 'nome', u.nome, 'valor', n.nota, 'campeao', n.campeao_id)
                        FROM n JOIN public.usuarios u ON u.id = n.usuario_id
                        ORDER BY n.nota DESC, n.partida_id LIMIT 1),
                    'melhorTime', (
                        SELECT jsonb_build_object('id', e.id, 'nome', e.nome, 'valor', t.score)
                        FROM times t JOIN public.equipes e ON e.id = t.equipe_id
                        ORDER BY t.score DESC, t.partidas DESC LIMIT 1),
                    'melhorRota', (
                        SELECT jsonb_build_object('rota', lane, 'valor', ROUND(AVG(nota), 1))
                        FROM n GROUP BY lane ORDER BY AVG(nota) DESC LIMIT 1),
                    'maisConsistente', (
                        SELECT jsonb_build_object('id', usuario_id, 'nome', nome, 'valor', desvio)
                        FROM jogadores, ref WHERE partidas >= GREATEST(ref.minimo, 2)
                        ORDER BY desvio, score DESC LIMIT 1)
                ),
                'temDadosExtras', EXISTS (
                    SELECT 1 FROM n WHERE dano IS NOT NULL OR farm IS NOT NULL OR visao IS NOT NULL OR objetivos IS NOT NULL)
            )::text
            """,
            (object?)filtroSplit ?? DBNull.Value,
            (object?)filtroRota ?? DBNull.Value);

        return (string)(await comando.ExecuteScalarAsync(ct))!;
    }
}
