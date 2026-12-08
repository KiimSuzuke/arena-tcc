using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

public sealed record InscricaoTftRequest(string? RiotId);
public sealed record ResultadoLobbyRequest(int[]? Ordem);
public sealed record UnidadeComposicao(string? Id, int Linha, int Coluna, int Estrelas, string[]? Itens);
public sealed record ComposicaoRequest(string? Nome, UnidadeComposicao[]? Unidades, string? Observacoes, bool Publica);

// Teamfight Tactics: conjunto atual (campeões, traços, itens), torneios com
// inscrição individual e lobbies de 8, ranking e composições do Montador.
public static partial class TftEndpoints
{
    public const string Jogo = "Teamfight Tactics";
    public const string InscricoesAbertas = "Inscrições abertas";
    public const int TamanhoLobby = 8;

    public static void MapearTft(this WebApplication app)
    {
        app.MapGet("/api/tft/conjunto", Conjunto);
        app.MapPost("/api/tft/conjunto/atualizar", AtualizarConjunto)
            .RequireAuthorization().ComProtecaoDeEscrita().ApenasAdministradores();

        var grupo = app.MapGroup("/api/tft").ComProtecaoDeEscrita();

        grupo.MapGet("/torneios", ListarTorneios);
        grupo.MapGet("/torneios/{id:int}", DetalheTorneio);
        grupo.MapPost("/torneios/{id:int}/inscricao", Inscrever);
        grupo.MapPost("/torneios/{id:int}/inscricao/cancelar", CancelarInscricao);
        grupo.MapPost("/torneios/{id:int}/jogadores/{usuarioId:int}/remover", RemoverJogador);
        grupo.MapPost("/torneios/{id:int}/rodadas", GerarRodada);
        grupo.MapPost("/torneios/{id:int}/rodadas/{numero:int}/excluir", ExcluirRodada);
        grupo.MapPost("/lobbies/{lobbyId:int}/resultado", RegistrarResultado);

        grupo.MapGet("/ranking", Ranking);

        grupo.MapGet("/composicoes", ComposicoesPublicas);
        grupo.MapGet("/composicoes/minhas", MinhasComposicoes).RequireAuthorization();
        grupo.MapGet("/composicoes/{id:int}", Composicao);
        grupo.MapPost("/composicoes", CriarComposicao).RequireAuthorization();
        grupo.MapPost("/composicoes/{id:int}", AtualizarComposicao).RequireAuthorization();
        grupo.MapPost("/composicoes/{id:int}/excluir", ExcluirComposicao).RequireAuthorization();
    }

    // -----------------------------------------------------------------------
    // Conjunto atual
    // -----------------------------------------------------------------------
    private static async Task<IResult> Conjunto(ConjuntoTft conjunto, HttpContext context, CancellationToken ct)
    {
        var json = await conjunto.Obter(ct);
        if (json is null)
        {
            context.Response.Headers.RetryAfter = "30";
            return ArenaHttp.Erro("Os dados do TFT ainda estão sendo baixados. Tente de novo em instantes.", 503);
        }

        context.Response.Headers.CacheControl = "public, max-age=1800";
        return Results.Text(json, "application/json");
    }

    private static async Task<IResult> AtualizarConjunto(ConjuntoTft conjunto, CancellationToken ct)
    {
        return await conjunto.Atualizar(forcar: true, ct)
            ? Results.Ok(new { mensagem = "Conjunto do TFT atualizado." })
            : ArenaHttp.Erro("Não foi possível baixar os dados agora. O conjunto salvo continua valendo.", 502);
    }

