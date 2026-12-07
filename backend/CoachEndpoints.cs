using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

// Coach ARENA: guias de confronto escritos pelo coach (hoje Katarina no mid),
// dados oficiais do Data Dragon (habilidades, recargas, dicas, skins) e
// agendamento de sessões de coaching.
public static partial class CoachEndpoints
{
    public sealed record CampeaoCoachRequest(string? GuiaGeral, string? Build, string? Status);

    public sealed record BuildRequest(JsonElement? Runas, JsonElement? Itens, JsonElement? Feiticos, string? Habilidades);

    public sealed record SkinRequest(int Num);

    public sealed record GuiaRequest(
        int? Dificuldade, string? Resumo, string? Conteudo, string? Status,
        JsonElement? Runas = null, JsonElement? Itens = null, JsonElement? Feiticos = null, string? Habilidades = null);

    public sealed record AgendamentoRequest(
        int? ServicoId, string? CampeaoId, string? RiotId, string? Elo, string? Discord,
        string? Objetivo, string? Disponibilidade);

    public sealed record RespostaAgendamentoRequest(string? Status, DateTimeOffset? DataMarcada, string? Resposta);

    public sealed record ServicoRequest(
        int? Id, string? Titulo, string? Descricao, int? DuracaoMin, int? PrecoCentavos, bool Ativo, int Ordem);

    private static readonly HttpClient Cliente = new() { Timeout = TimeSpan.FromSeconds(15) };

    private static readonly ConcurrentDictionary<string, (DateTimeOffset Expira, string Json)> CacheDetalhes = new();

    [GeneratedRegex("<br\\s*/?>", RegexOptions.IgnoreCase)]
    private static partial Regex QuebraHtml();

    [GeneratedRegex("<[^>]+>")]
    private static partial Regex TagHtml();

    [GeneratedRegex("^[A-Za-z0-9]{2,40}$")]
    private static partial Regex IdCampeao();

    public static void MapearCoach(this WebApplication app)
    {
        app.MapGet("/api/campeoes/{campeaoId}/detalhes", Detalhes);

        var grupo = app.MapGroup("/api/coach").ComProtecaoDeEscrita();

        grupo.MapGet("", Inicio);
        grupo.MapGet("/campeoes/{campeaoId}", Campeao);
        grupo.MapGet("/campeoes/{campeaoId}/guias/{inimigoId}", Guia);

        grupo.MapPost("/agendamentos", Agendar).RequireAuthorization();
        grupo.MapGet("/agendamentos/meus", MeusAgendamentos).RequireAuthorization();
        grupo.MapPost("/agendamentos/{id:int}/cancelar", Cancelar).RequireAuthorization();

        var admin = app.MapGroup("/api/coach/admin")
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();

        admin.MapPost("/campeoes/{campeaoId}", SalvarCampeao);
        admin.MapPost("/campeoes/{campeaoId}/build", SalvarBuild);
        admin.MapPost("/campeoes/{campeaoId}/skin", SalvarSkin);
        admin.MapPost("/campeoes/{campeaoId}/guias/{inimigoId}", SalvarGuia);
        admin.MapPost("/campeoes/{campeaoId}/guias/{inimigoId}/remover", RemoverGuia);
        admin.MapGet("/agendamentos", ListarAgendamentos);
        admin.MapPost("/agendamentos/{id:int}", ResponderAgendamento);
        admin.MapPost("/servicos", SalvarServico);
        admin.MapPost("/servicos/{id:int}/remover", RemoverServico);
    }

    private static async Task<bool> Admin(HttpContext context, NpgsqlDataSource banco, CancellationToken ct) =>
        await ArenaHttp.EhAdministrador(banco, ArenaHttp.UsuarioId(context), ct);

    // ---------------------------------------------------------------------
    // Data Dragon: detalhes de um campeão (cache de 12 horas)
    // ---------------------------------------------------------------------
    private static string LimparHtml(string? texto) =>
        System.Net.WebUtility.HtmlDecode(TagHtml().Replace(QuebraHtml().Replace(texto ?? "", "\n"), "")).Trim();

