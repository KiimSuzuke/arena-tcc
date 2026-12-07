using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

// Transmissões ao vivo (Twitch ou YouTube) ligadas, opcionalmente, a um
// campeonato ou a uma partida. Administradores gerenciam todas; organizadores
// gerenciam as do próprio campeonato.
public static partial class TransmissoesEndpoints
{
    public sealed record TransmissaoRequest(
        string? Titulo, string? Descricao, string? Plataforma, string? Canal,
        int? CampeonatoId, int? PartidaId, DateTimeOffset? InicioPrevisto, bool DestaqueCoach);

    public sealed record StatusRequest(string? Status);

    public sealed record FixarRequest(bool Fixada);

    [GeneratedRegex(@"^[A-Za-z0-9_]{3,25}$")]
    private static partial Regex CanalTwitch();

    [GeneratedRegex(@"^[A-Za-z0-9_-]{11}$")]
    private static partial Regex VideoYoutube();

    public static void MapearTransmissoes(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/transmissoes").ComProtecaoDeEscrita();

        grupo.MapGet("", Listar);
        grupo.MapPost("", Criar).RequireAuthorization();
        grupo.MapPost("/{id:int}", Atualizar).RequireAuthorization();
        grupo.MapPost("/{id:int}/status", MudarStatus).RequireAuthorization();
        grupo.MapPost("/{id:int}/remover", Remover).RequireAuthorization();
        grupo.MapPost("/{id:int}/fixar", Fixar).RequireAuthorization();
    }

    // Aceita o nome do canal, o id do vídeo ou o link completo.
    public static string? NormalizarCanal(string plataforma, string? entrada)
    {
        var texto = entrada?.Trim() ?? "";
        if (texto.Length is 0 or > 300) return null;

        if (plataforma == "twitch")
        {
            if (Uri.TryCreate(texto, UriKind.Absolute, out var uri) && uri.Host.EndsWith("twitch.tv"))
                texto = uri.AbsolutePath.Trim('/').Split('/')[0];

            return CanalTwitch().IsMatch(texto) ? texto.ToLowerInvariant() : null;
        }

        if (Uri.TryCreate(texto, UriKind.Absolute, out var link))
        {
            var host = link.Host.Replace("www.", "").Replace("m.", "");
            var partes = link.AbsolutePath.Trim('/').Split('/');

            texto = host switch
            {
                "youtu.be" => partes[0],
                "youtube.com" when partes[0] == "watch" =>
                    System.Web.HttpUtility.ParseQueryString(link.Query)["v"] ?? "",
                "youtube.com" when partes.Length > 1 && partes[0] is "live" or "embed" or "shorts" => partes[1],
                _ => ""
            };
        }

        return VideoYoutube().IsMatch(texto) ? texto : null;
    }

    [GeneratedRegex(@"^@[A-Za-z0-9._-]{3,30}$")]
    private static partial Regex HandleYoutube();

    [GeneratedRegex(@"^UC[A-Za-z0-9_-]{22}$")]
    private static partial Regex CanalYoutube();

    // Twitch: canal. YouTube: @canal ou UC... (monitorados) ou um vídeo.
    public static string? NormalizarCanalLive(string plataforma, string? entrada)
    {
        if (plataforma == "twitch") return NormalizarCanal("twitch", entrada);

        var texto = entrada?.Trim() ?? "";

        if (Uri.TryCreate(texto, UriKind.Absolute, out var uri) && uri.Host.Replace("www.", "").Replace("m.", "") == "youtube.com")
        {
            var partes = uri.AbsolutePath.Trim('/').Split('/');
            if (partes[0].StartsWith('@')) texto = partes[0];
            else if (partes[0] == "channel" && partes.Length > 1) texto = partes[1];
        }

        if (HandleYoutube().IsMatch(texto) || CanalYoutube().IsMatch(texto)) return texto;
        if (!texto.StartsWith('@') && HandleYoutube().IsMatch("@" + texto) && texto.Length != 11) return "@" + texto;

        return NormalizarCanal("youtube", entrada);
    }