    // -----------------------------------------------------------------------
    // Torneios
    // -----------------------------------------------------------------------
    private static async Task<IResult> ListarTorneios(NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT COALESCE(jsonb_agg(t ORDER BY t.ordem, t.id DESC), '[]'::jsonb)::text
            FROM (
                SELECT c.id, c.nome, c.status, c.limite_equipes AS "limite", c.inicio_em AS "inicioEm",
                       c.formato, c.premiacao,
                       (SELECT COUNT(*) FROM public.tft_inscricoes i WHERE i.campeonato_id = c.id) AS "inscritos",
                       (SELECT COUNT(*) FROM public.tft_rodadas r WHERE r.campeonato_id = c.id) AS "rodadas",
                       EXISTS (SELECT 1 FROM public.tft_inscricoes i
                               WHERE i.campeonato_id = c.id AND i.usuario_id = $2) AS "inscrito",
                       CASE c.status WHEN 'Em andamento' THEN 0 WHEN 'Inscrições abertas' THEN 1 ELSE 2 END AS ordem
                FROM public.campeonatos c
                WHERE c.jogo = $1
            ) t
            """,
            Jogo, usuarioId);
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> DetalheTorneio(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);
        var podeGerenciar = usuarioId > 0 && await ArenaHttp.PodeGerenciarCampeonato(banco, id, usuarioId, ct) is true;

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            WITH resultados AS (
                SELECT res.usuario_id, res.colocacao, ro.numero
                FROM public.tft_resultados res
                JOIN public.tft_lobbies l ON l.id = res.lobby_id
                JOIN public.tft_rodadas ro ON ro.id = l.rodada_id
                WHERE ro.campeonato_id = $1 AND res.colocacao IS NOT NULL
            ),
            tabela AS (
                SELECT i.usuario_id, u.nome, i.riot_id,
                       COALESCE(SUM(public.tft_pontos(r.colocacao)), 0)::int AS pontos,
                       COUNT(r.colocacao)::int AS partidas,
                       COUNT(*) FILTER (WHERE r.colocacao = 1)::int AS vitorias,
                       COUNT(*) FILTER (WHERE r.colocacao <= 4)::int AS top4,
                       ROUND(AVG(r.colocacao), 2) AS media,
                       (SELECT r2.colocacao FROM resultados r2
                        WHERE r2.usuario_id = i.usuario_id ORDER BY r2.numero DESC LIMIT 1) AS ultima,
                       COALESCE(jsonb_agg(jsonb_build_object('rodada', r.numero, 'colocacao', r.colocacao)
                                ORDER BY r.numero) FILTER (WHERE r.numero IS NOT NULL), '[]'::jsonb) AS historico,
                       i.criado_em
                FROM public.tft_inscricoes i
                JOIN public.usuarios u ON u.id = i.usuario_id
                LEFT JOIN resultados r ON r.usuario_id = i.usuario_id
                WHERE i.campeonato_id = $1
                GROUP BY i.usuario_id, u.nome, i.riot_id, i.criado_em
            )
            SELECT jsonb_build_object(
                'id', c.id, 'nome', c.nome, 'jogo', c.jogo, 'status', c.status,
                'limite', c.limite_equipes, 'inicioEm', c.inicio_em, 'descricao', c.descricao,
                'formato', c.formato, 'premiacao', c.premiacao, 'regulamento', c.regulamento,
                'podeGerenciar', $3::boolean,
                'inscrito', EXISTS (SELECT 1 FROM public.tft_inscricoes i WHERE i.campeonato_id = c.id AND i.usuario_id = $2),
                'classificacao', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'posicao', t.posicao, 'usuarioId', t.usuario_id, 'nome', t.nome, 'riotId', t.riot_id,
                        'pontos', t.pontos, 'partidas', t.partidas, 'vitorias', t.vitorias, 'top4', t.top4,
                        'media', t.media, 'historico', t.historico
                    ) ORDER BY t.posicao)
                    FROM (
                        SELECT tabela.*, ROW_NUMBER() OVER (
                            ORDER BY pontos DESC, top4 DESC, vitorias DESC, ultima ASC NULLS LAST, criado_em
                        ) AS posicao
                        FROM tabela
                    ) t
                ), '[]'::jsonb),
                'rodadas', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'numero', ro.numero,
                        'lobbies', (
                            SELECT jsonb_agg(jsonb_build_object(
                                'id', l.id, 'numero', l.numero,
                                'completo', NOT EXISTS (SELECT 1 FROM public.tft_resultados x
                                                       WHERE x.lobby_id = l.id AND x.colocacao IS NULL),
                                'jogadores', (
                                    SELECT jsonb_agg(jsonb_build_object(
                                        'usuarioId', res.usuario_id, 'nome', u.nome,
                                        'colocacao', res.colocacao,
                                        'pontos', CASE WHEN res.colocacao IS NULL THEN NULL
                                                       ELSE public.tft_pontos(res.colocacao) END
                                    ) ORDER BY res.colocacao NULLS LAST, u.nome)
                                    FROM public.tft_resultados res
                                    JOIN public.usuarios u ON u.id = res.usuario_id
                                    WHERE res.lobby_id = l.id
                                )
                            ) ORDER BY l.numero)
                            FROM public.tft_lobbies l
                            WHERE l.rodada_id = ro.id
                        )
                    ) ORDER BY ro.numero)
                    FROM public.tft_rodadas ro
                    WHERE ro.campeonato_id = c.id
                ), '[]'::jsonb)
            )::text
            FROM public.campeonatos c
            WHERE c.id = $1 AND c.jogo = $4
            """,
            id, usuarioId, podeGerenciar, Jogo);

