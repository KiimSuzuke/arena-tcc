using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

public sealed record NomeRequest(string? Nome);
public sealed record ServidorRequest(string? Nome, string? Cor);
public sealed record CanalRequest(string? Nome, string? Tipo, string? Topico);
public sealed record LobbyEnqueteRequest(string? Pergunta, string[]? Opcoes, int Horas = 24, bool Multipla = false);
public sealed record LobbyMensagemRequest(string? Texto, long? RespondeA, long[]? Anexos = null, LobbyEnqueteRequest? Enquete = null);
public sealed record ReacaoRequest(string? Emoji);
public sealed record StatusRequest(string? Status);
public sealed record VozEstadoRequest(bool Mudo, bool Surdo, bool Tela, bool Camera);
public sealed record SinalRequest(int Para, string? Sala, JsonElement Dados);

// ARENA Lobby: amigos, conversas diretas, servidores com canais de texto e
// de voz, reações, "digitando" e presença. Voz e tela por WebRTC (o servidor
// só repassa a sinalização). Tudo exige login.
public static partial class LobbyEndpoints
{
    private static readonly HashSet<string> StatusValidos = new() { "online", "ausente", "ocupado", "invisivel" };

    private const string MensagemJson =
        """
        jsonb_build_object(
            'id', m.id,
            'chave', CASE WHEN m.canal_id IS NOT NULL THEN 'c' || m.canal_id ELSE 'd' || m.direta_id END,
            'servidorId', (SELECT c.servidor_id FROM public.lobby_canais c WHERE c.id = m.canal_id),
            'autor', jsonb_build_object('id', u.id, 'nome', u.nome, 'temFoto', u.foto_png IS NOT NULL,
                                        'elite', EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = u.id AND ea.ate > now()),
                                        'estiloNome', (SELECT p.estilo_nome FROM public.lobby_perfis p WHERE p.usuario_id = u.id AND p.estilo_nome <> 'padrao'
                                                         AND EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = u.id AND ea.ate > now()))),
            'texto', m.texto, 'criadaEm', m.criada_em, 'editadaEm', m.editada_em,
            'fixada', m.fixada_em IS NOT NULL,
            'enquete', (SELECT jsonb_build_object(
                            'pergunta', e.pergunta, 'multipla', e.multipla, 'terminaEm', e.termina_em,
                            'encerrada', e.termina_em <= now(),
                            'opcoes', (SELECT jsonb_agg(jsonb_build_object(
                                           'texto', o.texto,
                                           'votos', COALESCE((SELECT jsonb_agg(v.usuario_id ORDER BY v.usuario_id)
                                                              FROM public.lobby_votos v
                                                              WHERE v.mensagem_id = e.mensagem_id AND v.opcao = o.i - 1), '[]'::jsonb)
                                       ) ORDER BY o.i)
                                       FROM unnest(e.opcoes) WITH ORDINALITY AS o(texto, i)))
                        FROM public.lobby_enquetes e WHERE e.mensagem_id = m.id),
            'anexos', COALESCE((
                SELECT jsonb_agg(jsonb_build_object('id', a.id, 'nome', a.nome, 'tipo', a.tipo, 'tamanho', a.tamanho,
                                                    'largura', a.largura, 'altura', a.altura) ORDER BY a.id)
                FROM public.lobby_anexos a WHERE a.mensagem_id = m.id
            ), '[]'::jsonb),
            'respondeA', (SELECT jsonb_build_object('id', r.id, 'texto', left(r.texto, 140), 'autor', ru.nome)
                          FROM public.lobby_mensagens r JOIN public.usuarios ru ON ru.id = r.autor_id
                          WHERE r.id = m.responde_a),
            'reacoes', COALESCE((
                SELECT jsonb_agg(jsonb_build_object('emoji', x.emoji, 'usuarios', x.usuarios) ORDER BY x.primeiro)
                FROM (SELECT emoji, jsonb_agg(usuario_id ORDER BY usuario_id) AS usuarios, MIN(usuario_id) AS primeiro
                      FROM public.lobby_reacoes WHERE mensagem_id = m.id GROUP BY emoji) x
            ), '[]'::jsonb)
        )
        """;

    public static void MapearLobby(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/lobby").RequireAuthorization().ComProtecaoDeEscrita();

        grupo.MapGet("/estado", Estado);
        grupo.MapGet("/eventos", Eventos);
        grupo.MapPost("/status", DefinirStatus);
        grupo.MapGet("/usuarios", BuscarUsuarios);
        grupo.MapGet("/avatar/{id:int}", Avatar);

        grupo.MapPost("/amigos/{id:int}", PedirAmizade);
        grupo.MapPost("/amigos/{id:int}/aceitar", AceitarAmizade);
        grupo.MapPost("/amigos/{id:int}/remover", RemoverAmizade);

        grupo.MapPost("/diretas/{usuarioId:int}", AbrirDireta);

        grupo.MapPost("/servidores", CriarServidor);
        grupo.MapGet("/servidores/{id:int}", Servidor);
        grupo.MapPost("/servidores/{id:int}/editar", EditarServidor);
        grupo.MapPost("/servidores/{id:int}/sair", SairServidor);
        grupo.MapPost("/servidores/{id:int}/excluir", ExcluirServidor);
        grupo.MapPost("/servidores/{id:int}/convite/novo", NovoConvite);
        grupo.MapPost("/servidores/{id:int}/canais", CriarCanal);
        grupo.MapPost("/canais/{id:int}/excluir", ExcluirCanal);
        grupo.MapGet("/convites/{codigo}", VerConvite);
        grupo.MapPost("/convites/{codigo}", EntrarPorConvite);

        grupo.MapGet("/conversas/{chave}/mensagens", Mensagens);
        grupo.MapPost("/conversas/{chave}/mensagens", EnviarMensagem).RequireRateLimiting("lobby");
        grupo.MapPost("/conversas/{chave}/lida", MarcarLida);
        grupo.MapPost("/conversas/{chave}/digitando", Digitando);
        grupo.MapPost("/mensagens/{id:long}/editar", EditarMensagem);
        grupo.MapPost("/mensagens/{id:long}/excluir", ExcluirMensagem);
        grupo.MapPost("/mensagens/{id:long}/reacoes", Reagir);

        grupo.MapPost("/voz/{sala}/entrar", EntrarVoz);
        grupo.MapPost("/voz/{sala}/sair", SairVoz);
        grupo.MapPost("/voz/{sala}/estado", EstadoVoz);
        grupo.MapPost("/voz/sinal", Sinal).RequireRateLimiting("lobby-sinal");

        MapearRecursos(grupo);
    }

    // ------------------------------------------------------------------
    // Acesso e destinatários
    // ------------------------------------------------------------------
    [GeneratedRegex(@"^(c|d)(\d{1,9})$")]
    private static partial Regex ChaveValida();