    private static async Task<bool> PodeGerenciar(
        NpgsqlDataSource banco, int usuarioId, int? campeonatoId, CancellationToken ct)
    {
        if (await ArenaHttp.EhAdministrador(banco, usuarioId, ct)) return true;
        if (campeonatoId is not int id) return false;
        return await ArenaHttp.PodeGerenciarCampeonato(banco, id, usuarioId, ct) == true;
    }

    private static async Task<IResult> Listar(
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            WITH t AS (
                SELECT jsonb_build_object(
                    'id', t.id,
                    'titulo', t.titulo,
                    'descricao', t.descricao,
                    'plataforma', t.plataforma,
                    'canal', t.canal,
                    'status', t.status,
                    'inicioPrevisto', t.inicio_previsto,
                    'destaqueCoach', t.destaque_coach,
                    'fixada', t.fixada,
                    'videoLive', t.video_live,
                    'tituloLive', t.titulo_live,
                    'aoVivoDesde', t.ao_vivo_desde,
                    'verificadoEm', t.verificado_em,
                    'campeonato', CASE WHEN c.id IS NULL THEN NULL
                        ELSE jsonb_build_object('id', c.id, 'nome', c.nome) END,
                    'partida', CASE WHEN p.id IS NULL THEN NULL
                        ELSE jsonb_build_object(
                            'id', p.id, 'rodada', p.rodada,
                            'equipeA', ea.nome, 'equipeB', eb.nome) END,
                    'podeGerenciar', $2 OR EXISTS (
                        SELECT 1 FROM public.campeonato_organizadores o
                        WHERE o.campeonato_id = t.campeonato_id AND o.usuario_id = $1)
                ) AS dados, t.status, t.inicio_previsto, t.atualizado_em, t.fixada
                FROM public.transmissoes t
                LEFT JOIN public.campeonatos c ON c.id = t.campeonato_id
                LEFT JOIN public.campeonato_partidas p ON p.id = t.partida_id
                LEFT JOIN public.equipes ea ON ea.id = p.equipe_a_id
                LEFT JOIN public.equipes eb ON eb.id = p.equipe_b_id
            )
            SELECT jsonb_build_object(
                'podeCriar', $2 OR EXISTS (SELECT 1 FROM public.campeonato_organizadores WHERE usuario_id = $1),
                'aoVivo', COALESCE((SELECT jsonb_agg(dados ORDER BY fixada DESC, atualizado_em DESC) FROM t WHERE status = 'ao_vivo'), '[]'::jsonb),
                'fixada', (SELECT dados FROM t WHERE fixada ORDER BY atualizado_em DESC LIMIT 1),
                'agendadas', COALESCE((SELECT jsonb_agg(dados ORDER BY fixada DESC, inicio_previsto NULLS LAST) FROM t WHERE status = 'agendada'), '[]'::jsonb),
                'encerradas', COALESCE((
                    SELECT jsonb_agg(dados ORDER BY COALESCE(inicio_previsto, atualizado_em) DESC)
                    FROM (SELECT * FROM t WHERE status = 'encerrada'
                          ORDER BY COALESCE(inicio_previsto, atualizado_em) DESC LIMIT 24) e
                ), '[]'::jsonb),
                'campeonatos', CASE WHEN $1 > 0 THEN COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome) ORDER BY c.id DESC)
                    FROM public.campeonatos c
                    WHERE $2 OR EXISTS (
                        SELECT 1 FROM public.campeonato_organizadores o
                        WHERE o.campeonato_id = c.id AND o.usuario_id = $1)
                ), '[]'::jsonb) ELSE '[]'::jsonb END
            )::text
            """,
            ArenaHttp.UsuarioId(context),
            await ArenaHttp.EhAdministrador(banco, ArenaHttp.UsuarioId(context), ct));

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static (Dictionary<string, string[]> Erros, string Titulo, string Descricao, string Plataforma, string Canal)
        Validar(TransmissaoRequest dados)
    {
        var erros = new Dictionary<string, string[]>();
        var titulo = dados.Titulo?.Trim() ?? "";
        var descricao = dados.Descricao?.Trim() ?? "";
        var plataforma = dados.Plataforma == "youtube" ? "youtube" : "twitch";
        var canal = NormalizarCanalLive(plataforma, dados.Canal);

        if (titulo.Length is < 3 or > 120) erros["titulo"] = new[] { "O título deve ter entre 3 e 120 caracteres." };
        if (descricao.Length > 500) erros["descricao"] = new[] { "A descrição deve ter até 500 caracteres." };
        if (canal is null)
        {
            erros["canal"] = new[]
            {
                plataforma == "twitch"
                    ? "Informe o canal da Twitch (ex.: twitch.tv/seucanal)."
                    : "Informe o canal do YouTube (ex.: youtube.com/@seucanal) ou o link de um vídeo."
            };
        }

        return (erros, titulo, descricao, plataforma, canal ?? "");
    }

    private static async Task<IResult?> ValidarVinculos(
        NpgsqlDataSource banco, TransmissaoRequest dados, CancellationToken ct)
    {
        if (dados.PartidaId is int partida)
        {
            await using var comando = ArenaHttp.Comando(
                banco,
                "SELECT campeonato_id FROM public.campeonato_partidas WHERE id = $1",
                partida);

            if (await comando.ExecuteScalarAsync(ct) is not int campeonato || (dados.CampeonatoId is int c && c != campeonato))
                return ArenaHttp.Erro("A partida não pertence ao campeonato escolhido.");
        }

        return null;
    }

    private static async Task<IResult> Criar(
        TransmissaoRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);

        if (!await PodeGerenciar(banco, usuarioId, dados.CampeonatoId, ct))
            return ArenaHttp.Erro("Somente administradores e organizadores do campeonato cadastram transmissões.", 403);

        var (erros, titulo, descricao, plataforma, canal) = Validar(dados);
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        if (await ValidarVinculos(banco, dados, ct) is IResult invalido) return invalido;

        var destaque = dados.DestaqueCoach && await ArenaHttp.EhAdministrador(banco, usuarioId, ct);

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.transmissoes
                (titulo, descricao, plataforma, canal, campeonato_id, partida_id, inicio_previsto, destaque_coach, criado_por)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING id
            """,
            titulo, descricao, plataforma, canal,
            (object?)dados.CampeonatoId ?? DBNull.Value,
            (object?)dados.PartidaId ?? DBNull.Value,
            (object?)dados.InicioPrevisto?.ToUniversalTime() ?? DBNull.Value,
            destaque, usuarioId);

        var id = (int)(await comando.ExecuteScalarAsync(ct))!;

        if (destaque) await DesmarcarOutrosDestaques(banco, id, ct);

        await Verificar(context, id);

        return Results.Json(new { id, mensagem = "Transmissão cadastrada." }, statusCode: StatusCodes.Status201Created);
    }

    private static async Task DesmarcarOutrosDestaques(NpgsqlDataSource banco, int id, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            "UPDATE public.transmissoes SET destaque_coach = FALSE WHERE id <> $1 AND destaque_coach",
            id);
        await comando.ExecuteNonQueryAsync(ct);
    }

    private static async Task<int?> CampeonatoDa(NpgsqlDataSource banco, int id, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco, "SELECT COALESCE(campeonato_id, 0) FROM public.transmissoes WHERE id = $1", id);
        return await comando.ExecuteScalarAsync(ct) as int?;
    }

    private static async Task<IResult> Atualizar(
        int id,
        TransmissaoRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);
        var atual = await CampeonatoDa(banco, id, ct);
        if (atual is null) return ArenaHttp.Erro("Transmissão não encontrada.", 404);

        if (!await PodeGerenciar(banco, usuarioId, atual == 0 ? null : atual, ct) ||
            !await PodeGerenciar(banco, usuarioId, dados.CampeonatoId, ct))
        {
            return ArenaHttp.Erro("Você não pode editar esta transmissão.", 403);
        }

        var (erros, titulo, descricao, plataforma, canal) = Validar(dados);
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        if (await ValidarVinculos(banco, dados, ct) is IResult invalido) return invalido;

        var destaque = dados.DestaqueCoach && await ArenaHttp.EhAdministrador(banco, usuarioId, ct);

        await using (var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.transmissoes
            SET titulo = $2, descricao = $3, plataforma = $4, canal = $5, campeonato_id = $6,
                partida_id = $7, inicio_previsto = $8, destaque_coach = $9, atualizado_em = NOW()
            WHERE id = $1
            """,
            id, titulo, descricao, plataforma, canal,
            (object?)dados.CampeonatoId ?? DBNull.Value,
            (object?)dados.PartidaId ?? DBNull.Value,
            (object?)dados.InicioPrevisto?.ToUniversalTime() ?? DBNull.Value,
            destaque))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }

        if (destaque) await DesmarcarOutrosDestaques(banco, id, ct);

        await Verificar(context, id);

        return Results.Ok(new { mensagem = "Transmissão atualizada." });
    }

    private static async Task<IResult> MudarStatus(
        int id,
        StatusRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        if (dados.Status is not ("agendada" or "ao_vivo" or "encerrada"))
            return ArenaHttp.Erro("Status inválido.");

        var campeonato = await CampeonatoDa(banco, id, ct);
        if (campeonato is null) return ArenaHttp.Erro("Transmissão não encontrada.", 404);

        if (!await PodeGerenciar(banco, ArenaHttp.UsuarioId(context), campeonato == 0 ? null : campeonato, ct))
            return ArenaHttp.Erro("Você não pode alterar esta transmissão.", 403);

        await using (var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.transmissoes
            SET status = $2, atualizado_em = NOW()
            WHERE id = $1
            """,
            id, dados.Status))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }

        // Ao vivo: avisa organizadores e elencos inscritos no campeonato.
        if (dados.Status == "ao_vivo" && campeonato > 0)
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
                id, campeonato.Value);

            await avisar.ExecuteNonQueryAsync(ct);
        }

        return Results.Ok(new
        {
            mensagem = dados.Status switch
            {
                "ao_vivo" => "Transmissão marcada como ao vivo.",
                "encerrada" => "Transmissão encerrada.",
                _ => "Transmissão reagendada."
            }
        });
    }

    private static async Task<IResult> Fixar(
        int id,
        FixarRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var campeonato = await CampeonatoDa(banco, id, ct);
        if (campeonato is null) return ArenaHttp.Erro("Transmissão não encontrada.", 404);

        if (!await PodeGerenciar(banco, ArenaHttp.UsuarioId(context), campeonato == 0 ? null : campeonato, ct))
            return ArenaHttp.Erro("Você não pode alterar esta transmissão.", 403);

        // Só uma transmissão fixada por vez.
        await using var comando = ArenaHttp.Comando(
            banco,
            "UPDATE public.transmissoes SET fixada = CASE WHEN id = $1 THEN $2 ELSE FALSE END WHERE id = $1 OR fixada",
            id, dados.Fixada);
        await comando.ExecuteNonQueryAsync(ct);

        return Results.Ok(new { mensagem = dados.Fixada ? "Transmissão fixada no topo." : "Transmissão desafixada." });
    }

    private static async Task Verificar(HttpContext context, int id)
    {
        var verificador = context.RequestServices.GetRequiredService<VerificadorLives>();
        using var limite = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        limite.CancelAfter(TimeSpan.FromSeconds(10));

        try
        {
            await verificador.VerificarTodas(limite.Token, id);
        }
        catch (OperationCanceledException)
        {
            // A verificação automática tenta de novo em até 2 minutos.
        }
    }

    private static async Task<IResult> Remover(
        int id,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var campeonato = await CampeonatoDa(banco, id, ct);
        if (campeonato is null) return ArenaHttp.Erro("Transmissão não encontrada.", 404);

        if (!await PodeGerenciar(banco, ArenaHttp.UsuarioId(context), campeonato == 0 ? null : campeonato, ct))
            return ArenaHttp.Erro("Você não pode remover esta transmissão.", 403);

        await using var comando = ArenaHttp.Comando(banco, "DELETE FROM public.transmissoes WHERE id = $1", id);
        await comando.ExecuteNonQueryAsync(ct);

        return Results.Ok(new { mensagem = "Transmissão removida." });
    }
}