        var json = await comando.ExecuteScalarAsync(ct) as string;
        return json is null
            ? ArenaHttp.Erro("Torneio de TFT não encontrado.", 404)
            : Results.Text(json, "application/json");
    }

    // Riot ID: "Nome#TAG" (nome de 3 a 16 caracteres, tag de 2 a 5).
    [GeneratedRegex(@"^[^#]{3,16}#[\p{L}\p{N}]{2,5}$")]
    private static partial Regex RiotIdValido();

    private static async Task<IResult> Inscrever(
        int id, InscricaoTftRequest dados, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        if (await PlataformaEndpoints.ExigirEmailVerificado(context, banco, ct) is IResult semVerificacao)
        {
            return semVerificacao;
        }

        var usuarioId = ArenaHttp.UsuarioId(context);
        var riotId = (dados.RiotId ?? "").Trim();
        if (!RiotIdValido().IsMatch(riotId))
        {
            return ArenaHttp.Erro("Informe o Riot ID no formato Nome#TAG (ex.: Jogador#BR1).");
        }

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        string status;
        int limite;
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "SELECT status, limite_equipes FROM public.campeonatos WHERE id = $1 AND jogo = $2 FOR UPDATE",
            id, Jogo))
        await using (var leitor = await comando.ExecuteReaderAsync(ct))
        {
            if (!await leitor.ReadAsync(ct)) return ArenaHttp.Erro("Torneio de TFT não encontrado.", 404);
            status = leitor.GetString(0);
            limite = leitor.GetInt32(1);
        }

        if (status != InscricoesAbertas)
        {
            return ArenaHttp.Erro("As inscrições deste torneio não estão abertas.", 409);
        }

        long inscritos;
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "SELECT COUNT(*) FROM public.tft_inscricoes WHERE campeonato_id = $1", id))
        {
            inscritos = (long)(await comando.ExecuteScalarAsync(ct))!;
        }

        if (inscritos >= limite)
        {
            return ArenaHttp.Erro("As vagas deste torneio acabaram.", 409);
        }

        try
        {
            await using (var comando = ArenaHttp.Comando(conexao, transacao,
                "INSERT INTO public.tft_inscricoes (campeonato_id, usuario_id, riot_id) VALUES ($1, $2, $3)",
                id, usuarioId, riotId))
            {
                await comando.ExecuteNonQueryAsync(ct);
            }
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return ArenaHttp.Erro("Você já está inscrito neste torneio.", 409);
        }

        await AtualizarContagem(conexao, transacao, id, ct);

        // Guarda o Riot ID no perfil, se ainda não houver um.
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "UPDATE public.usuarios SET riot_id = $2 WHERE id = $1 AND btrim(riot_id) = ''",
            usuarioId, riotId))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);
        return Results.Ok(new { mensagem = "Inscrição confirmada! Boa sorte no lobby." });
    }

    private static async Task<IResult> CancelarInscricao(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        return await Remover(id, ArenaHttp.UsuarioId(context), banco, ct, propria: true);
    }

    private static async Task<IResult> RemoverJogador(
        int id, int usuarioId, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        if (await Permissao(id, banco, context, ct) is IResult negado) return negado;
        return await Remover(id, usuarioId, banco, ct, propria: false);
    }

    private static async Task<IResult> Remover(int id, int usuarioId, NpgsqlDataSource banco, CancellationToken ct, bool propria)
    {
        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            """
            SELECT EXISTS (
                SELECT 1 FROM public.tft_resultados res
                JOIN public.tft_lobbies l ON l.id = res.lobby_id
                JOIN public.tft_rodadas ro ON ro.id = l.rodada_id
                WHERE ro.campeonato_id = $1 AND res.usuario_id = $2
            )
            """, id, usuarioId))
        {
            if ((bool)(await comando.ExecuteScalarAsync(ct))!)
            {
                return ArenaHttp.Erro(propria
                    ? "Você já jogou neste torneio; peça a um organizador para sair."
                    : "Este jogador já está em um lobby. Exclua a rodada antes de removê-lo.", 409);
            }
        }

        int removidas;
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "DELETE FROM public.tft_inscricoes WHERE campeonato_id = $1 AND usuario_id = $2", id, usuarioId))
        {
            removidas = await comando.ExecuteNonQueryAsync(ct);
        }

        if (removidas == 0) return ArenaHttp.Erro("Inscrição não encontrada.", 404);

        await AtualizarContagem(conexao, transacao, id, ct);
        await transacao.CommitAsync(ct);
        return Results.Ok(new { mensagem = propria ? "Inscrição cancelada." : "Jogador removido do torneio." });
    }

    private static async Task AtualizarContagem(NpgsqlConnection conexao, NpgsqlTransaction transacao, int id, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(conexao, transacao,
            """
            UPDATE public.campeonatos
            SET equipes_inscritas = (SELECT COUNT(*) FROM public.tft_inscricoes WHERE campeonato_id = $1)
            WHERE id = $1
            """, id);
        await comando.ExecuteNonQueryAsync(ct);
    }

    private static async Task<IResult?> Permissao(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        await using (var comando = ArenaHttp.Comando(banco, "SELECT jogo FROM public.campeonatos WHERE id = $1", id))
        {
            if (await comando.ExecuteScalarAsync(ct) is not string jogo) return ArenaHttp.Erro("Torneio não encontrado.", 404);
            if (jogo != Jogo) return ArenaHttp.Erro("Este campeonato não é de TFT.", 409);
        }

        return await ArenaHttp.PodeGerenciarCampeonato(banco, id, ArenaHttp.UsuarioId(context), ct) switch
        {
            null => ArenaHttp.Erro("Torneio não encontrado.", 404),
            false => ArenaHttp.Erro("Somente um organizador deste torneio pode fazer isso.", 403),
            _ => null
        };
    }

    // Nova rodada: na 1ª os lobbies são sorteados; nas seguintes, os jogadores
    // são distribuídos em "serpentina" pela classificação (1º no lobby 1, 2º no
    // lobby 2, … e volta), para equilibrar os lobbies.
    private static async Task<IResult> GerarRodada(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        if (await Permissao(id, banco, context, ct) is IResult negado) return negado;

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        await using (var trava = ArenaHttp.Comando(conexao, transacao,
            "SELECT 1 FROM public.campeonatos WHERE id = $1 FOR UPDATE", id))
        {
            await trava.ExecuteScalarAsync(ct);
        }

        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            """
            SELECT EXISTS (
                SELECT 1 FROM public.tft_resultados res
                JOIN public.tft_lobbies l ON l.id = res.lobby_id
                JOIN public.tft_rodadas ro ON ro.id = l.rodada_id
                WHERE ro.campeonato_id = $1 AND res.colocacao IS NULL
            )
            """, id))
        {
            if ((bool)(await comando.ExecuteScalarAsync(ct))!)
            {
                return ArenaHttp.Erro("Registre o resultado de todos os lobbies da rodada atual antes de gerar a próxima.", 409);
            }
        }

        // Jogadores na ordem da classificação atual.
        var jogadores = new List<int>();
        int numero;
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            """
            SELECT i.usuario_id
            FROM public.tft_inscricoes i
            LEFT JOIN (
                SELECT res.usuario_id, res.colocacao, ro.numero
                FROM public.tft_resultados res
                JOIN public.tft_lobbies l ON l.id = res.lobby_id
                JOIN public.tft_rodadas ro ON ro.id = l.rodada_id
                WHERE ro.campeonato_id = $1
            ) r ON r.usuario_id = i.usuario_id
            WHERE i.campeonato_id = $1
            GROUP BY i.usuario_id, i.criado_em
            ORDER BY COALESCE(SUM(public.tft_pontos(r.colocacao)), 0) DESC,
                     COUNT(*) FILTER (WHERE r.colocacao <= 4) DESC,
                     COUNT(*) FILTER (WHERE r.colocacao = 1) DESC,
                     i.criado_em
            """, id))
        await using (var leitor = await comando.ExecuteReaderAsync(ct))
        {
            while (await leitor.ReadAsync(ct)) jogadores.Add(leitor.GetInt32(0));
        }

        if (jogadores.Count < 2)
        {
            return ArenaHttp.Erro("São necessários pelo menos 2 jogadores inscritos.", 409);
        }

        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "SELECT COALESCE(MAX(numero), 0) + 1 FROM public.tft_rodadas WHERE campeonato_id = $1", id))
        {
            numero = (int)(await comando.ExecuteScalarAsync(ct))!;
        }

        if (numero > 50) return ArenaHttp.Erro("O limite é de 50 rodadas por torneio.", 409);

        if (numero == 1)
        {
            Random.Shared.Shuffle(System.Runtime.InteropServices.CollectionsMarshal.AsSpan(jogadores));
        }

        var lobbies = DistribuirEmLobbies(jogadores);

        int rodadaId;
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "INSERT INTO public.tft_rodadas (campeonato_id, numero) VALUES ($1, $2) RETURNING id", id, numero))
        {
            rodadaId = (int)(await comando.ExecuteScalarAsync(ct))!;
        }

        for (var i = 0; i < lobbies.Count; i++)
        {
            int lobbyId;
            await using (var comando = ArenaHttp.Comando(conexao, transacao,
                "INSERT INTO public.tft_lobbies (rodada_id, numero) VALUES ($1, $2) RETURNING id", rodadaId, i + 1))
            {
                lobbyId = (int)(await comando.ExecuteScalarAsync(ct))!;
            }

            await using var inserir = ArenaHttp.Comando(conexao, transacao,
                "INSERT INTO public.tft_resultados (lobby_id, usuario_id) SELECT $1, unnest($2::int[])",
                lobbyId, lobbies[i].ToArray());
            await inserir.ExecuteNonQueryAsync(ct);
        }

        // Primeira rodada: o torneio passa a "Em andamento".
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "UPDATE public.campeonatos SET status = 'Em andamento' WHERE id = $1 AND status IN ('Inscrições abertas', 'Inscrições encerradas')",
            id))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);
        return Results.Ok(new
        {
            mensagem = $"Rodada {numero} criada com {lobbies.Count} lobby(s).",
            numero,
            lobbies = lobbies.Count
        });
    }

    // Distribui jogadores já ordenados em lobbies de até 8, em serpentina.
    public static List<List<int>> DistribuirEmLobbies(IReadOnlyList<int> jogadores)
    {
        var quantidade = (int)Math.Ceiling(jogadores.Count / (double)TamanhoLobby);
        var lobbies = Enumerable.Range(0, quantidade).Select(_ => new List<int>()).ToList();

        for (var i = 0; i < jogadores.Count; i++)
        {
            var volta = i / quantidade;
            var posicao = i % quantidade;
            var indice = volta % 2 == 0 ? posicao : quantidade - 1 - posicao;
            lobbies[indice].Add(jogadores[i]);
        }

        return lobbies;
    }

    private static async Task<IResult> ExcluirRodada(
        int id, int numero, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        if (await Permissao(id, banco, context, ct) is IResult negado) return negado;

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            DELETE FROM public.tft_rodadas
            WHERE campeonato_id = $1 AND numero = $2
              AND numero = (SELECT MAX(numero) FROM public.tft_rodadas WHERE campeonato_id = $1)
            """,
            id, numero);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = $"Rodada {numero} excluída." })
            : ArenaHttp.Erro("Só é possível excluir a última rodada.", 409);
    }

    // Ordem = ids dos jogadores do 1º ao último lugar do lobby.
    private static async Task<IResult> RegistrarResultado(
        int lobbyId, ResultadoLobbyRequest dados, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        int campeonatoId;
        await using (var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT ro.campeonato_id
            FROM public.tft_lobbies l JOIN public.tft_rodadas ro ON ro.id = l.rodada_id
            WHERE l.id = $1
            """, lobbyId))
        {
            if (await comando.ExecuteScalarAsync(ct) is not int c) return ArenaHttp.Erro("Lobby não encontrado.", 404);
            campeonatoId = c;
        }

        if (await Permissao(campeonatoId, banco, context, ct) is IResult negado) return negado;

        var ordem = dados.Ordem ?? Array.Empty<int>();

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        var participantes = new HashSet<int>();
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "SELECT usuario_id FROM public.tft_resultados WHERE lobby_id = $1 FOR UPDATE", lobbyId))
        await using (var leitor = await comando.ExecuteReaderAsync(ct))
        {
            while (await leitor.ReadAsync(ct)) participantes.Add(leitor.GetInt32(0));
        }

        if (ordem.Length != participantes.Count || ordem.Distinct().Count() != ordem.Length || !ordem.All(participantes.Contains))
        {
            return ArenaHttp.Erro("Informe a colocação de todos os jogadores do lobby, sem repetir.");
        }

        await using (var limpar = ArenaHttp.Comando(conexao, transacao,
            "UPDATE public.tft_resultados SET colocacao = NULL WHERE lobby_id = $1", lobbyId))
        {
            await limpar.ExecuteNonQueryAsync(ct);
        }

        await using (var gravar = ArenaHttp.Comando(conexao, transacao,
            """
            UPDATE public.tft_resultados r
            SET colocacao = o.posicao
            FROM unnest($2::int[]) WITH ORDINALITY AS o(usuario_id, posicao)
            WHERE r.lobby_id = $1 AND r.usuario_id = o.usuario_id
            """, lobbyId, ordem))
        {
            await gravar.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);
        return Results.Ok(new { mensagem = "Resultado do lobby salvo." });
    }

    // -----------------------------------------------------------------------
    // Ranking geral de TFT (todos os torneios)
    // -----------------------------------------------------------------------
    private static async Task<IResult> Ranking(NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "public, max-age=60";
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT COALESCE(jsonb_agg(t ORDER BY t.pontos DESC, t.media ASC, t.top4 DESC, t.nome), '[]'::jsonb)::text
            FROM (
                SELECT u.id, u.nome,
                       COUNT(DISTINCT ro.campeonato_id)::int AS torneios,
                       COUNT(*)::int AS partidas,
                       SUM(public.tft_pontos(res.colocacao))::int AS pontos,
                       COUNT(*) FILTER (WHERE res.colocacao = 1)::int AS vitorias,
                       COUNT(*) FILTER (WHERE res.colocacao <= 4)::int AS top4,
                       ROUND(AVG(res.colocacao), 2) AS media
                FROM public.tft_resultados res
                JOIN public.tft_lobbies l ON l.id = res.lobby_id
                JOIN public.tft_rodadas ro ON ro.id = l.rodada_id
                JOIN public.usuarios u ON u.id = res.usuario_id AND u.desativado = FALSE
                WHERE res.colocacao IS NOT NULL
                GROUP BY u.id, u.nome
                LIMIT 200
            ) t
            """);
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    // -----------------------------------------------------------------------
    // Composições (Montador)
    // -----------------------------------------------------------------------
    private const string CamposComposicao = """
        jsonb_build_object(
            'id', c.id, 'nome', c.nome, 'mutador', c.mutador, 'unidades', c.unidades,
            'observacoes', c.observacoes, 'publica', c.publica,
            'autor', jsonb_build_object('id', u.id, 'nome', u.nome),
            'criadaEm', c.criada_em, 'atualizadaEm', c.atualizada_em
        )
        """;

    private static async Task<IResult> ComposicoesPublicas(NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            $"""
            SELECT COALESCE(jsonb_agg(x.j ORDER BY x.atualizada_em DESC), '[]'::jsonb)::text
            FROM (
                SELECT {CamposComposicao} AS j, c.atualizada_em
                FROM public.tft_composicoes c JOIN public.usuarios u ON u.id = c.usuario_id
                WHERE c.publica AND u.desativado = FALSE
                ORDER BY c.atualizada_em DESC
                LIMIT 30
            ) x
            """);
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> MinhasComposicoes(NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            $"""
            SELECT COALESCE(jsonb_agg({CamposComposicao} ORDER BY c.atualizada_em DESC), '[]'::jsonb)::text
            FROM public.tft_composicoes c JOIN public.usuarios u ON u.id = c.usuario_id
            WHERE c.usuario_id = $1
            """, ArenaHttp.UsuarioId(context));
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Composicao(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            $"""
            SELECT {CamposComposicao}::text
            FROM public.tft_composicoes c JOIN public.usuarios u ON u.id = c.usuario_id
            WHERE c.id = $1 AND (c.publica OR c.usuario_id = $2)
            """, id, ArenaHttp.UsuarioId(context));
        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Text(json, "application/json")
            : ArenaHttp.Erro("Composição não encontrada.", 404);
    }

    private static (string? Erro, string Nome, string Unidades, string? Observacoes) Validar(ComposicaoRequest dados)
    {
        var nome = (dados.Nome ?? "").Trim();
        if (nome.Length is < 3 or > 60) return ("Dê um nome de 3 a 60 caracteres à composição.", "", "", null);

        var unidades = dados.Unidades ?? Array.Empty<UnidadeComposicao>();
        if (unidades.Length is < 1 or > 13) return ("A composição precisa ter de 1 a 13 unidades no tabuleiro.", "", "", null);

        var ocupadas = new HashSet<(int, int)>();
        var limpas = new List<object>();
        foreach (var u in unidades)
        {
            var id = (u.Id ?? "").Trim();
            if (id.Length is < 2 or > 60 || !IdValido().IsMatch(id)) return ("Unidade inválida na composição.", "", "", null);
            if (u.Linha is < 0 or > 3 || u.Coluna is < 0 or > 6) return ("Posição fora do tabuleiro (4 linhas × 7 colunas).", "", "", null);
            if (!ocupadas.Add((u.Linha, u.Coluna))) return ("Duas unidades na mesma casa do tabuleiro.", "", "", null);
            var itens = (u.Itens ?? Array.Empty<string>()).Select(i => (i ?? "").Trim()).Where(i => i.Length > 0).ToArray();
            if (itens.Length > 3 || itens.Any(i => i.Length > 60 || !IdValido().IsMatch(i))) return ("Cada unidade pode ter até 3 itens.", "", "", null);
            limpas.Add(new { id, linha = u.Linha, coluna = u.Coluna, estrelas = Math.Clamp(u.Estrelas, 1, 3), itens });
        }

        var observacoes = (dados.Observacoes ?? "").Trim();
        if (observacoes.Length > 1000) return ("As observações podem ter até 1000 caracteres.", "", "", null);

        return (null, nome, JsonSerializer.Serialize(limpas), observacoes.Length == 0 ? null : observacoes);
    }

    [GeneratedRegex(@"^[A-Za-z0-9_]+$")]
    private static partial Regex IdValido();

    private static async Task<string> MutadorAtual(ConjuntoTft conjunto, CancellationToken ct)
    {
        var json = await conjunto.Obter(ct);
        if (json is null) return "desconhecido";
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.GetProperty("conjunto").GetProperty("mutador").GetString() ?? "desconhecido";
    }

    private static async Task<IResult> CriarComposicao(
        ComposicaoRequest dados, NpgsqlDataSource banco, ConjuntoTft conjunto, HttpContext context, CancellationToken ct)
    {
        var (erro, nome, unidades, observacoes) = Validar(dados);
        if (erro is not null) return ArenaHttp.Erro(erro);

        var usuarioId = ArenaHttp.UsuarioId(context);

        await using (var contagem = ArenaHttp.Comando(banco,
            "SELECT COUNT(*) FROM public.tft_composicoes WHERE usuario_id = $1", usuarioId))
        {
            if ((long)(await contagem.ExecuteScalarAsync(ct))! >= 50)
                return ArenaHttp.Erro("Você chegou ao limite de 50 composições. Exclua alguma para salvar outra.", 409);
        }

        await using var comando = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.tft_composicoes (usuario_id, nome, mutador, unidades, observacoes, publica)
            VALUES ($1, $2, $3, $4::jsonb, $5, $6)
            RETURNING id
            """,
            usuarioId, nome, await MutadorAtual(conjunto, ct), unidades, (object?)observacoes ?? DBNull.Value, dados.Publica);
        comando.Parameters[4].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Varchar;

        var id = (int)(await comando.ExecuteScalarAsync(ct))!;
        return Results.Ok(new { id, mensagem = "Composição salva." });
    }

    private static async Task<IResult> AtualizarComposicao(
        int id, ComposicaoRequest dados, NpgsqlDataSource banco, ConjuntoTft conjunto, HttpContext context, CancellationToken ct)
    {
        var (erro, nome, unidades, observacoes) = Validar(dados);
        if (erro is not null) return ArenaHttp.Erro(erro);

        await using var comando = ArenaHttp.Comando(banco,
            """
            UPDATE public.tft_composicoes
            SET nome = $3, mutador = $4, unidades = $5::jsonb, observacoes = $6, publica = $7, atualizada_em = now()
            WHERE id = $1 AND usuario_id = $2
            """,
            id, ArenaHttp.UsuarioId(context), nome, await MutadorAtual(conjunto, ct), unidades,
            (object?)observacoes ?? DBNull.Value, dados.Publica);
        comando.Parameters[5].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Varchar;

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { id, mensagem = "Composição atualizada." })
            : ArenaHttp.Erro("Composição não encontrada.", 404);
    }

    private static async Task<IResult> ExcluirComposicao(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);
        var administrador = await ArenaHttp.EhAdministrador(banco, usuarioId, ct);

        await using var comando = ArenaHttp.Comando(banco,
            "DELETE FROM public.tft_composicoes WHERE id = $1 AND (usuario_id = $2 OR $3)",
            id, usuarioId, administrador);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Composição excluída." })
            : ArenaHttp.Erro("Composição não encontrada.", 404);
    }
}
