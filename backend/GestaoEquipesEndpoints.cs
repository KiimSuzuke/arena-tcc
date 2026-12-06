using Npgsql;

namespace Arena.Api;

// Gestão de equipes pelo capitão e perfil competitivo público da equipe.
public static class GestaoEquipesEndpoints
{
    public sealed record EditarEquipeRequest(string? Nome, string? Sigla);

    public sealed record ConfirmacaoRequest(string? Confirmacao);

    public sealed record CapitaoRequest(int UsuarioId);

    public sealed record PosicaoIntegrante(int UsuarioId, string? Posicao);

    public sealed record PosicoesRequest(PosicaoIntegrante[]? Posicoes);

    public static void MapearGestaoEquipes(this WebApplication app)
    {
        app.MapGet("/api/equipes/{id:int}/perfil", Perfil);

        var grupo = app
            .MapGroup("/api/equipes/{id:int}/gestao")
            .RequireAuthorization()
            .ComProtecaoDeEscrita();

        grupo.MapPost("/editar", Editar);
        grupo.MapPost("/excluir", Excluir);
        grupo.MapPost("/integrantes/{usuarioId:int}/remover", RemoverIntegrante);
        grupo.MapPost("/sair", Sair);
        grupo.MapPost("/capitao", TransferirCapitao);
        grupo.MapPost("/posicoes", DefinirPosicoes);
    }

    // Trava a equipe e confirma que o usuário é o capitão.
    private static async Task<IResult?> ExigirCapitao(
        NpgsqlConnection conexao, NpgsqlTransaction transacao,
        int equipeId, int usuarioId, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT capitao_id FROM public.equipes WHERE id = $1 FOR UPDATE",
            equipeId
        );