    private static async Task<IResult> Detalhes(
        string campeaoId,
        HttpContext context,
        NpgsqlDataSource banco,
        SincronizadorCampeoes sincronizador,
        CancellationToken ct)
    {
        if (!IdCampeao().IsMatch(campeaoId)) return ArenaHttp.Erro("Campeão não encontrado.", 404);

        var falha = await CampeoesEndpoints.PrepararCatalogo(sincronizador, ct);
        if (falha is not null) return falha;

        string id, versao;

        await using (var comando = ArenaHttp.Comando(
            banco,
            "SELECT c.id, c.versao FROM public.lol_campeoes c WHERE lower(c.id) = lower($1)",
            campeaoId))
        {
            await using var leitor = await comando.ExecuteReaderAsync(ct);
            if (!await leitor.ReadAsync(ct)) return ArenaHttp.Erro("Campeão não encontrado.", 404);
            id = leitor.GetString(0);
            versao = leitor.GetString(1);
        }

        context.Response.Headers.CacheControl = "public, max-age=3600";

        var chave = versao + "/" + id;

        if (CacheDetalhes.TryGetValue(chave, out var guardado) && guardado.Expira > DateTimeOffset.UtcNow)
            return Results.Text(guardado.Json, "application/json");

        JsonElement dados;

        try
        {
            var texto = await Cliente.GetStringAsync(
                $"https://ddragon.leagueoflegends.com/cdn/{versao}/data/pt_BR/champion/{id}.json", ct);
            dados = JsonDocument.Parse(texto).RootElement.GetProperty("data").GetProperty(id).Clone();
        }
        catch (Exception ex) when ((ex is HttpRequestException or JsonException or KeyNotFoundException or TaskCanceledException) && !ct.IsCancellationRequested)
        {
            return ArenaHttp.Erro("O Data Dragon não respondeu. Tente novamente em instantes.", 503);
        }

        var cdn = $"https://ddragon.leagueoflegends.com/cdn/{versao}/img";
        var teclas = new[] { "Q", "W", "E", "R" };

        static IEnumerable<string> Lista(JsonElement origem, string nome) =>
            origem.TryGetProperty(nome, out var lista) && lista.ValueKind == JsonValueKind.Array
                ? lista.EnumerateArray().Select(d => LimparHtml(d.GetString())).Where(d => d.Length > 0)
                : Enumerable.Empty<string>();

        var resultado = new
        {
            id,
            versao,
            nome = dados.GetProperty("name").GetString(),
            titulo = dados.GetProperty("title").GetString(),
            tags = dados.GetProperty("tags").EnumerateArray().Select(t => t.GetString()).ToArray(),
            info = new
            {
                ataque = dados.GetProperty("info").GetProperty("attack").GetInt32(),
                defesa = dados.GetProperty("info").GetProperty("defense").GetInt32(),
                magia = dados.GetProperty("info").GetProperty("magic").GetInt32(),
                dificuldade = dados.GetProperty("info").GetProperty("difficulty").GetInt32()
            },
            // Estimativa pelo perfil oficial do campeão (ataque x magia).
            dano = dados.GetProperty("info").GetProperty("magic").GetInt32() > dados.GetProperty("info").GetProperty("attack").GetInt32()
                ? "Mágico" : "Físico",
            imagem = $"{cdn}/champion/{id}.png",
            splash = $"https://ddragon.leagueoflegends.com/cdn/img/champion/splash/{id}_0.jpg",
            passiva = new
            {
                nome = dados.GetProperty("passive").GetProperty("name").GetString(),
                descricao = LimparHtml(dados.GetProperty("passive").GetProperty("description").GetString()),
                imagem = $"{cdn}/passive/{dados.GetProperty("passive").GetProperty("image").GetProperty("full").GetString()}"
            },
            habilidades = dados.GetProperty("spells").EnumerateArray().Select((s, i) => new
            {
                tecla = i < teclas.Length ? teclas[i] : "?",
                nome = s.GetProperty("name").GetString(),
                descricao = LimparHtml(s.GetProperty("description").GetString()),
                recargas = s.TryGetProperty("cooldownBurn", out var cd) ? cd.GetString() : null,
                custo = s.TryGetProperty("costBurn", out var custo) ? custo.GetString() : null,
                alcance = s.TryGetProperty("rangeBurn", out var alcance) ? alcance.GetString() : null,
                imagem = $"{cdn}/spell/{s.GetProperty("image").GetProperty("full").GetString()}"
            }).ToArray(),
            dicasAliado = Lista(dados, "allytips").ToArray(),
            dicasContra = Lista(dados, "enemytips").ToArray(),
            // Somente skins (as cromas têm "parentSkin" e não têm splash própria).
            skins = dados.GetProperty("skins").EnumerateArray()
                .Where(s => !s.TryGetProperty("parentSkin", out _))
                .Select(s => new
            {
                num = s.GetProperty("num").GetInt32(),
                nome = s.GetProperty("name").GetString() == "default"
                    ? dados.GetProperty("name").GetString()
                    : s.GetProperty("name").GetString(),
                splash = $"https://ddragon.leagueoflegends.com/cdn/img/champion/splash/{id}_{s.GetProperty("num").GetInt32()}.jpg"
            }).ToArray()
        };

        var json = JsonSerializer.Serialize(resultado, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        CacheDetalhes[chave] = (DateTimeOffset.UtcNow.AddHours(12), json);

        return Results.Text(json, "application/json");
    }

    // ---------------------------------------------------------------------
    // Páginas públicas
    // ---------------------------------------------------------------------
    private const string SqlServicos = """
        COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', s.id, 'titulo', s.titulo, 'descricao', s.descricao,
                'duracaoMin', s.duracao_min, 'precoCentavos', s.preco_centavos,
                'ativo', s.ativo, 'ordem', s.ordem
            ) ORDER BY s.ordem, s.id)
            FROM public.coach_servicos s
            WHERE s.ativo OR $2::boolean
        ), '[]'::jsonb)
        """;

    private const string SqlLive = """
        (
            SELECT jsonb_build_object('plataforma', t.plataforma, 'canal', t.canal, 'status', t.status, 'titulo', t.titulo)
            FROM public.transmissoes t
            WHERE t.destaque_coach
            ORDER BY t.atualizado_em DESC
            LIMIT 1
        )
        """;

    private static async Task<IResult> Inicio(HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $$"""
            SELECT jsonb_build_object(
                'podeEditar', $2::boolean,
                'logado', $1::int > 0,
                'campeoes', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', k.campeao_id,
                        'rota', k.rota,
                        'status', k.status,
                        'nome', COALESCE(c.nome, k.campeao_id),
                        'guias', (SELECT COUNT(*) FROM public.coach_guias g
                                  WHERE g.campeao_id = k.campeao_id AND (g.status = 'publicado' OR $2::boolean))
                    ) ORDER BY k.ordem, k.campeao_id)
                    FROM public.coach_campeoes k
                    LEFT JOIN public.lol_campeoes c ON c.id = k.campeao_id
                ), '[]'::jsonb),
                'servicos', {{SqlServicos}},
                'live', {{SqlLive}}
            )::text
            """,
            ArenaHttp.UsuarioId(context), await Admin(context, banco, ct));

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Campeao(
        string campeaoId, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $$"""
            SELECT jsonb_build_object(
                'podeEditar', $2::boolean,
                'campeao', jsonb_build_object(
                    'id', k.campeao_id,
                    'rota', k.rota,
                    'status', k.status,
                    'guiaGeral', CASE WHEN k.status = 'publicado' OR $2::boolean THEN k.guia_geral ELSE '' END,
                    'build', CASE WHEN k.status = 'publicado' OR $2::boolean THEN k.build ELSE '' END,
                    'skinNum', k.skin_num,
                    'runas', k.runas,
                    'itens', k.itens,
                    'feiticos', k.feiticos,
                    'habilidades', k.habilidades,
                    'atualizadoEm', k.atualizado_em
                ),
                'coachNome', $3::text,
                'guias', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'inimigoId', g.inimigo_id,
                        'dificuldade', g.dificuldade,
                        'resumo', g.resumo,
                        'status', g.status,
                        'atualizadoEm', g.atualizado_em
                    ))
                    FROM public.coach_guias g
                    WHERE g.campeao_id = k.campeao_id AND (g.status = 'publicado' OR $2::boolean)
                ), '[]'::jsonb),
                'servicos', {{SqlServicos}},
                'live', {{SqlLive}}
            )::text
            FROM public.coach_campeoes k
            WHERE lower(k.campeao_id) = lower($1)
            """,
            campeaoId, await Admin(context, banco, ct),
            context.RequestServices.GetRequiredService<IConfiguration>()["Arena:Coach:Nome"] ?? "Coach");

        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Text(json, "application/json")
            : ArenaHttp.Erro("Este campeão ainda não tem coaching no ARENA.", 404);
    }