    // Chave "c12" (canal 12) ou "d5" (direta 5): devolve os ids de quem pode
    // ver, ou null se a pessoa não tem acesso.
    private static async Task<List<int>?> Participantes(
        NpgsqlDataSource banco, string chave, int usuarioId, CancellationToken ct, bool exigirTexto = false)
    {
        // Canais de voz também têm bate-papo (como no Discord): exigirTexto
        // ficou só por compatibilidade com quem chama.
        _ = exigirTexto;
        var m = ChaveValida().Match(chave);
        if (!m.Success) return null;
        var id = int.Parse(m.Groups[2].Value);

        var sql = m.Groups[1].Value == "c"
            ? $"""
              SELECT lm.usuario_id
              FROM public.lobby_canais c
              JOIN public.lobby_membros lm ON lm.servidor_id = c.servidor_id
              WHERE c.id = $1
                AND EXISTS (SELECT 1 FROM public.lobby_membros eu WHERE eu.servidor_id = c.servidor_id AND eu.usuario_id = $2)
              """
            : """
              SELECT unnest(ARRAY[d.usuario_a, d.usuario_b])
              FROM public.lobby_diretas d
              WHERE d.id = $1 AND $2 IN (d.usuario_a, d.usuario_b)
              """;

        var lista = new List<int>();
        await using var comando = ArenaHttp.Comando(banco, sql, id, usuarioId);
        await using var leitor = await comando.ExecuteReaderAsync(ct);
        while (await leitor.ReadAsync(ct)) lista.Add(leitor.GetInt32(0));
        return lista.Count == 0 ? null : lista;
    }

    // Quem deve saber da presença de alguém: amigos e colegas de servidor.
    private static async Task<List<int>> Relacionados(NpgsqlDataSource banco, int usuarioId, CancellationToken ct)
    {
        var lista = new List<int>();
        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT CASE WHEN a.usuario_a = $1 THEN a.usuario_b ELSE a.usuario_a END
            FROM public.amizades a WHERE $1 IN (a.usuario_a, a.usuario_b) AND a.status = 'aceita'
            UNION
            SELECT outro.usuario_id
            FROM public.lobby_membros eu JOIN public.lobby_membros outro ON outro.servidor_id = eu.servidor_id
            WHERE eu.usuario_id = $1 AND outro.usuario_id <> $1
            """, usuarioId);
        await using var leitor = await comando.ExecuteReaderAsync(ct);
        while (await leitor.ReadAsync(ct)) lista.Add(leitor.GetInt32(0));
        return lista;
    }

    private static async Task<List<int>> MembrosDoServidor(NpgsqlDataSource banco, int servidorId, CancellationToken ct)
    {
        var lista = new List<int>();
        await using var comando = ArenaHttp.Comando(banco,
            "SELECT usuario_id FROM public.lobby_membros WHERE servidor_id = $1", servidorId);
        await using var leitor = await comando.ExecuteReaderAsync(ct);
        while (await leitor.ReadAsync(ct)) lista.Add(leitor.GetInt32(0));
        return lista;
    }

    private static async Task<string?> Papel(NpgsqlDataSource banco, int servidorId, int usuarioId, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            "SELECT papel FROM public.lobby_membros WHERE servidor_id = $1 AND usuario_id = $2", servidorId, usuarioId);
        return await comando.ExecuteScalarAsync(ct) as string;
    }

    private static async Task AvisarPresenca(NpgsqlDataSource banco, CanalLobby canal, int usuarioId, CancellationToken ct)
    {
        var relacionados = await Relacionados(banco, usuarioId, ct);
        canal.Enviar(relacionados.Append(usuarioId), new { tipo = "presenca", usuarioId, status = canal.Presenca(usuarioId) });
    }

    private static object VozJson(CanalLobby.EstadoVoz v) =>
        new { usuarioId = v.UsuarioId, mudo = v.Mudo, surdo = v.Surdo, tela = v.Tela, camera = v.Camera };

    private static string NovoCodigo() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(8))
            .Replace('+', 'x').Replace('/', 'y').TrimEnd('=')[..10];

    // ------------------------------------------------------------------
    // Estado inicial e eventos
    // ------------------------------------------------------------------
    private static async Task<IResult> Estado(NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);

        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT jsonb_build_object(
                'eu', (SELECT jsonb_build_object('id', u.id, 'nome', u.nome, 'temFoto', u.foto_png IS NOT NULL, 'elite', EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = u.id AND ea.ate > now()))
                       FROM public.usuarios u WHERE u.id = $1),
                'amizades', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'usuario', jsonb_build_object('id', o.id, 'nome', o.nome, 'temFoto', o.foto_png IS NOT NULL, 'elite', EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = o.id AND ea.ate > now())),
                        'status', a.status,
                        'enviada', a.solicitante = $1,
                        'desde', COALESCE(a.aceita_em, a.criada_em)) ORDER BY o.nome)
                    FROM public.amizades a
                    JOIN public.usuarios o ON o.id = CASE WHEN a.usuario_a = $1 THEN a.usuario_b ELSE a.usuario_a END
                    WHERE $1 IN (a.usuario_a, a.usuario_b) AND o.desativado = FALSE
                ), '[]'::jsonb),
                'diretas', COALESCE((
                    SELECT jsonb_agg(x.j ORDER BY x.ultima DESC NULLS LAST)
                    FROM (
                        SELECT jsonb_build_object(
                            'id', d.id, 'chave', 'd' || d.id,
                            'usuario', jsonb_build_object('id', o.id, 'nome', o.nome, 'temFoto', o.foto_png IS NOT NULL, 'elite', EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = o.id AND ea.ate > now())),
                            'ultimaMensagem', (SELECT jsonb_build_object('texto', left(m.texto, 80), 'criadaEm', m.criada_em, 'autorId', m.autor_id)
                                               FROM public.lobby_mensagens m WHERE m.direta_id = d.id ORDER BY m.id DESC LIMIT 1),
                            'naoLidas', (SELECT COUNT(*) FROM public.lobby_mensagens m
                                         WHERE m.direta_id = d.id AND m.autor_id <> $1
                                           AND m.id > COALESCE((SELECT l.ultima_lida FROM public.lobby_leituras l
                                                                WHERE l.usuario_id = $1 AND l.chave = 'd' || d.id), 0))
                        ) AS j,
                        (SELECT MAX(m.id) FROM public.lobby_mensagens m WHERE m.direta_id = d.id) AS ultima
                        FROM public.lobby_diretas d
                        JOIN public.usuarios o ON o.id = CASE WHEN d.usuario_a = $1 THEN d.usuario_b ELSE d.usuario_a END
                        WHERE $1 IN (d.usuario_a, d.usuario_b)
                    ) x
                ), '[]'::jsonb),
                'servidores', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', s.id, 'nome', s.nome, 'cor', s.cor, 'papel', lm.papel,
                        'naoLidas', (SELECT COUNT(*) FROM public.lobby_mensagens m
                                     JOIN public.lobby_canais c ON c.id = m.canal_id
                                     WHERE c.servidor_id = s.id AND m.autor_id <> $1
                                       AND m.id > COALESCE((SELECT l.ultima_lida FROM public.lobby_leituras l
                                                            WHERE l.usuario_id = $1 AND l.chave = 'c' || c.id), 0))
                    ) ORDER BY lm.entrou_em)
                    FROM public.lobby_membros lm JOIN public.lobby_servidores s ON s.id = lm.servidor_id
                    WHERE lm.usuario_id = $1
                ), '[]'::jsonb),
                'bloqueados', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', o.id, 'nome', o.nome, 'temFoto', o.foto_png IS NOT NULL) ORDER BY o.nome)
                    FROM public.lobby_bloqueios bq JOIN public.usuarios o ON o.id = bq.bloqueado_id
                    WHERE bq.usuario_id = $1
                ), '[]'::jsonb),
                'silenciados', COALESCE((
                    SELECT jsonb_agg(si.alvo ORDER BY si.alvo) FROM public.lobby_silenciados si WHERE si.usuario_id = $1
                ), '[]'::jsonb)
            )::text
            """, eu);