        return await comando.ExecuteScalarAsync(ct) switch
        {
            null => ArenaHttp.Erro("Time não encontrado.", 404),
            int capitao when capitao == usuarioId => null,
            _ => ArenaHttp.Erro("Somente o capitão pode gerenciar este time.", 403)
        };
    }

    private static async Task<IResult> Perfil(
        int id, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";

        const string sql = """
            SELECT jsonb_build_object(
                'id', e.id,
                'integrantes', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'usuarioId', u.id, 'nome', u.nome, 'posicao', i.posicao,
                            'capitao', u.id = e.capitao_id,
                            'temFoto', u.foto_png IS NOT NULL
                        )
                        ORDER BY array_position(ARRAY['TOP','JGL','MID','AD','SUP']::varchar[], i.posicao) NULLS LAST, u.nome
                    )
                    FROM public.equipe_integrantes i
                    JOIN public.usuarios u ON u.id = i.usuario_id
                    WHERE i.equipe_id = e.id AND u.desativado = FALSE
                ), '[]'::jsonb),
                'resumo', (
                    SELECT jsonb_build_object(
                        'partidas', COUNT(*),
                        'vitorias', COUNT(*) FILTER (WHERE p.vencedora_id = e.id),
                        'derrotas', COUNT(*) FILTER (WHERE p.vencedora_id IS NOT NULL AND p.vencedora_id <> e.id)
                    )
                    FROM public.campeonato_partidas p
                    WHERE p.status = 'finalizada' AND e.id IN (p.equipe_a_id, p.equipe_b_id)
                ),
                'campeonatos', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object('id', c.id, 'nome', c.nome, 'status', c.status)
                        ORDER BY c.id DESC
                    )
                    FROM public.campeonato_inscricoes ci
                    JOIN public.campeonatos c ON c.id = ci.campeonato_id
                    WHERE ci.equipe_id = e.id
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
                                'rodada', p.rodada,
                                'inicioEm', p.inicio_em,
                                'status', p.status,
                                'formatoSerie', p.formato_serie,
                                'adversario', jsonb_build_object('id', adv.id, 'nome', adv.nome, 'sigla', adv.sigla),
                                'resultado', CASE
                                    WHEN p.vencedora_id IS NULL THEN NULL
                                    WHEN p.vencedora_id = e.id THEN 'vitoria'
                                    ELSE 'derrota' END
                            ) AS item
                        FROM public.campeonato_partidas p
                        JOIN public.campeonatos c ON c.id = p.campeonato_id
                        JOIN public.equipes adv
                            ON adv.id = CASE WHEN p.equipe_a_id = e.id THEN p.equipe_b_id ELSE p.equipe_a_id END
                        WHERE e.id IN (p.equipe_a_id, p.equipe_b_id)
                        ORDER BY p.inicio_em DESC NULLS LAST, p.id DESC
                        LIMIT 50
                    ) AS lista
                ), '[]'::jsonb)
            )::text
            FROM public.equipes e
            WHERE e.id = $1
            """;

        await using var comando = ArenaHttp.Comando(banco, sql, id);

        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Content(json, "application/json")
            : ArenaHttp.Erro("Time não encontrado.", 404);
    }

    private static async Task<IResult> Editar(
        int id, EditarEquipeRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        var nome = dados.Nome?.Trim() ?? "";
        var sigla = dados.Sigla?.Trim().ToUpperInvariant() ?? "";
        var erros = new Dictionary<string, string[]>();

        // Mesmas regras da criação do time (Program.cs).
        if (nome.Length is < 3 or > 80)
            erros["nome"] = new[] { "O nome do time deve ter entre 3 e 80 caracteres." };

        if (sigla.Length is < 2 or > 5 || !sigla.All(c => c is >= 'A' and <= 'Z' or >= '0' and <= '9'))
            erros["sigla"] = new[] { "A sigla deve ter entre 2 e 5 letras ou números, sem espaços." };

        if (erros.Count > 0) return Results.ValidationProblem(erros);

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        if (await ExigirCapitao(conexao, transacao, id, ArenaHttp.UsuarioId(context), ct) is IResult negado)
            return negado;

        await using var comando = ArenaHttp.Comando(
            conexao, transacao,
            "UPDATE public.equipes SET nome = $2, sigla = $3 WHERE id = $1",
            id, nome, sigla
        );

        try
        {
            await comando.ExecuteNonQueryAsync(ct);
            await transacao.CommitAsync(ct);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return ArenaHttp.Erro("Já existe um time com esse nome.", 409);
        }

        return Results.Ok(new { mensagem = "Time atualizado." });
    }

    // Exclui somente times sem histórico competitivo (inscrições, partidas,
    // estatísticas ou jogos). Times com histórico devem ser mantidos.
    private static async Task<IResult> Excluir(
        int id, ConfirmacaoRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        if (await ExigirCapitao(conexao, transacao, id, ArenaHttp.UsuarioId(context), ct) is IResult negado)
            return negado;

        await using (var ler = ArenaHttp.Comando(
            conexao, transacao, "SELECT nome FROM public.equipes WHERE id = $1", id))
        {
            if (!string.Equals((string?)await ler.ExecuteScalarAsync(ct), dados.Confirmacao?.Trim(), StringComparison.Ordinal))
                return ArenaHttp.Erro("Digite o nome exato do time para confirmar a exclusão.");
        }

        await using (var historico = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT
                EXISTS (SELECT 1 FROM public.campeonato_inscricoes WHERE equipe_id = $1)
                OR EXISTS (SELECT 1 FROM public.campeonato_partidas WHERE $1 IN (equipe_a_id, equipe_b_id))
                OR EXISTS (SELECT 1 FROM public.arena_desempenhos WHERE equipe_id = $1)
            """,
            id))
        {
            if (await historico.ExecuteScalarAsync(ct) is true)
                return ArenaHttp.Erro(
                    "Este time tem inscrições ou partidas registradas e não pode ser excluído.",
                    409
                );
        }

        foreach (var sql in new[]
        {
            "DELETE FROM public.equipe_candidaturas WHERE equipe_id = $1",
            "DELETE FROM public.chaves_capitao WHERE equipe_id = $1",
            "DELETE FROM public.equipe_integrantes WHERE equipe_id = $1",
            "DELETE FROM public.equipes WHERE id = $1"
        })
        {
            await using var comando = ArenaHttp.Comando(conexao, transacao, sql, id);
            await comando.ExecuteNonQueryAsync(ct);
        }

        try
        {
            await transacao.CommitAsync(ct);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            return ArenaHttp.Erro("Existem outros registros ligados a este time.", 409);
        }

        return Results.Ok(new { mensagem = "Time excluído." });
    }

    private static async Task<IResult> Desligar(
        NpgsqlConnection conexao, NpgsqlTransaction transacao,
        int equipeId, int usuarioId, CancellationToken ct)
    {
        await using (var remover = ArenaHttp.Comando(
            conexao, transacao,
            """
            DELETE FROM public.equipe_integrantes
            WHERE equipe_id = $1 AND usuario_id = $2
            RETURNING usuario_id
            """,
            equipeId, usuarioId))
        {
            if (await remover.ExecuteScalarAsync(ct) is not int)
                return ArenaHttp.Erro("Esta pessoa não faz parte do time.", 404);
        }

        // Permite uma nova candidatura no futuro.
        await using (var candidatura = ArenaHttp.Comando(
            conexao, transacao,
            "DELETE FROM public.equipe_candidaturas WHERE equipe_id = $1 AND usuario_id = $2",
            equipeId, usuarioId))
        {
            await candidatura.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);
        return Results.Ok(new { mensagem = "Integrante removido do time." });
    }

    private static async Task<IResult> RemoverIntegrante(
        int id, int usuarioId, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        var capitao = ArenaHttp.UsuarioId(context);

        if (usuarioId == capitao)
            return ArenaHttp.Erro("Transfira a capitania antes de sair do time.", 409);

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        if (await ExigirCapitao(conexao, transacao, id, capitao, ct) is IResult negado)
            return negado;

        return await Desligar(conexao, transacao, id, usuarioId, ct);
    }

    private static async Task<IResult> Sair(
        int id, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        await using (var capitao = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT capitao_id FROM public.equipes WHERE id = $1 FOR UPDATE",
            id))
        {
            var resultado = await capitao.ExecuteScalarAsync(ct);

            if (resultado is null) return ArenaHttp.Erro("Time não encontrado.", 404);

            if (resultado is int c && c == usuarioId)
                return ArenaHttp.Erro("Você é o capitão. Transfira a capitania antes de sair.", 409);
        }

        return await Desligar(conexao, transacao, id, usuarioId, ct);
    }

    private static async Task<IResult> TransferirCapitao(
        int id, CapitaoRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        if (await ExigirCapitao(conexao, transacao, id, ArenaHttp.UsuarioId(context), ct) is IResult negado)
            return negado;

        await using var comando = ArenaHttp.Comando(
            conexao, transacao,
            """
            UPDATE public.equipes e
            SET capitao_id = $2
            WHERE e.id = $1
              AND EXISTS (
                  SELECT 1
                  FROM public.equipe_integrantes i
                  JOIN public.usuarios u ON u.id = i.usuario_id
                  WHERE i.equipe_id = e.id AND i.usuario_id = $2 AND u.desativado = FALSE
              )
            RETURNING e.id
            """,
            id, dados.UsuarioId
        );

        if (await comando.ExecuteScalarAsync(ct) is not int)
            return ArenaHttp.Erro("O novo capitão precisa ser integrante ativo do time.");

        await transacao.CommitAsync(ct);
        return Results.Ok(new { mensagem = "Capitania transferida." });
    }

    // Recebe o elenco completo: cada integrante com uma posição ou null.
    private static async Task<IResult> DefinirPosicoes(
        int id, PosicoesRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        var lista = dados.Posicoes ?? Array.Empty<PosicaoIntegrante>();
        var normalizadas = new List<(int UsuarioId, string? Posicao)>();

        foreach (var item in lista)
        {
            var posicao = string.IsNullOrWhiteSpace(item.Posicao)
                ? null
                : item.Posicao.Trim().ToUpperInvariant();

            if (posicao is not null && !ArenaHttp.Posicoes.Contains(posicao))
                return ArenaHttp.Erro("Use apenas TOP, JGL, MID, AD ou SUP.");

            normalizadas.Add((item.UsuarioId, posicao));
        }

        if (normalizadas.Where(p => p.Posicao is not null).GroupBy(p => p.Posicao).Any(g => g.Count() > 1))
            return ArenaHttp.Erro("Cada posição pode ter apenas um titular.");

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        if (await ExigirCapitao(conexao, transacao, id, ArenaHttp.UsuarioId(context), ct) is IResult negado)
            return negado;

        await using (var limpar = ArenaHttp.Comando(
            conexao, transacao,
            "UPDATE public.equipe_integrantes SET posicao = NULL WHERE equipe_id = $1",
            id))
        {
            await limpar.ExecuteNonQueryAsync(ct);
        }

        foreach (var (usuarioId, posicao) in normalizadas.Where(p => p.Posicao is not null))
        {
            await using var definir = ArenaHttp.Comando(
                conexao, transacao,
                """
                UPDATE public.equipe_integrantes
                SET posicao = $3
                WHERE equipe_id = $1 AND usuario_id = $2
                RETURNING usuario_id
                """,
                id, usuarioId, posicao!
            );

            if (await definir.ExecuteScalarAsync(ct) is not int)
                return ArenaHttp.Erro("Um dos jogadores não faz parte do time.");
        }

        await transacao.CommitAsync(ct);
        return Results.Ok(new { mensagem = "Posições do elenco salvas." });
    }
}