    private static async Task<IResult> Guia(
        string campeaoId, string inimigoId, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT jsonb_build_object(
                'inimigoId', g.inimigo_id,
                'dificuldade', g.dificuldade,
                'resumo', g.resumo,
                'conteudo', g.conteudo,
                'runas', g.runas,
                'itens', g.itens,
                'feiticos', g.feiticos,
                'habilidades', g.habilidades,
                'status', g.status,
                'atualizadoEm', g.atualizado_em,
                'autor', u.nome
            )::text
            FROM public.coach_guias g
            LEFT JOIN public.usuarios u ON u.id = g.atualizado_por
            WHERE lower(g.campeao_id) = lower($1) AND lower(g.inimigo_id) = lower($2)
              AND (g.status = 'publicado' OR $3::boolean)
            """,
            campeaoId, inimigoId, await Admin(context, banco, ct));

        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Text(json, "application/json")
            : ArenaHttp.Erro("O coach ainda não escreveu este confronto.", 404);
    }

    // ---------------------------------------------------------------------
    // Edição pelo coach (administrador)
    // ---------------------------------------------------------------------
    private static async Task<IResult> SalvarCampeao(
        string campeaoId, CampeaoCoachRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        var guia = dados.GuiaGeral?.Replace("\r\n", "\n").Trim() ?? "";
        var build = dados.Build?.Replace("\r\n", "\n").Trim() ?? "";
        var status = dados.Status == "publicado" ? "publicado" : "rascunho";

        if (guia.Length > 30_000 || build.Length > 5_000)
            return ArenaHttp.Erro("Texto muito longo (guia até 30 mil caracteres, build até 5 mil).");

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.coach_campeoes
            SET guia_geral = $2, build = $3, status = $4, atualizado_em = NOW()
            WHERE lower(campeao_id) = lower($1)
            """,
            campeaoId, guia, build, status);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = status == "publicado" ? "Guia geral publicado." : "Guia geral salvo como rascunho." })
            : ArenaHttp.Erro("Campeão do coach não encontrado.", 404);
    }

    private static async Task<IResult> SalvarGuia(
        string campeaoId, string inimigoId, GuiaRequest dados,
        HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        var resumo = dados.Resumo?.Trim() ?? "";
        var conteudo = dados.Conteudo?.Replace("\r\n", "\n").Trim() ?? "";
        var status = dados.Status == "publicado" ? "publicado" : "rascunho";

        if (dados.Dificuldade is < 1 or > 5) return ArenaHttp.Erro("A dificuldade vai de 1 a 5.");
        if (resumo.Length > 300) return ArenaHttp.Erro("O resumo deve ter até 300 caracteres.");
        if (conteudo.Length > 20_000) return ArenaHttp.Erro("O guia deve ter até 20 mil caracteres.");
        if (status == "publicado" && conteudo.Length < 20) return ArenaHttp.Erro("Escreva o guia antes de publicar.");

        var build = ValidarBuild(dados.Runas, dados.Itens, dados.Feiticos, dados.Habilidades);
        if (build.Erro is not null) return ArenaHttp.Erro(build.Erro);

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.coach_guias
                (campeao_id, inimigo_id, dificuldade, resumo, conteudo, status, atualizado_por, atualizado_em,
                 runas, itens, feiticos, habilidades)
            SELECT k.campeao_id, c.id, $3, $4, $5, $6, $7, NOW(), $8::jsonb, $9::jsonb, $10::jsonb, $11
            FROM public.coach_campeoes k
            JOIN public.lol_campeoes c ON lower(c.id) = lower($2)
            WHERE lower(k.campeao_id) = lower($1)
            ON CONFLICT (campeao_id, inimigo_id) DO UPDATE
                SET dificuldade = EXCLUDED.dificuldade, resumo = EXCLUDED.resumo,
                    conteudo = EXCLUDED.conteudo, status = EXCLUDED.status,
                    atualizado_por = EXCLUDED.atualizado_por, atualizado_em = NOW(),
                    runas = EXCLUDED.runas, itens = EXCLUDED.itens,
                    feiticos = EXCLUDED.feiticos, habilidades = EXCLUDED.habilidades
            """,
            campeaoId, inimigoId,
            dados.Dificuldade is int d ? (object)(short)d : DBNull.Value,
            resumo, conteudo, status, ArenaHttp.UsuarioId(context),
            build.Runas, build.Itens, build.Feiticos, build.Habilidades);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = status == "publicado" ? "Guia publicado." : "Guia salvo como rascunho." })
            : ArenaHttp.Erro("Campeão não encontrado.", 404);
    }

    private static object Jsonb(JsonElement? valor, JsonValueKind tipo, int maximo, string nome, ref string? erro)
    {
        if (valor is not { } v || v.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return DBNull.Value;

        var texto = v.GetRawText();

        if (v.ValueKind != tipo || texto.Length > maximo)
        {
            erro ??= $"Dados de {nome} inválidos.";
            return DBNull.Value;
        }

        return texto;
    }

    private static (object Runas, object Itens, object Feiticos, string Habilidades, string? Erro) ValidarBuild(
        JsonElement? runas, JsonElement? itens, JsonElement? feiticos, string? habilidades)
    {
        string? erro = null;
        var r = Jsonb(runas, JsonValueKind.Object, 2000, "runas", ref erro);
        var i = Jsonb(itens, JsonValueKind.Object, 4000, "itens", ref erro);
        var f = Jsonb(feiticos, JsonValueKind.Array, 300, "feitiços", ref erro);
        var h = (habilidades ?? "").Trim().ToUpperInvariant();

        if (h.Length > 0 && !OrdemHabilidades().IsMatch(h))
            erro ??= "Ordem de habilidades inválida (use, por exemplo, Q > E > W).";

        return (r, i, f, h, erro);
    }

    [GeneratedRegex(@"^[QWE] > [QWE] > [QWE]$")]
    private static partial Regex OrdemHabilidades();

    private static async Task<IResult> SalvarBuild(
        string campeaoId, BuildRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        var build = ValidarBuild(dados.Runas, dados.Itens, dados.Feiticos, dados.Habilidades);
        if (build.Erro is not null) return ArenaHttp.Erro(build.Erro);

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.coach_campeoes
            SET runas = $2::jsonb, itens = $3::jsonb, feiticos = $4::jsonb, habilidades = $5, atualizado_em = NOW()
            WHERE lower(campeao_id) = lower($1)
            """,
            campeaoId, build.Runas, build.Itens, build.Feiticos, build.Habilidades);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Build salva." })
            : ArenaHttp.Erro("Campeão do coach não encontrado.", 404);
    }

    private static async Task<IResult> SalvarSkin(
        string campeaoId, SkinRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        if (dados.Num is < 0 or > 999) return ArenaHttp.Erro("Skin inválida.");

        await using var comando = ArenaHttp.Comando(
            banco,
            "UPDATE public.coach_campeoes SET skin_num = $2 WHERE lower(campeao_id) = lower($1)",
            campeaoId, (short)dados.Num);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Skin em uso atualizada." })
            : ArenaHttp.Erro("Campeão do coach não encontrado.", 404);
    }

    private static async Task<IResult> RemoverGuia(
        string campeaoId, string inimigoId, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            "DELETE FROM public.coach_guias WHERE lower(campeao_id) = lower($1) AND lower(inimigo_id) = lower($2)",
            campeaoId, inimigoId);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Guia removido." })
            : ArenaHttp.Erro("Guia não encontrado.", 404);
    }

    // ---------------------------------------------------------------------
    // Agendamentos
    // ---------------------------------------------------------------------
    private static async Task<IResult> Agendar(
        AgendamentoRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        EnviadorEmail email,
        CancellationToken ct)
    {
        if (await PlataformaEndpoints.ExigirEmailVerificado(context, banco, ct) is IResult bloqueio)
            return bloqueio;

        var usuarioId = ArenaHttp.UsuarioId(context);
        var riotId = dados.RiotId?.Trim() ?? "";
        var elo = dados.Elo?.Trim() ?? "";
        var discord = dados.Discord?.Trim() ?? "";
        var objetivo = dados.Objetivo?.Trim() ?? "";
        var disponibilidade = dados.Disponibilidade?.Trim() ?? "";
        var campeao = dados.CampeaoId?.Trim() ?? "";

        var erros = new Dictionary<string, string[]>();
        if (riotId.Length is < 3 or > 100 || !riotId.Contains('#'))
            erros["riotId"] = new[] { "Informe o Riot ID completo, como Nome#BR1." };
        if (elo.Length > 40) erros["elo"] = new[] { "O elo deve ter até 40 caracteres." };
        if (discord.Length > 60) erros["discord"] = new[] { "O Discord deve ter até 60 caracteres." };
        if (objetivo.Length is < 10 or > 1500) erros["objetivo"] = new[] { "Conte o seu objetivo em 10 a 1500 caracteres." };
        if (disponibilidade.Length is < 5 or > 500) erros["disponibilidade"] = new[] { "Informe dias e horários disponíveis." };
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        string nome, enderecoUsuario, nomeServico;
        int id;

        await using (var conferir = ArenaHttp.Comando(
            banco,
            """
            SELECT
                (SELECT COUNT(*) FROM public.coach_agendamentos
                 WHERE usuario_id = $1 AND status IN ('pendente', 'confirmado')),
                EXISTS (SELECT 1 FROM public.coach_campeoes WHERE lower(campeao_id) = lower($2)),
                ($3::int IS NULL OR EXISTS (SELECT 1 FROM public.coach_servicos WHERE id = $3::int AND ativo)),
                (SELECT nome FROM public.usuarios WHERE id = $1),
                (SELECT email FROM public.usuarios WHERE id = $1),
                COALESCE((SELECT titulo FROM public.coach_servicos WHERE id = $3::int), 'Coaching')
            """,
            usuarioId, campeao, (object?)dados.ServicoId ?? DBNull.Value))
        {
            await using var leitor = await conferir.ExecuteReaderAsync(ct);
            await leitor.ReadAsync(ct);

            if (leitor.GetInt64(0) >= 2)
                return ArenaHttp.Erro("Você já tem dois pedidos em aberto. Aguarde a resposta do coach.", 409);
            if (!leitor.GetBoolean(1)) return ArenaHttp.Erro("Escolha um campeão do coach.");
            if (!leitor.GetBoolean(2)) return ArenaHttp.Erro("Modalidade indisponível.");

            nome = leitor.GetString(3);
            enderecoUsuario = leitor.GetString(4);
            nomeServico = leitor.GetString(5);
        }

        await using (var criar = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.coach_agendamentos
                (usuario_id, servico_id, campeao_id, riot_id, elo, discord, objetivo, disponibilidade)
            SELECT $1, $2, k.campeao_id, $4, $5, $6, $7, $8
            FROM public.coach_campeoes k WHERE lower(k.campeao_id) = lower($3)
            RETURNING id
            """,
            usuarioId, (object?)dados.ServicoId ?? DBNull.Value, campeao, riotId, elo, discord, objetivo, disponibilidade))
        {
            id = (int)(await criar.ExecuteScalarAsync(ct))!;
        }

        await PlataformaEndpoints.NotificarAdministradores(
            banco, "coach", "Novo pedido de coaching",
            $"{nome} ({riotId}) pediu {nomeServico} de {campeao}.", "/admin?aba=coach", ct);

        if (email.Atendimento is string caixa)
        {
            await email.TentarEnviar(
                caixa,
                $"[ARENA Coach #{id}] {nome} — {nomeServico}",
                $"Novo pedido de coaching.\n\n" +
                $"Jogador: {nome} ({enderecoUsuario})\nRiot ID: {riotId}\nElo: {elo}\nDiscord: {discord}\n" +
                $"Campeão: {campeao}\nModalidade: {nomeServico}\n\n" +
                $"Objetivo:\n{objetivo}\n\nDisponibilidade:\n{disponibilidade}",
                ct,
                responderPara: enderecoUsuario,
                botao: ("Responder no painel", ArenaHttp.SitePrincipal + "/admin?aba=coach"));
        }

        await email.TentarEnviar(
            enderecoUsuario,
            "Recebemos o seu pedido de coaching",
            $"Olá, {nome}!\n\nRecebemos o seu pedido de {nomeServico} ({campeao}). " +
            "O coach vai responder com a data e as condições da sessão.\n\n" +
            "Atendimento: segunda a sexta, das 10h às 22h (horário de Brasília).",
            ct,
            botao: ("Ver meus pedidos", ArenaHttp.SitePrincipal + "/coach#meus-pedidos"));

        return Results.Json(new { id, mensagem = "Pedido enviado! O coach vai responder pelo ARENA e por e-mail." },
            statusCode: StatusCodes.Status201Created);
    }

    private const string SqlAgendamento = """
        jsonb_build_object(
            'id', a.id,
            'campeaoId', a.campeao_id,
            'servico', s.titulo,
            'precoCentavos', s.preco_centavos,
            'duracaoMin', s.duracao_min,
            'riotId', a.riot_id,
            'elo', a.elo,
            'discord', a.discord,
            'objetivo', a.objetivo,
            'disponibilidade', a.disponibilidade,
            'status', a.status,
            'dataMarcada', a.data_marcada,
            'resposta', a.resposta,
            'criadoEm', a.criado_em,
            'atualizadoEm', a.atualizado_em,
            'usuario', jsonb_build_object('id', u.id, 'nome', u.nome)
        )
        """;

    private static async Task<IResult> MeusAgendamentos(HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $$"""
            SELECT COALESCE(jsonb_agg({{SqlAgendamento}} ORDER BY a.criado_em DESC), '[]'::jsonb)::text
            FROM public.coach_agendamentos a
            JOIN public.usuarios u ON u.id = a.usuario_id
            LEFT JOIN public.coach_servicos s ON s.id = a.servico_id
            WHERE a.usuario_id = $1
            """,
            ArenaHttp.UsuarioId(context));

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Cancelar(int id, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.coach_agendamentos
            SET status = 'cancelado', atualizado_em = NOW()
            WHERE id = $1 AND usuario_id = $2 AND status IN ('pendente', 'confirmado')
            """,
            id, ArenaHttp.UsuarioId(context));

        if (await comando.ExecuteNonQueryAsync(ct) == 0)
            return ArenaHttp.Erro("Este pedido não pode mais ser cancelado.");

        await PlataformaEndpoints.NotificarAdministradores(
            banco, "coach", "Pedido de coaching cancelado", $"O pedido #{id} foi cancelado pelo jogador.",
            "/admin?aba=coach", ct);

        return Results.Ok(new { mensagem = "Pedido cancelado." });
    }

    private static async Task<IResult> ListarAgendamentos(string? status, NpgsqlDataSource banco, CancellationToken ct)
    {
        var filtro = status is "pendente" or "confirmado" or "recusado" or "concluido" or "cancelado" ? status : null;

        await using var comando = ArenaHttp.Comando(
            banco,
            $$"""
            SELECT jsonb_build_object(
                'agendamentos', COALESCE(jsonb_agg({{SqlAgendamento}}
                    ORDER BY (a.status = 'pendente') DESC, a.data_marcada NULLS LAST, a.criado_em DESC), '[]'::jsonb)
            )::text
            FROM public.coach_agendamentos a
            JOIN public.usuarios u ON u.id = a.usuario_id
            LEFT JOIN public.coach_servicos s ON s.id = a.servico_id
            WHERE $1::varchar IS NULL OR a.status = $1::varchar
            """,
            (object?)filtro ?? DBNull.Value);

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> ResponderAgendamento(
        int id,
        RespostaAgendamentoRequest dados,
        NpgsqlDataSource banco,
        EnviadorEmail email,
        CancellationToken ct)
    {
        var status = dados.Status;
        var resposta = dados.Resposta?.Trim() ?? "";

        if (status is not ("confirmado" or "recusado" or "concluido" or "pendente"))
            return ArenaHttp.Erro("Status inválido.");
        if (status == "confirmado" && dados.DataMarcada is null)
            return ArenaHttp.Erro("Informe a data e o horário da sessão para confirmar.");
        if (resposta.Length > 1500)
            return ArenaHttp.Erro("A mensagem deve ter até 1500 caracteres.");

        int usuarioId;
        string nome, endereco, campeao;

        await using (var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.coach_agendamentos a
            SET status = $2,
                data_marcada = COALESCE($3, a.data_marcada),
                resposta = $4,
                atualizado_em = NOW()
            FROM public.usuarios u
            WHERE a.id = $1 AND u.id = a.usuario_id
            RETURNING a.usuario_id, u.nome, u.email, a.campeao_id
            """,
            id, status, (object?)dados.DataMarcada?.ToUniversalTime() ?? DBNull.Value, resposta))
        {
            await using var leitor = await comando.ExecuteReaderAsync(ct);
            if (!await leitor.ReadAsync(ct)) return ArenaHttp.Erro("Pedido não encontrado.", 404);

            usuarioId = leitor.GetInt32(0);
            nome = leitor.GetString(1);
            endereco = leitor.GetString(2);
            campeao = leitor.GetString(3);
        }

        var quando = dados.DataMarcada is { } data
            ? TimeZoneInfo.ConvertTime(data, BrasilFuso()).ToString("dd/MM/yyyy 'às' HH:mm")
            : null;

        var (titulo, texto) = status switch
        {
            "confirmado" => ("Coaching confirmado", $"Sessão de {campeao} marcada para {quando} (horário de Brasília)."),
            "recusado" => ("Pedido de coaching não aceito", "O coach não pôde aceitar este pedido."),
            "concluido" => ("Sessão de coaching concluída", "Obrigado! Bons jogos."),
            _ => ("Pedido de coaching em análise", "O coach voltou o pedido para análise.")
        };

        await PlataformaEndpoints.Notificar(banco, usuarioId, "coach", titulo, texto, "/coach#meus-pedidos", ct);

        await email.TentarEnviar(
            endereco,
            titulo,
            $"Olá, {nome}!\n\n{texto}" + (resposta.Length > 0 ? $"\n\nMensagem do coach:\n{resposta}" : ""),
            ct,
            responderPara: email.Atendimento,
            botao: ("Ver no ARENA", ArenaHttp.SitePrincipal + "/coach#meus-pedidos"));

        return Results.Ok(new { mensagem = "Pedido atualizado e jogador avisado." });
    }

    private static TimeZoneInfo BrasilFuso()
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById("America/Sao_Paulo"); }
        catch (TimeZoneNotFoundException) { return TimeZoneInfo.CreateCustomTimeZone("BRT", TimeSpan.FromHours(-3), "BRT", "BRT"); }
    }

    private static async Task<IResult> SalvarServico(ServicoRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        var titulo = dados.Titulo?.Trim() ?? "";
        var descricao = dados.Descricao?.Trim() ?? "";

        if (titulo.Length is < 3 or > 80) return ArenaHttp.Erro("O título deve ter entre 3 e 80 caracteres.");
        if (descricao.Length > 500) return ArenaHttp.Erro("A descrição deve ter até 500 caracteres.");
        if (dados.DuracaoMin is < 10 or > 600) return ArenaHttp.Erro("A duração deve estar entre 10 e 600 minutos.");
        if (dados.PrecoCentavos is < 0 or > 10_000_000) return ArenaHttp.Erro("Preço inválido.");

        var duracao = dados.DuracaoMin is int d ? (object)(short)d : DBNull.Value;
        var preco = (object?)dados.PrecoCentavos ?? DBNull.Value;
        var ordem = (short)Math.Clamp(dados.Ordem, 0, 999);

        await using var comando = dados.Id is int id
            ? ArenaHttp.Comando(
                banco,
                """
                UPDATE public.coach_servicos
                SET titulo = $2, descricao = $3, duracao_min = $4, preco_centavos = $5, ativo = $6, ordem = $7
                WHERE id = $1
                RETURNING id
                """,
                id, titulo, descricao, duracao, preco, dados.Ativo, ordem)
            : ArenaHttp.Comando(
                banco,
                """
                INSERT INTO public.coach_servicos (titulo, descricao, duracao_min, preco_centavos, ativo, ordem)
                VALUES ($1, $2, $3, $4, $5, $6)
                RETURNING id
                """,
                titulo, descricao, duracao, preco, dados.Ativo, ordem);

        return await comando.ExecuteScalarAsync(ct) is int salvo
            ? Results.Ok(new { id = salvo, mensagem = "Modalidade salva." })
            : ArenaHttp.Erro("Modalidade não encontrada.", 404);
    }

    private static async Task<IResult> RemoverServico(int id, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco, "DELETE FROM public.coach_servicos WHERE id = $1", id);
        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Modalidade removida." })
            : ArenaHttp.Erro("Modalidade não encontrada.", 404);
    }
}