        // Clone: o JSON é escrito depois que o método termina (o documento já foi liberado).
        using var documento = JsonDocument.Parse((string)(await comando.ExecuteScalarAsync(ct))!);
        var raiz = documento.RootElement.Clone();

        // Presença de amigos e contatos (em memória).
        var presencas = new Dictionary<string, string>();
        foreach (var a in raiz.GetProperty("amizades").EnumerateArray())
        {
            var id = a.GetProperty("usuario").GetProperty("id").GetInt32();
            presencas[id.ToString()] = canal.Presenca(id);
        }
        foreach (var d in raiz.GetProperty("diretas").EnumerateArray())
        {
            var id = d.GetProperty("usuario").GetProperty("id").GetInt32();
            presencas[id.ToString()] = canal.Presenca(id);
        }

        var servidores = raiz.GetProperty("servidores").EnumerateArray().Select(s => s.GetProperty("id").GetInt32()).ToHashSet();
        var diretas = raiz.GetProperty("diretas").EnumerateArray().Select(d => d.GetProperty("id").GetInt32()).ToHashSet();

        // Salas de voz visíveis: canais dos meus servidores e minhas diretas.
        var canaisDeVoz = new HashSet<string>();
        if (servidores.Count > 0)
        {
            await using var canais = ArenaHttp.Comando(banco,
                "SELECT 'c' || id FROM public.lobby_canais WHERE tipo = 'voz' AND servidor_id = ANY($1)", servidores.ToArray());
            await using var leitor = await canais.ExecuteReaderAsync(ct);
            while (await leitor.ReadAsync(ct)) canaisDeVoz.Add(leitor.GetString(0));
        }
        var voz = canal.Salas(s => canaisDeVoz.Contains(s) || (s.StartsWith('d') && int.TryParse(s[1..], out var d) && diretas.Contains(d)))
            .ToDictionary(s => s.Key, s => s.Value.Select(VozJson).ToList());

        return Results.Json(new
        {
            eu = raiz.GetProperty("eu"),
            status = canal.StatusEscolhido(eu),
            amizades = raiz.GetProperty("amizades"),
            diretas = raiz.GetProperty("diretas"),
            servidores = raiz.GetProperty("servidores"),
            bloqueados = raiz.GetProperty("bloqueados"),
            silenciados = raiz.GetProperty("silenciados"),
            presencas,
            voz
        });
    }

    private static async Task Eventos(
        HttpContext context, NpgsqlDataSource banco, CanalLobby canal, ILoggerFactory logs, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var (ouvinte, chegou) = canal.Conectar(eu);
        if (chegou) await AvisarPresenca(banco, canal, eu, CancellationToken.None);

        try
        {
            await SuporteCanal.Transmitir(context, ouvinte.Reader, ct);
        }
        finally
        {
            var (saiu, salas) = canal.Desconectar(eu, ouvinte);
            if (saiu)
            {
                try
                {
                    await AvisarPresenca(banco, canal, eu, CancellationToken.None);
                    foreach (var sala in salas) await AvisarSala(banco, canal, sala, eu, CancellationToken.None);
                }
                catch (Exception ex) when (ex is NpgsqlException or InvalidOperationException)
                {
                    logs.CreateLogger("Lobby").LogWarning("Falha ao avisar a saída de {Id}: {Erro}", eu, ex.Message);
                }
            }
        }
    }

    private static async Task<IResult> DefinirStatus(
        StatusRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var status = dados.Status?.Trim().ToLowerInvariant() ?? "";
        if (!StatusValidos.Contains(status)) return ArenaHttp.Erro("Status inválido.");
        var eu = ArenaHttp.UsuarioId(context);
        canal.DefinirStatus(eu, status);
        await AvisarPresenca(banco, canal, eu, ct);
        return Results.Ok(new { status });
    }

    private static async Task<IResult> BuscarUsuarios(string? q, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var termo = (q ?? "").Trim();
        if (termo.Length < 2) return Results.Json(Array.Empty<object>());
        var eu = ArenaHttp.UsuarioId(context);

        // "Nome#12" procura pelo número; senão, pelo nome.
        var id = 0;
        var cerquilha = termo.LastIndexOf('#');
        if (cerquilha > 0 && int.TryParse(termo[(cerquilha + 1)..], out var porId)) id = porId;

        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT COALESCE(jsonb_agg(jsonb_build_object('id', u.id, 'nome', u.nome, 'temFoto', u.foto_png IS NOT NULL, 'elite', EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = u.id AND ea.ate > now()))), '[]'::jsonb)::text
            FROM (
                SELECT * FROM public.usuarios
                WHERE desativado = FALSE AND id <> $1
                  AND ($3 > 0 AND id = $3 OR $3 = 0 AND (nome ILIKE '%' || $2 || '%'))
                ORDER BY nome
                LIMIT 10
            ) u
            """, eu, termo, id);
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Avatar(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            "SELECT foto_png FROM public.usuarios WHERE id = $1 AND desativado = FALSE", id);
        if (await comando.ExecuteScalarAsync(ct) is not byte[] foto) return Results.NotFound();
        context.Response.Headers.CacheControl = "private, max-age=600";
        return Results.File(foto, "image/png");
    }

    // ------------------------------------------------------------------
    // Amizades
    // ------------------------------------------------------------------
    private static async Task<IResult> PedirAmizade(
        int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (id == eu) return ArenaHttp.Erro("Você não pode adicionar a si mesmo.");

        await using (var existe = ArenaHttp.Comando(banco,
            "SELECT 1 FROM public.usuarios WHERE id = $1 AND desativado = FALSE", id))
        {
            if (await existe.ExecuteScalarAsync(ct) is null) return ArenaHttp.Erro("Pessoa não encontrada.", 404);
        }
        if (await Bloqueado(banco, eu, id, ct)) return ArenaHttp.Erro("Não foi possível enviar o pedido de amizade.", 403);

        var (a, b) = eu < id ? (eu, id) : (id, eu);

        // Privacidade de quem recebe (não vale para aceitar um pedido que ela mesma mandou).
        await using (var regra = ArenaHttp.Comando(banco,
            """
            SELECT p.pedidos_de,
                   EXISTS (SELECT 1 FROM public.amizades WHERE usuario_a = $3 AND usuario_b = $4),
                   EXISTS (SELECT 1 FROM public.lobby_membros x JOIN public.lobby_membros y ON y.servidor_id = x.servidor_id
                           WHERE x.usuario_id = $1 AND y.usuario_id = $2)
            FROM public.lobby_privacidade p WHERE p.usuario_id = $2
            """, eu, id, a, b))
        await using (var leitor = await regra.ExecuteReaderAsync(ct))
        {
            if (await leitor.ReadAsync(ct) && !leitor.GetBoolean(1))
            {
                var pedidosDe = leitor.GetString(0);
                if (pedidosDe == "ninguem") return ArenaHttp.Erro("Esta pessoa não está aceitando pedidos de amizade.", 403);
                if (pedidosDe == "servidores" && !leitor.GetBoolean(2))
                    return ArenaHttp.Erro("Esta pessoa só aceita pedidos de quem está num servidor em comum.", 403);
            }
        }
        await using var comando = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.amizades (usuario_a, usuario_b, solicitante) VALUES ($1, $2, $3)
            ON CONFLICT (usuario_a, usuario_b) DO UPDATE
            SET status = CASE WHEN amizades.status = 'pendente' AND amizades.solicitante <> $3 THEN 'aceita' ELSE amizades.status END,
                aceita_em = CASE WHEN amizades.status = 'pendente' AND amizades.solicitante <> $3 THEN now() ELSE amizades.aceita_em END
            RETURNING status
            """, a, b, eu);
        var status = (string)(await comando.ExecuteScalarAsync(ct))!;

        canal.Enviar(new[] { eu, id }, new { tipo = "amizade" });
        if (status == "aceita")
        {
            canal.Enviar(eu, new { tipo = "presenca", usuarioId = id, status = canal.Presenca(id) });
            canal.Enviar(id, new { tipo = "presenca", usuarioId = eu, status = canal.Presenca(eu) });
        }
        return Results.Ok(new { status, mensagem = status == "aceita" ? "Agora vocês são amigos!" : "Pedido de amizade enviado." });
    }

    private static async Task<IResult> AceitarAmizade(
        int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var (a, b) = eu < id ? (eu, id) : (id, eu);
        await using var comando = ArenaHttp.Comando(banco,
            """
            UPDATE public.amizades SET status = 'aceita', aceita_em = now()
            WHERE usuario_a = $1 AND usuario_b = $2 AND status = 'pendente' AND solicitante = $3
            """, a, b, id);
        if (await comando.ExecuteNonQueryAsync(ct) == 0) return ArenaHttp.Erro("Pedido não encontrado.", 404);

        canal.Enviar(new[] { eu, id }, new { tipo = "amizade" });
        canal.Enviar(eu, new { tipo = "presenca", usuarioId = id, status = canal.Presenca(id) });
        canal.Enviar(id, new { tipo = "presenca", usuarioId = eu, status = canal.Presenca(eu) });
        return Results.Ok(new { mensagem = "Agora vocês são amigos!" });
    }

    // Recusa, cancela ou desfaz a amizade.
    private static async Task<IResult> RemoverAmizade(
        int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var (a, b) = eu < id ? (eu, id) : (id, eu);
        await using var comando = ArenaHttp.Comando(banco,
            "DELETE FROM public.amizades WHERE usuario_a = $1 AND usuario_b = $2", a, b);
        if (await comando.ExecuteNonQueryAsync(ct) == 0) return ArenaHttp.Erro("Amizade não encontrada.", 404);
        canal.Enviar(new[] { eu, id }, new { tipo = "amizade" });
        return Results.Ok(new { mensagem = "Removido." });
    }

    // ------------------------------------------------------------------
    // Conversas diretas (entre amigos ou colegas de servidor)
    // ------------------------------------------------------------------
    private static async Task<IResult> AbrirDireta(
        int usuarioId, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (usuarioId == eu) return ArenaHttp.Erro("Escolha outra pessoa.");
        if (await Bloqueado(banco, eu, usuarioId, ct)) return ArenaHttp.Erro("Não é possível conversar com esta pessoa.", 403);

        var (a, b) = eu < usuarioId ? (eu, usuarioId) : (usuarioId, eu);
        await using (var pode = ArenaHttp.Comando(banco,
            """
            SELECT EXISTS (SELECT 1 FROM public.amizades WHERE usuario_a = $1 AND usuario_b = $2 AND status = 'aceita')
                OR (EXISTS (SELECT 1 FROM public.lobby_membros x JOIN public.lobby_membros y ON y.servidor_id = x.servidor_id
                            WHERE x.usuario_id = $1 AND y.usuario_id = $2)
                    AND COALESCE((SELECT dm_servidores FROM public.lobby_privacidade WHERE usuario_id = $3), TRUE))
                OR EXISTS (SELECT 1 FROM public.lobby_diretas WHERE usuario_a = $1 AND usuario_b = $2)
            """, a, b, usuarioId))
        {
            if (!(bool)(await pode.ExecuteScalarAsync(ct))!)
                return ArenaHttp.Erro("Adicione a pessoa como amiga para conversar.", 403);
        }

        await using var comando = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.lobby_diretas (usuario_a, usuario_b) VALUES ($1, $2)
            ON CONFLICT (usuario_a, usuario_b) DO UPDATE SET usuario_a = EXCLUDED.usuario_a
            RETURNING id
            """, a, b);
        var id = (int)(await comando.ExecuteScalarAsync(ct))!;
        canal.Enviar(new[] { eu, usuarioId }, new { tipo = "diretas" });
        return Results.Ok(new { id, chave = $"d{id}" });
    }

    // ------------------------------------------------------------------
    // Servidores e canais
    // ------------------------------------------------------------------
    [GeneratedRegex("^#[0-9a-fA-F]{6}$")]
    private static partial Regex CorValida();

    // Tons escuros: as iniciais em branco ficam legíveis (contraste ≥ 4,5:1).
    private static readonly string[] Cores = { "#6b4ef0", "#2a6fc9", "#13805c", "#a35f10", "#c53030", "#9440c0", "#0b7675", "#c0306f" };

    private static async Task<IResult> CriarServidor(
        ServidorRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var nome = (dados.Nome ?? "").Trim();
        if (nome.Length is < 2 or > 50) return ArenaHttp.Erro("Dê um nome de 2 a 50 caracteres ao servidor.");
        var cor = dados.Cor is { } c && CorValida().IsMatch(c) ? c : Cores[Random.Shared.Next(Cores.Length)];
        var eu = ArenaHttp.UsuarioId(context);

        await using (var contagem = ArenaHttp.Comando(banco,
            "SELECT COUNT(*) FROM public.lobby_servidores WHERE dono_id = $1", eu))
        {
            if ((long)(await contagem.ExecuteScalarAsync(ct))! >= 20)
                return ArenaHttp.Erro("Você já criou 20 servidores, o limite por pessoa.", 409);
        }

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        int id;
        await using (var comando = ArenaHttp.Comando(conexao, transacao,
            "INSERT INTO public.lobby_servidores (nome, cor, dono_id, convite) VALUES ($1, $2, $3, $4) RETURNING id",
            nome, cor, eu, NovoCodigo()))
        {
            id = (int)(await comando.ExecuteScalarAsync(ct))!;
        }

        // Um comando por instrução: com parâmetros posicionais ($1) o
        // PostgreSQL não aceita várias instruções no mesmo envio.
        await using (var dono = ArenaHttp.Comando(conexao, transacao,
            "INSERT INTO public.lobby_membros (servidor_id, usuario_id, papel) VALUES ($1, $2, 'dono')", id, eu))
        {
            await dono.ExecuteNonQueryAsync(ct);
        }

        await using (var canais = ArenaHttp.Comando(conexao, transacao,
            """
            INSERT INTO public.lobby_canais (servidor_id, nome, tipo, posicao, topico) VALUES
                ($1, 'geral', 'texto', 0, 'Bem-vindos ao servidor!'),
                ($1, 'jogadas', 'texto', 1, 'Prints, clipes e lances'),
                ($1, 'Sala de voz', 'voz', 2, NULL),
                ($1, 'Transmissões', 'voz', 3, 'Compartilhe a sua tela')
            """, id))
        {
            await canais.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);
        canal.Enviar(eu, new { tipo = "servidores" });
        return Results.Ok(new { id, mensagem = "Servidor criado." });
    }

    private static async Task<IResult> Servidor(
        int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT jsonb_build_object(
                'id', s.id, 'nome', s.nome, 'cor', s.cor, 'donoId', s.dono_id,
                'convite', s.convite,
                'papel', eu.papel,
                'impulsos', (SELECT COUNT(*) FROM public.lobby_impulsos i WHERE i.servidor_id = s.id),
                'meusImpulsos', (SELECT COUNT(*) FROM public.lobby_impulsos i WHERE i.servidor_id = s.id AND i.usuario_id = $2),
                'nivel', (SELECT CASE WHEN n >= 14 THEN 3 WHEN n >= 7 THEN 2 WHEN n >= 2 THEN 1 ELSE 0 END
                          FROM (SELECT COUNT(*) AS n FROM public.lobby_impulsos i WHERE i.servidor_id = s.id) x),
                'vagasEmoji', (SELECT CASE WHEN n >= 14 THEN 100 WHEN n >= 7 THEN 50 WHEN n >= 2 THEN 25 ELSE 10 END
                               FROM (SELECT COUNT(*) AS n FROM public.lobby_impulsos i WHERE i.servidor_id = s.id) x),
                'emojis', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome) ORDER BY e.nome)
                    FROM public.lobby_emojis e WHERE e.servidor_id = s.id
                ), '[]'::jsonb),
                'canais', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', c.id, 'chave', 'c' || c.id, 'nome', c.nome, 'tipo', c.tipo, 'topico', c.topico,
                        'naoLidas', (
                            SELECT COUNT(*) FROM public.lobby_mensagens m
                            WHERE m.canal_id = c.id AND m.autor_id <> $2
                              AND m.id > COALESCE((SELECT l.ultima_lida FROM public.lobby_leituras l
                                                   WHERE l.usuario_id = $2 AND l.chave = 'c' || c.id), 0))
                    ) ORDER BY c.posicao, c.id)
                    FROM public.lobby_canais c WHERE c.servidor_id = s.id
                ), '[]'::jsonb),
                'membros', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', u.id, 'nome', u.nome, 'temFoto', u.foto_png IS NOT NULL, 'papel', lm.papel,
                        'elite', EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = u.id AND ea.ate > now()),
                        'impulsiona', EXISTS (SELECT 1 FROM public.lobby_impulsos i WHERE i.servidor_id = s.id AND i.usuario_id = u.id),
                        'estiloNome', (SELECT p.estilo_nome FROM public.lobby_perfis p WHERE p.usuario_id = u.id AND p.estilo_nome <> 'padrao'
                                         AND EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = u.id AND ea.ate > now()))
                    ) ORDER BY CASE lm.papel WHEN 'dono' THEN 0 WHEN 'moderador' THEN 1 ELSE 2 END, u.nome)
                    FROM public.lobby_membros lm JOIN public.usuarios u ON u.id = lm.usuario_id
                    WHERE lm.servidor_id = s.id AND u.desativado = FALSE
                ), '[]'::jsonb)
            )::text
            FROM public.lobby_servidores s
            JOIN public.lobby_membros eu ON eu.servidor_id = s.id AND eu.usuario_id = $2
            WHERE s.id = $1
            """, id, eu);

        if (await comando.ExecuteScalarAsync(ct) is not string json) return ArenaHttp.Erro("Servidor não encontrado.", 404);

        // Presença dos membros (em memória).
        using var documento = JsonDocument.Parse(json);
        var presencas = documento.RootElement.GetProperty("membros").EnumerateArray()
            .Select(m => m.GetProperty("id").GetInt32())
            .ToDictionary(m => m.ToString(), canal.Presenca);

        return Results.Json(new { servidor = documento.RootElement.Clone(), presencas });
    }

    private static async Task<IResult> EditarServidor(
        int id, ServidorRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Papel(banco, id, eu, ct) is not ("dono" or "moderador")) return ArenaHttp.Erro("Só a moderação edita o servidor.", 403);
        var nome = (dados.Nome ?? "").Trim();
        if (nome.Length is < 2 or > 50) return ArenaHttp.Erro("Dê um nome de 2 a 50 caracteres ao servidor.");
        var cor = dados.Cor is { } c && CorValida().IsMatch(c) ? c : null;

        await using var comando = ArenaHttp.Comando(banco,
            "UPDATE public.lobby_servidores SET nome = $2, cor = COALESCE($3, cor) WHERE id = $1",
            id, nome, (object?)cor ?? DBNull.Value);
        comando.Parameters[2].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Varchar;
        await comando.ExecuteNonQueryAsync(ct);
        canal.Enviar(await MembrosDoServidor(banco, id, ct), new { tipo = "servidor", servidorId = id });
        return Results.Ok(new { mensagem = "Servidor atualizado." });
    }

    private static async Task<IResult> SairServidor(
        int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var papel = await Papel(banco, id, eu, ct);
        if (papel is null) return ArenaHttp.Erro("Você não está neste servidor.", 404);
        if (papel == "dono") return ArenaHttp.Erro("O dono não pode sair; exclua o servidor ou continue nele.", 409);

        var membros = await MembrosDoServidor(banco, id, ct);
        await RemoverMembro(banco, id, eu, ct);

        canal.Enviar(eu, new { tipo = "servidores" });
        canal.Enviar(membros, new { tipo = "servidor", servidorId = id });
        return Results.Ok(new { mensagem = "Você saiu do servidor." });
    }

    private static async Task<IResult> ExcluirServidor(
        int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Papel(banco, id, eu, ct) != "dono") return ArenaHttp.Erro("Só o dono exclui o servidor.", 403);
        var membros = await MembrosDoServidor(banco, id, ct);

        await using var comando = ArenaHttp.Comando(banco, "DELETE FROM public.lobby_servidores WHERE id = $1", id);
        await comando.ExecuteNonQueryAsync(ct);
        canal.Enviar(membros, new { tipo = "servidores", removido = id });
        return Results.Ok(new { mensagem = "Servidor excluído." });
    }

    private static async Task<IResult> NovoConvite(
        int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Papel(banco, id, eu, ct) is not ("dono" or "moderador")) return ArenaHttp.Erro("Só a moderação troca o convite.", 403);
        var codigo = NovoCodigo();
        await using var comando = ArenaHttp.Comando(banco,
            "UPDATE public.lobby_servidores SET convite = $2 WHERE id = $1", id, codigo);
        await comando.ExecuteNonQueryAsync(ct);
        return Results.Ok(new { convite = codigo });
    }

    private static async Task<IResult> CriarCanal(
        int id, CanalRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Papel(banco, id, eu, ct) is not ("dono" or "moderador")) return ArenaHttp.Erro("Só a moderação cria canais.", 403);

        var tipo = dados.Tipo == "voz" ? "voz" : "texto";
        var nome = (dados.Nome ?? "").Trim();
        if (tipo == "texto") nome = Regex.Replace(nome.ToLowerInvariant(), @"\s+", "-");
        if (nome.Length is < 1 or > 40) return ArenaHttp.Erro("Dê um nome de até 40 caracteres ao canal.");
        var topico = (dados.Topico ?? "").Trim();

        await using (var contagem = ArenaHttp.Comando(banco,
            "SELECT COUNT(*) FROM public.lobby_canais WHERE servidor_id = $1", id))
        {
            if ((long)(await contagem.ExecuteScalarAsync(ct))! >= 50) return ArenaHttp.Erro("Limite de 50 canais.", 409);
        }

        await using var comando = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.lobby_canais (servidor_id, nome, tipo, topico, posicao)
            VALUES ($1, $2, $3, NULLIF($4, ''), (SELECT COALESCE(MAX(posicao), 0) + 1 FROM public.lobby_canais WHERE servidor_id = $1))
            RETURNING id
            """, id, nome, tipo, topico.Length > 200 ? topico[..200] : topico);
        var canalId = (int)(await comando.ExecuteScalarAsync(ct))!;
        canal.Enviar(await MembrosDoServidor(banco, id, ct), new { tipo = "servidor", servidorId = id });
        return Results.Ok(new { id = canalId, chave = $"c{canalId}" });
    }

    private static async Task<IResult> ExcluirCanal(
        int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        int servidorId;
        await using (var ler = ArenaHttp.Comando(banco, "SELECT servidor_id FROM public.lobby_canais WHERE id = $1", id))
        {
            if (await ler.ExecuteScalarAsync(ct) is not int s) return ArenaHttp.Erro("Canal não encontrado.", 404);
            servidorId = s;
        }
        if (await Papel(banco, servidorId, eu, ct) is not ("dono" or "moderador")) return ArenaHttp.Erro("Só a moderação exclui canais.", 403);

        await using (var restam = ArenaHttp.Comando(banco,
            "SELECT COUNT(*) FROM public.lobby_canais WHERE servidor_id = $1 AND tipo = 'texto' AND id <> $2", servidorId, id))
        {
            await using var tipo = ArenaHttp.Comando(banco, "SELECT tipo FROM public.lobby_canais WHERE id = $1", id);
            if ((string)(await tipo.ExecuteScalarAsync(ct))! == "texto" && (long)(await restam.ExecuteScalarAsync(ct))! == 0)
                return ArenaHttp.Erro("O servidor precisa de pelo menos um canal de texto.", 409);
        }

        await using var comando = ArenaHttp.Comando(banco, "DELETE FROM public.lobby_canais WHERE id = $1", id);
        await comando.ExecuteNonQueryAsync(ct);
        canal.Enviar(await MembrosDoServidor(banco, servidorId, ct), new { tipo = "servidor", servidorId });
        return Results.Ok(new { mensagem = "Canal excluído." });
    }

    private static async Task<IResult> VerConvite(string codigo, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT jsonb_build_object('id', s.id, 'nome', s.nome, 'cor', s.cor,
                'membros', (SELECT COUNT(*) FROM public.lobby_membros WHERE servidor_id = s.id),
                'jaMembro', EXISTS (SELECT 1 FROM public.lobby_membros WHERE servidor_id = s.id AND usuario_id = $2))::text
            FROM public.lobby_servidores s WHERE s.convite = $1
            """, codigo, ArenaHttp.UsuarioId(context));
        return await comando.ExecuteScalarAsync(ct) is string json
            ? Results.Text(json, "application/json")
            : ArenaHttp.Erro("Convite inválido ou expirado.", 404);
    }

    private static async Task<IResult> EntrarPorConvite(
        string codigo, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        int servidorId;
        await using (var ler = ArenaHttp.Comando(banco, "SELECT id FROM public.lobby_servidores WHERE convite = $1", codigo))
        {
            if (await ler.ExecuteScalarAsync(ct) is not int s) return ArenaHttp.Erro("Convite inválido ou expirado.", 404);
            servidorId = s;
        }

        await using (var banido = ArenaHttp.Comando(banco,
            "SELECT 1 FROM public.lobby_banimentos WHERE servidor_id = $1 AND usuario_id = $2", servidorId, eu))
        {
            if (await banido.ExecuteScalarAsync(ct) is not null) return ArenaHttp.Erro("Você foi banido deste servidor.", 403);
        }

        await using (var contagem = ArenaHttp.Comando(banco,
            "SELECT COUNT(*) FROM public.lobby_membros WHERE usuario_id = $1", eu))
        {
            if ((long)(await contagem.ExecuteScalarAsync(ct))! >= 100) return ArenaHttp.Erro("Limite de 100 servidores por pessoa.", 409);
        }

        await using var comando = ArenaHttp.Comando(banco,
            "INSERT INTO public.lobby_membros (servidor_id, usuario_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", servidorId, eu);
        var entrou = await comando.ExecuteNonQueryAsync(ct) > 0;

        if (entrou)
        {
            canal.Enviar(eu, new { tipo = "servidores" });
            canal.Enviar(await MembrosDoServidor(banco, servidorId, ct), new { tipo = "servidor", servidorId });
            await AvisarPresenca(banco, canal, eu, ct);
        }
        return Results.Ok(new { id = servidorId, mensagem = entrou ? "Bem-vindo ao servidor!" : "Você já está neste servidor." });
    }

    // ------------------------------------------------------------------
    // Mensagens
    // ------------------------------------------------------------------
    private static string Filtro(string chave) => chave[0] == 'c' ? "m.canal_id = $1" : "m.direta_id = $1";

    private static async Task<IResult> Mensagens(
        string chave, long? antes, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Participantes(banco, chave, eu, ct, exigirTexto: true) is null)
            return ArenaHttp.Erro("Conversa não encontrada.", 404);

        var id = int.Parse(chave[1..]);
        await using var comando = ArenaHttp.Comando(banco,
            $"""
            SELECT COALESCE(jsonb_agg(x.j ORDER BY x.id), '[]'::jsonb)::text
            FROM (
                SELECT m.id, {MensagemJson} AS j
                FROM public.lobby_mensagens m JOIN public.usuarios u ON u.id = m.autor_id
                WHERE {Filtro(chave)} AND ($2::bigint IS NULL OR m.id < $2)
                ORDER BY m.id DESC
                LIMIT 50
            ) x
            """, id, (object?)antes ?? DBNull.Value);
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> EnviarMensagem(
        string chave, LobbyMensagemRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var texto = (dados.Texto ?? "").Trim();
        var anexos = (dados.Anexos ?? []).Distinct().Take(5).ToArray();
        if (anexos.Length > 4) return ArenaHttp.Erro("Envie até 4 imagens por mensagem.");
        var (enquete, erroEnquete) = ValidarEnquete(dados.Enquete);
        if (erroEnquete is not null) return ArenaHttp.Erro(erroEnquete);
        if (texto.Length == 0 && anexos.Length == 0 && enquete is null) return ArenaHttp.Erro("Escreva uma mensagem.");
        var elite = await EliteEndpoints.EhElite(banco, eu, ct);
        var limite = elite ? EliteEndpoints.LimiteTextoElite : EliteEndpoints.LimiteTextoGratis;
        if (texto.Length > limite)
            return ArenaHttp.Erro(elite
                ? $"A mensagem pode ter até {limite} caracteres."
                : $"A mensagem pode ter até {limite} caracteres. Com o ARENA Elite, até {EliteEndpoints.LimiteTextoElite}.");

        var destinatarios = await Participantes(banco, chave, eu, ct, exigirTexto: true);
        if (destinatarios is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);
        if (chave[0] == 'd' && destinatarios.FirstOrDefault(d => d != eu) is > 0 and var outro && await Bloqueado(banco, eu, outro, ct))
            return ArenaHttp.Erro("Não é possível mandar mensagens para esta pessoa.", 403);

        var id = int.Parse(chave[1..]);
        var coluna = chave[0] == 'c' ? "canal_id" : "direta_id";
        texto = await ValidarEmojis(banco, texto, chave, elite, ct);

        long mensagemId;
        await using (var comando = ArenaHttp.Comando(banco,
            $"""
            WITH m AS (
                INSERT INTO public.lobby_mensagens ({coluna}, autor_id, texto, responde_a)
                VALUES ($1, $2, $3, (SELECT r.id FROM public.lobby_mensagens r WHERE r.id = $4::bigint AND r.{coluna} = $1))
                RETURNING id
            ), lida AS (
                INSERT INTO public.lobby_leituras (usuario_id, chave, ultima_lida)
                SELECT $2, $5, id FROM m
                ON CONFLICT (usuario_id, chave) DO UPDATE SET ultima_lida = EXCLUDED.ultima_lida
            )
            SELECT id FROM m
            """, id, eu, texto, (object?)dados.RespondeA ?? DBNull.Value, chave))
        {
            mensagemId = (long)(await comando.ExecuteScalarAsync(ct))!;
        }

        if (enquete is { } e)
        {
            await using var criar = ArenaHttp.Comando(banco,
                """
                INSERT INTO public.lobby_enquetes (mensagem_id, pergunta, opcoes, multipla, termina_em)
                VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))
                """, mensagemId, e.Pergunta, e.Opcoes, e.Multipla, e.Horas);
            await criar.ExecuteNonQueryAsync(ct);
        }

        // Imagens enviadas antes (POST /anexos) passam a pertencer à mensagem.
        if (anexos.Length > 0)
        {
            await using var ligar = ArenaHttp.Comando(banco,
                """
                UPDATE public.lobby_anexos SET mensagem_id = $1
                WHERE id = ANY($2) AND autor_id = $3 AND mensagem_id IS NULL
                """, mensagemId, anexos, eu);
            await ligar.ExecuteNonQueryAsync(ct);
        }

        await using var buscar = ArenaHttp.Comando(banco,
            $"SELECT {MensagemJson}::text FROM public.lobby_mensagens m JOIN public.usuarios u ON u.id = m.autor_id WHERE m.id = $1",
            mensagemId);
        var json = (string)(await buscar.ExecuteScalarAsync(ct))!;
        using var documento = JsonDocument.Parse(json);
        canal.Enviar(destinatarios, new { tipo = "mensagem", chave, mensagem = documento.RootElement });
        if (chave[0] == 'd') canal.Enviar(destinatarios, new { tipo = "diretas" });
        return Results.Text(json, "application/json");
    }

    // Emojis próprios (<:nome:id>): do mesmo servidor, para todos; de outro
    // servidor ou em conversa direta, só no ARENA Elite (senão viram :nome:).
    [GeneratedRegex(@"<:([a-z0-9_]{2,32}):(\d{1,9})>")]
    private static partial Regex EmojiProprio();

    private static async Task<string> ValidarEmojis(NpgsqlDataSource banco, string texto, string chave, bool elite, CancellationToken ct)
    {
        var usados = EmojiProprio().Matches(texto).Select(m => int.Parse(m.Groups[2].Value)).Distinct().Take(50).ToArray();
        if (usados.Length == 0) return texto;

        var servidorDaConversa = 0;
        if (chave[0] == 'c')
        {
            await using var c = ArenaHttp.Comando(banco, "SELECT servidor_id FROM public.lobby_canais WHERE id = $1", int.Parse(chave[1..]));
            servidorDaConversa = await c.ExecuteScalarAsync(ct) is int s ? s : 0;
        }

        var existentes = new Dictionary<int, (string Nome, int Servidor)>();
        await using (var c = ArenaHttp.Comando(banco, "SELECT id, nome, servidor_id FROM public.lobby_emojis WHERE id = ANY($1)", usados))
        await using (var l = await c.ExecuteReaderAsync(ct))
        {
            while (await l.ReadAsync(ct)) existentes[l.GetInt32(0)] = (l.GetString(1), l.GetInt32(2));
        }

        return EmojiProprio().Replace(texto, m =>
        {
            var id = int.Parse(m.Groups[2].Value);
            if (!existentes.TryGetValue(id, out var e)) return $":{m.Groups[1].Value}:";
            return elite || e.Servidor == servidorDaConversa ? $"<:{e.Nome}:{id}>" : $":{e.Nome}:";
        });
    }

    private static async Task<IResult> EditarMensagem(
        long id, LobbyMensagemRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var texto = (dados.Texto ?? "").Trim();
        var elite = await EliteEndpoints.EhElite(banco, eu, ct);
        var limite = elite ? EliteEndpoints.LimiteTextoElite : EliteEndpoints.LimiteTextoGratis;
        if (texto.Length == 0 || texto.Length > limite) return ArenaHttp.Erro($"A mensagem precisa ter de 1 a {limite} caracteres.");
        await using (var onde = ArenaHttp.Comando(banco,
            """
            SELECT CASE WHEN canal_id IS NOT NULL THEN 'c' || canal_id ELSE 'd' || direta_id END
            FROM public.lobby_mensagens WHERE id = $1 AND autor_id = $2
            """, id, eu))
        {
            if (await onde.ExecuteScalarAsync(ct) is not string chaveMensagem) return ArenaHttp.Erro("Mensagem não encontrada.", 404);
            texto = await ValidarEmojis(banco, texto, chaveMensagem, elite, ct);
        }

        await using var comando = ArenaHttp.Comando(banco,
            $"""
            WITH m AS (
                UPDATE public.lobby_mensagens SET texto = $3, editada_em = now()
                WHERE id = $1 AND autor_id = $2 RETURNING *
            )
            SELECT {MensagemJson}::text FROM m JOIN public.usuarios u ON u.id = m.autor_id
            """, id, eu, texto);
        if (await comando.ExecuteScalarAsync(ct) is not string json) return ArenaHttp.Erro("Mensagem não encontrada.", 404);

        using var documento = JsonDocument.Parse(json);
        var chave = documento.RootElement.GetProperty("chave").GetString()!;
        if (await Participantes(banco, chave, eu, ct) is { } destinatarios)
            canal.Enviar(destinatarios, new { tipo = "mensagem-editada", chave, mensagem = documento.RootElement });
        return Results.Text(json, "application/json");
    }

    private static async Task<IResult> ExcluirMensagem(
        long id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);

        // Autor apaga a própria; dono/moderador apaga em canais do servidor.
        await using var comando = ArenaHttp.Comando(banco,
            """
            DELETE FROM public.lobby_mensagens m
            WHERE m.id = $1 AND (
                m.autor_id = $2 OR EXISTS (
                    SELECT 1 FROM public.lobby_canais c JOIN public.lobby_membros lm ON lm.servidor_id = c.servidor_id
                    WHERE c.id = m.canal_id AND lm.usuario_id = $2 AND lm.papel IN ('dono', 'moderador')))
            RETURNING CASE WHEN canal_id IS NOT NULL THEN 'c' || canal_id ELSE 'd' || direta_id END
            """, id, eu);
        if (await comando.ExecuteScalarAsync(ct) is not string chave) return ArenaHttp.Erro("Mensagem não encontrada.", 404);

        if (await Participantes(banco, chave, eu, ct) is { } destinatarios)
            canal.Enviar(destinatarios, new { tipo = "mensagem-excluida", chave, id });
        return Results.NoContent();
    }

    private static async Task<IResult> Reagir(
        long id, ReacaoRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var emoji = (dados.Emoji ?? "").Trim();
        if (emoji.Length is 0 or > 16 || emoji.Any(char.IsLetterOrDigit)) return ArenaHttp.Erro("Reação inválida.");

        string chave;
        await using (var ler = ArenaHttp.Comando(banco,
            "SELECT CASE WHEN canal_id IS NOT NULL THEN 'c' || canal_id ELSE 'd' || direta_id END FROM public.lobby_mensagens WHERE id = $1", id))
        {
            if (await ler.ExecuteScalarAsync(ct) is not string c) return ArenaHttp.Erro("Mensagem não encontrada.", 404);
            chave = c;
        }

        var destinatarios = await Participantes(banco, chave, eu, ct);
        if (destinatarios is null) return ArenaHttp.Erro("Mensagem não encontrada.", 404);

        // Liga/desliga a reação.
        await using (var comando = ArenaHttp.Comando(banco,
            """
            WITH apagada AS (
                DELETE FROM public.lobby_reacoes WHERE mensagem_id = $1 AND usuario_id = $2 AND emoji = $3 RETURNING 1
            )
            INSERT INTO public.lobby_reacoes (mensagem_id, usuario_id, emoji)
            SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM apagada)
            """, id, eu, emoji))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }

        await using var json = ArenaHttp.Comando(banco,
            $"SELECT {MensagemJson}::text FROM public.lobby_mensagens m JOIN public.usuarios u ON u.id = m.autor_id WHERE m.id = $1", id);
        var mensagem = (string)(await json.ExecuteScalarAsync(ct))!;
        using var documento = JsonDocument.Parse(mensagem);
        canal.Enviar(destinatarios, new { tipo = "mensagem-editada", chave, mensagem = documento.RootElement });
        return Results.Text(mensagem, "application/json");
    }

    private static async Task<IResult> MarcarLida(string chave, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Participantes(banco, chave, eu, ct) is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);

        var id = int.Parse(chave[1..]);
        await using var comando = ArenaHttp.Comando(banco,
            $"""
            INSERT INTO public.lobby_leituras (usuario_id, chave, ultima_lida)
            SELECT $2, $3, COALESCE(MAX(m.id), 0) FROM public.lobby_mensagens m WHERE {Filtro(chave)}
            ON CONFLICT (usuario_id, chave) DO UPDATE SET ultima_lida = GREATEST(lobby_leituras.ultima_lida, EXCLUDED.ultima_lida)
            """, id, eu, chave);
        await comando.ExecuteNonQueryAsync(ct);
        return Results.NoContent();
    }

    private static async Task<IResult> Digitando(
        string chave, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var destinatarios = await Participantes(banco, chave, eu, ct);
        if (destinatarios is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);
        canal.Enviar(destinatarios.Where(d => d != eu), new { tipo = "digitando", chave, usuarioId = eu });
        return Results.NoContent();
    }

    // ------------------------------------------------------------------
    // Voz e transmissão de tela (sinalização WebRTC)
    // ------------------------------------------------------------------
    private static async Task<List<int>?> AcessoSala(NpgsqlDataSource banco, string sala, int eu, CancellationToken ct)
    {
        var m = ChaveValida().Match(sala);
        if (!m.Success) return null;
        if (m.Groups[1].Value == "d") return await Participantes(banco, sala, eu, ct);

        // Canal de servidor: precisa ser de voz.
        await using var tipo = ArenaHttp.Comando(banco, "SELECT tipo FROM public.lobby_canais WHERE id = $1", int.Parse(m.Groups[2].Value));
        if (await tipo.ExecuteScalarAsync(ct) as string != "voz") return null;
        return await Participantes(banco, sala, eu, ct);
    }

    private static async Task AvisarSala(NpgsqlDataSource banco, CanalLobby canal, string sala, int quem, CancellationToken ct)
    {
        var destinatarios = sala[0] == 'c'
            ? await QuemVeCanal(banco, int.Parse(sala[1..]), ct)
            : canal.Participantes(sala).Select(p => p.UsuarioId).Append(quem).ToList();

        if (sala[0] == 'd')
        {
            await using var dupla = ArenaHttp.Comando(banco,
                "SELECT usuario_a, usuario_b FROM public.lobby_diretas WHERE id = $1", int.Parse(sala[1..]));
            await using var leitor = await dupla.ExecuteReaderAsync(ct);
            if (await leitor.ReadAsync(ct)) destinatarios = new List<int> { leitor.GetInt32(0), leitor.GetInt32(1) };
        }

        canal.Enviar(destinatarios, new { tipo = "voz", sala, participantes = canal.Participantes(sala).Select(VozJson) });
    }

    private static async Task<List<int>> QuemVeCanal(NpgsqlDataSource banco, int canalId, CancellationToken ct)
    {
        var lista = new List<int>();
        await using var comando = ArenaHttp.Comando(banco,
            "SELECT lm.usuario_id FROM public.lobby_canais c JOIN public.lobby_membros lm ON lm.servidor_id = c.servidor_id WHERE c.id = $1",
            canalId);
        await using var leitor = await comando.ExecuteReaderAsync(ct);
        while (await leitor.ReadAsync(ct)) lista.Add(leitor.GetInt32(0));
        return lista;
    }

    private static async Task<IResult> EntrarVoz(
        string sala, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (!canal.Conectado(eu)) return ArenaHttp.Erro("Conecte-se ao Lobby antes de entrar na chamada.", 409);
        if (await AcessoSala(banco, sala, eu, ct) is null) return ArenaHttp.Erro("Sala de voz não encontrada.", 404);

        if (canal.Participantes(sala).Count >= 10 && !canal.NaSala(sala, eu))
            return ArenaHttp.Erro("A sala está cheia (máximo de 10 pessoas).", 409);

        var participantes = canal.Entrar(sala, eu, out var anteriores);
        foreach (var anterior in anteriores) await AvisarSala(banco, canal, anterior, eu, ct);
        await AvisarSala(banco, canal, sala, eu, ct);

        // Chamada em conversa direta: toca para a outra pessoa.
        if (sala[0] == 'd' && participantes.Count == 1)
        {
            if (await Participantes(banco, sala, eu, ct) is { } dupla)
                canal.Enviar(dupla.Where(d => d != eu), new { tipo = "chamada", sala, de = eu });
        }

        return Results.Json(new { sala, participantes = participantes.Select(VozJson) });
    }

    private static async Task<IResult> SairVoz(
        string sala, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (canal.Sair(sala, eu)) await AvisarSala(banco, canal, sala, eu, ct);
        return Results.NoContent();
    }

    private static async Task<IResult> EstadoVoz(
        string sala, VozEstadoRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (canal.Atualizar(sala, eu, dados.Mudo, dados.Surdo, dados.Tela, dados.Camera) is null)
            return ArenaHttp.Erro("Você não está nessa sala.", 409);
        await AvisarSala(banco, canal, sala, eu, ct);
        return Results.NoContent();
    }

    // Repassa oferta/resposta/candidatos ICE para outra pessoa da mesma sala.
    private static IResult Sinal(SinalRequest dados, CanalLobby canal, HttpContext context)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var sala = dados.Sala ?? "";
        if (!canal.NaSala(sala, eu) || !canal.NaSala(sala, dados.Para))
            return ArenaHttp.Erro("As duas pessoas precisam estar na sala.", 409);
        if (dados.Dados.ValueKind != JsonValueKind.Object || dados.Dados.GetRawText().Length > 60_000)
            return ArenaHttp.Erro("Sinal inválido.");

        canal.Enviar(dados.Para, new { tipo = "sinal", sala, de = eu, dados = dados.Dados });
        return Results.NoContent();
    }
}
