using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

public sealed record ResgatarPresenteRequest(string? Codigo);
public sealed record CriarPresentesRequest(int Dias, int Quantidade, string? Observacao);
public sealed record ConcederEliteRequest(int UsuarioId, int Dias, bool Vitalicio = false);
public sealed record PerfilLobbyRequest(
    string? Bio, string? StatusTexto, string? StatusEmoji,
    string? CorDestaque, string? BannerDe, string? BannerAte, string? Decoracao, string? Tema,
    string? Pronomes = null, string? EstiloNome = null, string? Efeito = null);
public sealed record NotaRequest(string? Texto);
public sealed record PrivacidadeRequest(bool DmServidores, string? PedidosDe);

// ARENA Elite: o plano premium do Lobby (no estilo do Nitro). Ativação por
// código de presente ou pela administração; o pagamento online entra quando
// houver um serviço de pagamento configurado (Elite:LinkAssinatura).
//
// Vantagens (conferidas aqui no backend):
//   - mensagens de até 4000 caracteres (grátis: 2000)
//   - imagens de até 10 MB (grátis: 2 MB)
//   - emojis próprios de qualquer servidor em qualquer conversa
//   - perfil: banner, cor de destaque, decoração do avatar e tema do app
//   - 2 impulsos de servidor (sobem o nível: mais vagas de emoji)
//   - transmissão em 1920×1080 a 60 fps (grátis: 1280×720 a 30 fps)
public static partial class EliteEndpoints
{
    public const int LimiteTextoGratis = 2000;
    public const int LimiteTextoElite = 4000;
    public const int AnexoGratis = 2 * 1024 * 1024;
    public const int AnexoElite = 10 * 1024 * 1024;
    public const int ImpulsosPorElite = 2;
    private const long ArmazenamentoMaximo = 350L * 1024 * 1024;

    private static readonly HashSet<string> Decoracoes = new() { "nenhuma", "neon", "fogo", "galaxia", "cristal", "aurora" };
    private static readonly HashSet<string> Temas = new() { "padrao", "meia-noite", "aurora", "sakura", "oceano", "brasa" };
    private static readonly HashSet<string> EstilosNome = new() { "padrao", "neon", "gradiente", "fogo", "gelo", "ouro", "pixel" };
    private static readonly HashSet<string> Efeitos = new() { "nenhum", "estrelas", "neve", "confete", "chamas", "coracoes" };

    /// <summary>Data usada para o Elite vitalício (equipe ou concessão sem prazo).</summary>
    public static readonly DateTime Vitalicio = new(9999, 12, 31, 0, 0, 0, DateTimeKind.Utc);

    /// <summary>SQL: a pessoa (coluna informada) é Elite agora.</summary>
    public static string SqlElite(string coluna) =>
        $"EXISTS (SELECT 1 FROM public.elite_assinaturas ea WHERE ea.usuario_id = {coluna} AND ea.ate > now())";

    /// <summary>Nível do servidor pelos impulsos (como no Discord: 2, 7 e 14).</summary>
    public static int Nivel(int impulsos) => impulsos >= 14 ? 3 : impulsos >= 7 ? 2 : impulsos >= 2 ? 1 : 0;

    /// <summary>Vagas de emoji por nível.</summary>
    public static int VagasEmoji(int nivel) => nivel switch { 3 => 100, 2 => 50, 1 => 25, _ => 10 };

    public static void MapearElite(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/elite").ComProtecaoDeEscrita();
        grupo.MapGet("", Situacao);
        grupo.MapPost("/resgatar", Resgatar).RequireAuthorization().RequireRateLimiting("lobby");

        var admin = app.MapGroup("/api/elite/admin").RequireAuthorization().ComProtecaoDeEscrita().ApenasAdministradores();
        admin.MapGet("/presentes", ListarPresentes);
        admin.MapPost("/presentes", CriarPresentes);
        admin.MapPost("/presentes/{codigo}/excluir", ExcluirPresente);
        admin.MapPost("/conceder", Conceder);

        var lobby = app.MapGroup("/api/lobby").RequireAuthorization().ComProtecaoDeEscrita();
        lobby.MapGet("/perfis/{id:int}", Perfil);
        lobby.MapPost("/perfil", SalvarPerfil);
        lobby.MapPost("/notas/{id:int}", SalvarNota);
        lobby.MapGet("/privacidade", Privacidade);
        lobby.MapPost("/privacidade", SalvarPrivacidade);

        lobby.MapGet("/emojis", MeusEmojis);
        lobby.MapGet("/emojis/{id:int}/imagem", ImagemEmoji);
        lobby.MapPost("/servidores/{id:int}/emojis", EnviarEmoji).RequireRateLimiting("lobby");
        lobby.MapPost("/emojis/{id:int}/excluir", ExcluirEmoji);

        lobby.MapPost("/servidores/{id:int}/impulsionar", Impulsionar);
        lobby.MapPost("/servidores/{id:int}/impulsos/remover", RemoverImpulso);

        lobby.MapPost("/anexos", EnviarAnexo).RequireRateLimiting("lobby");
        lobby.MapGet("/anexos/{id:long}", Anexo);
    }

    public static async Task<bool> EhElite(NpgsqlDataSource banco, int usuarioId, CancellationToken ct)
    {
        await using var c = ArenaHttp.Comando(banco,
            "SELECT EXISTS (SELECT 1 FROM public.elite_assinaturas WHERE usuario_id = $1 AND ate > now())", usuarioId);
        return (bool)(await c.ExecuteScalarAsync(ct))!;
    }

    // ------------------------------------------------------------------
    // Assinatura
    // ------------------------------------------------------------------
    private static async Task<IResult> Situacao(NpgsqlDataSource banco, IConfiguration config, HttpContext context, CancellationToken ct)
    {
        var link = config["Elite:LinkAssinatura"];
        var pagamento = new
        {
            disponivel = Uri.TryCreate(link, UriKind.Absolute, out var u) && u.Scheme == "https",
            link = Uri.TryCreate(link, UriKind.Absolute, out var u2) && u2.Scheme == "https" ? link : null,
        };
        var planos = new[]
        {
            new { id = "mensal", nome = "Elite mensal", dias = 30, preco = config["Elite:PrecoMensal"] ?? "R$ 14,90" },
            new { id = "anual", nome = "Elite anual", dias = 365, preco = config["Elite:PrecoAnual"] ?? "R$ 149,90" },
        };

        if (context.User.Identity?.IsAuthenticated != true)
            return Results.Ok(new { logado = false, elite = false, planos, pagamento });

        var eu = ArenaHttp.UsuarioId(context);
        await using var c = ArenaHttp.Comando(banco,
            """
            SELECT ea.desde, ea.ate, ea.ate > now(),
                   (SELECT COUNT(*) FROM public.lobby_impulsos i WHERE i.usuario_id = $1),
                   (SELECT COALESCE(jsonb_agg(jsonb_build_object('servidorId', i.servidor_id, 'nome', s.nome)), '[]'::jsonb)::text
                    FROM public.lobby_impulsos i JOIN public.lobby_servidores s ON s.id = i.servidor_id WHERE i.usuario_id = $1)
            FROM (SELECT 1) x
            LEFT JOIN public.elite_assinaturas ea ON ea.usuario_id = $1
            """, eu);
        await using var l = await c.ExecuteReaderAsync(ct);
        await l.ReadAsync(ct);
        var ativo = !l.IsDBNull(2) && l.GetBoolean(2);
        using var impulsos = JsonDocument.Parse(l.GetString(4));
        return Results.Json(new
        {
            logado = true,
            elite = ativo,
            desde = l.IsDBNull(0) ? (DateTime?)null : l.GetDateTime(0),
            ate = l.IsDBNull(1) ? (DateTime?)null : l.GetDateTime(1),
            impulsos = new { usados = l.GetInt64(3), total = ativo ? ImpulsosPorElite : 0, servidores = impulsos.RootElement.Clone() },
            limites = new
            {
                texto = ativo ? LimiteTextoElite : LimiteTextoGratis,
                anexo = ativo ? AnexoElite : AnexoGratis,
                transmissao = ativo ? "1920x1080@60" : "1280x720@30",
            },
            planos,
            pagamento,
        });
    }

    [GeneratedRegex("^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$")]
    private static partial Regex CodigoValido();

    private static async Task<IResult> Resgatar(
        ResgatarPresenteRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var codigo = (dados.Codigo ?? "").Trim().ToUpperInvariant();
        if (!CodigoValido().IsMatch(codigo)) return ArenaHttp.Erro("Código inválido. Ele tem o formato XXXX-XXXX-XXXX-XXXX.");

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);
        int dias;
        await using (var c = ArenaHttp.Comando(conexao, transacao,
            """
            UPDATE public.elite_presentes SET resgatado_por = $2, resgatado_em = now()
            WHERE codigo = $1 AND resgatado_por IS NULL
            RETURNING dias
            """, codigo, eu))
        {
            if (await c.ExecuteScalarAsync(ct) is not int d) return ArenaHttp.Erro("Este código não existe ou já foi usado.", 404);
            dias = d;
        }
        DateTime ate;
        await using (var c = ArenaHttp.Comando(conexao, transacao,
            """
            INSERT INTO public.elite_assinaturas (usuario_id, ate, origem)
            VALUES ($1, now() + make_interval(days => $2), 'presente')
            ON CONFLICT (usuario_id) DO UPDATE SET
                ate = GREATEST(public.elite_assinaturas.ate, now()) + make_interval(days => $2),
                desde = CASE WHEN public.elite_assinaturas.ate < now() THEN now() ELSE public.elite_assinaturas.desde END,
                atualizado_em = now()
            RETURNING ate
            """, eu, dias))
        {
            ate = (DateTime)(await c.ExecuteScalarAsync(ct))!;
        }
        await transacao.CommitAsync(ct);

        canal.Enviar(eu, new { tipo = "elite" });
        return Results.Ok(new { mensagem = $"Presente resgatado: {dias} dia(s) de ARENA Elite!", ate });
    }

    // ------------------------------------------------------------------
    // Administração: presentes e concessão direta
    // ------------------------------------------------------------------
    private static string NovoCodigo()
    {
        const string letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem 0/O e 1/I
        Span<char> c = stackalloc char[19];
        for (var i = 0; i < 19; i++)
            c[i] = i is 4 or 9 or 14 ? '-' : letras[RandomNumberGenerator.GetInt32(letras.Length)];
        return new string(c);
    }

    private static async Task<IResult> CriarPresentes(
        CriarPresentesRequest dados, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        if (dados.Dias is < 1 or > 3650) return ArenaHttp.Erro("Escolha de 1 a 3650 dias.");
        if (dados.Quantidade is < 1 or > 50) return ArenaHttp.Erro("Gere de 1 a 50 códigos por vez.");
        var obs = (dados.Observacao ?? "").Trim();
        if (obs.Length > 120) obs = obs[..120];
        var eu = ArenaHttp.UsuarioId(context);

        var codigos = Enumerable.Range(0, dados.Quantidade).Select(_ => NovoCodigo()).ToArray();
        await using var c = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.elite_presentes (codigo, dias, observacao, criado_por)
            SELECT unnest($1::text[]), $2, $3, $4
            """, codigos, dados.Dias, obs, eu);
        await c.ExecuteNonQueryAsync(ct);
        return Results.Ok(new { codigos, dias = dados.Dias });
    }

    private static async Task<IResult> ListarPresentes(NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var c = ArenaHttp.Comando(banco,
            """
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'codigo', p.codigo, 'dias', p.dias, 'observacao', p.observacao, 'criadoEm', p.criado_em,
                'resgatadoEm', p.resgatado_em, 'resgatadoPor', u.nome
            ) ORDER BY p.criado_em DESC), '[]'::jsonb)::text
            FROM (SELECT * FROM public.elite_presentes ORDER BY criado_em DESC LIMIT 200) p
            LEFT JOIN public.usuarios u ON u.id = p.resgatado_por
            """);
        return Results.Text((string)(await c.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> ExcluirPresente(string codigo, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var c = ArenaHttp.Comando(banco,
            "DELETE FROM public.elite_presentes WHERE codigo = $1 AND resgatado_por IS NULL", codigo.ToUpperInvariant());
        return await c.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Código excluído." })
            : ArenaHttp.Erro("Código não encontrado (ou já usado).", 404);
    }

    private static async Task<IResult> Conceder(
        ConcederEliteRequest dados, NpgsqlDataSource banco, CanalLobby canal, CancellationToken ct)
    {
        if (dados.Vitalicio)
        {
            await using var v = ArenaHttp.Comando(banco,
                """
                INSERT INTO public.elite_assinaturas (usuario_id, ate, origem)
                SELECT u.id, $2, 'admin' FROM public.usuarios u WHERE u.id = $1
                ON CONFLICT (usuario_id) DO UPDATE SET ate = EXCLUDED.ate, origem = 'admin', atualizado_em = now(),
                    desde = CASE WHEN public.elite_assinaturas.ate < now() THEN now() ELSE public.elite_assinaturas.desde END
                RETURNING ate
                """, dados.UsuarioId, Vitalicio);
            if (await v.ExecuteScalarAsync(ct) is null) return ArenaHttp.Erro("Usuário não encontrado.", 404);
            canal.Enviar(dados.UsuarioId, new { tipo = "elite" });
            return Results.Ok(new { mensagem = "ARENA Elite vitalício ativado.", ate = Vitalicio });
        }
        if (dados.Dias is < -3650 or > 3650 || dados.Dias == 0) return ArenaHttp.Erro("Informe de 1 a 3650 dias (negativo para tirar).");
        // Dar dias: soma ao que já tem (ou começa agora). Tirar: só diminui.
        var sql = dados.Dias > 0
            ? """
              INSERT INTO public.elite_assinaturas (usuario_id, ate, origem)
              SELECT u.id, now() + make_interval(days => $2), 'admin' FROM public.usuarios u WHERE u.id = $1
              ON CONFLICT (usuario_id) DO UPDATE SET
                  ate = GREATEST(public.elite_assinaturas.ate, now()) + make_interval(days => $2),
                  desde = CASE WHEN public.elite_assinaturas.ate < now() THEN now() ELSE public.elite_assinaturas.desde END,
                  origem = 'admin', atualizado_em = now()
              RETURNING ate
              """
            : """
              UPDATE public.elite_assinaturas
              SET ate = CASE WHEN ate >= '9999-01-01' THEN now() ELSE ate + make_interval(days => $2) END,
                  atualizado_em = now()
              WHERE usuario_id = $1
              RETURNING ate
              """;
        await using var c = ArenaHttp.Comando(banco, sql, dados.UsuarioId, dados.Dias);
        var ate = await c.ExecuteScalarAsync(ct);
        if (ate is null)
        {
            if (dados.Dias < 0) return Results.Ok(new { mensagem = "Esta pessoa não tem ARENA Elite.", ate = (DateTime?)null });
            return ArenaHttp.Erro("Usuário não encontrado.", 404);
        }
        canal.Enviar(dados.UsuarioId, new { tipo = "elite" });
        return Results.Ok(new { mensagem = "ARENA Elite atualizado.", ate });
    }

    // ------------------------------------------------------------------
    // Perfil do Lobby
    // ------------------------------------------------------------------
    private static async Task<IResult> Perfil(int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        await using var c = ArenaHttp.Comando(banco,
            $"""
            SELECT jsonb_build_object(
                'id', u.id, 'nome', u.nome, 'temFoto', u.foto_png IS NOT NULL,
                'membroDesde', u.criado_em,
                'elite', {SqlElite("u.id")},
                'eliteDesde', (SELECT ea.desde FROM public.elite_assinaturas ea WHERE ea.usuario_id = u.id AND ea.ate > now()),
                'bio', COALESCE(p.bio, ''),
                'statusTexto', COALESCE(p.status_texto, ''),
                'statusEmoji', COALESCE(p.status_emoji, ''),
                'corDestaque', p.cor_destaque, 'bannerDe', p.banner_de, 'bannerAte', p.banner_ate,
                'decoracao', COALESCE(p.decoracao, 'nenhuma'), 'tema', COALESCE(p.tema, 'padrao'),
                'pronomes', COALESCE(p.pronomes, ''),
                'estiloNome', COALESCE(p.estilo_nome, 'padrao'),
                'efeito', COALESCE(p.efeito, 'nenhum'),
                'equipe', u.administrador,
                'nota', (SELECT n.texto FROM public.lobby_notas n WHERE n.usuario_id = $2 AND n.alvo_id = $1),
                'amizade', (SELECT a.status FROM public.amizades a
                            WHERE a.usuario_a = LEAST($1::int, $2::int) AND a.usuario_b = GREATEST($1::int, $2::int)),
                'servidoresEmComum', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'cor', s.cor) ORDER BY s.nome)
                    FROM public.lobby_servidores s
                    WHERE EXISTS (SELECT 1 FROM public.lobby_membros m WHERE m.servidor_id = s.id AND m.usuario_id = $1)
                      AND EXISTS (SELECT 1 FROM public.lobby_membros m WHERE m.servidor_id = s.id AND m.usuario_id = $2)
                      AND $1::int <> $2::int
                ), '[]'::jsonb)
            )::text
            FROM public.usuarios u
            LEFT JOIN public.lobby_perfis p ON p.usuario_id = u.id
            WHERE u.id = $1 AND u.desativado = FALSE
            """, id, eu);
        if (await c.ExecuteScalarAsync(ct) is not string json) return ArenaHttp.Erro("Pessoa não encontrada.", 404);
        using var documento = JsonDocument.Parse(json);
        return Results.Json(new { perfil = documento.RootElement.Clone(), presenca = canal.Presenca(id) });
    }

    [GeneratedRegex("^#[0-9a-fA-F]{6}$")]
    private static partial Regex Cor();

    private static async Task<IResult> SalvarPerfil(
        PerfilLobbyRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var bio = (dados.Bio ?? "").Trim();
        var statusTexto = (dados.StatusTexto ?? "").Trim();
        var statusEmoji = (dados.StatusEmoji ?? "").Trim();
        if (bio.Length > 190) return ArenaHttp.Erro("A bio pode ter até 190 caracteres.");
        if (statusTexto.Length > 60) return ArenaHttp.Erro("O status pode ter até 60 caracteres.");
        if (statusEmoji.Length > 16) return ArenaHttp.Erro("Use só um emoji no status.");

        string? Valida(string? cor) => cor is { } v && Cor().IsMatch(v) ? v.ToLowerInvariant() : null;
        var corDestaque = Valida(dados.CorDestaque);
        var bannerDe = Valida(dados.BannerDe);
        var bannerAte = Valida(dados.BannerAte);
        var decoracao = Decoracoes.Contains(dados.Decoracao ?? "") ? dados.Decoracao! : "nenhuma";
        var tema = Temas.Contains(dados.Tema ?? "") ? dados.Tema! : "padrao";
        var pronomes = (dados.Pronomes ?? "").Trim();
        if (pronomes.Length > 40) return ArenaHttp.Erro("Os pronomes podem ter até 40 caracteres.");
        var estiloNome = EstilosNome.Contains(dados.EstiloNome ?? "") ? dados.EstiloNome! : "padrao";
        var efeito = Efeitos.Contains(dados.Efeito ?? "") ? dados.Efeito! : "nenhum";

        var personalizou = corDestaque is not null || bannerDe is not null || bannerAte is not null
                           || decoracao != "nenhuma" || tema != "padrao" || estiloNome != "padrao" || efeito != "nenhum";
        if (personalizou && !await EhElite(banco, eu, ct))
            return ArenaHttp.Erro("Banner, cor, decoração, estilo do nome, efeito do perfil e temas são do ARENA Elite.", 403);

        await using var c = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.lobby_perfis (usuario_id, bio, status_texto, status_emoji, cor_destaque, banner_de, banner_ate, decoracao, tema,
                                             pronomes, estilo_nome, efeito)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            ON CONFLICT (usuario_id) DO UPDATE SET
                bio = EXCLUDED.bio, status_texto = EXCLUDED.status_texto, status_emoji = EXCLUDED.status_emoji,
                cor_destaque = EXCLUDED.cor_destaque, banner_de = EXCLUDED.banner_de, banner_ate = EXCLUDED.banner_ate,
                decoracao = EXCLUDED.decoracao, tema = EXCLUDED.tema, pronomes = EXCLUDED.pronomes,
                estilo_nome = EXCLUDED.estilo_nome, efeito = EXCLUDED.efeito, atualizado_em = now()
            """, eu, bio, statusTexto, statusEmoji,
            (object?)corDestaque ?? DBNull.Value, (object?)bannerDe ?? DBNull.Value, (object?)bannerAte ?? DBNull.Value,
            decoracao, tema, pronomes, estiloNome, efeito);
        for (var i = 4; i <= 6; i++) c.Parameters[i].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Varchar;
        await c.ExecuteNonQueryAsync(ct);
        return Results.Ok(new { mensagem = "Perfil salvo." });
    }

    // Nota pessoal sobre alguém (só quem escreveu vê). Texto vazio apaga.
    private static async Task<IResult> SalvarNota(int id, NotaRequest dados, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (id == eu) return ArenaHttp.Erro("A nota é sobre outra pessoa.");
        var texto = (dados.Texto ?? "").Trim();
        if (texto.Length > 256) return ArenaHttp.Erro("A nota pode ter até 256 caracteres.");
        await using var c = ArenaHttp.Comando(banco,
            texto.Length == 0
                ? "DELETE FROM public.lobby_notas WHERE usuario_id = $1 AND alvo_id = $2 AND $3::text IS NOT NULL"
                : """
                  INSERT INTO public.lobby_notas (usuario_id, alvo_id, texto)
                  SELECT $1, u.id, $3 FROM public.usuarios u WHERE u.id = $2
                  ON CONFLICT (usuario_id, alvo_id) DO UPDATE SET texto = EXCLUDED.texto, atualizado_em = now()
                  """, eu, id, texto);
        await c.ExecuteNonQueryAsync(ct);
        return Results.Ok(new { mensagem = texto.Length == 0 ? "Nota apagada." : "Nota salva." });
    }

    private static async Task<IResult> Privacidade(NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        await using var c = ArenaHttp.Comando(banco,
            "SELECT dm_servidores, pedidos_de FROM public.lobby_privacidade WHERE usuario_id = $1", eu);
        await using var l = await c.ExecuteReaderAsync(ct);
        return await l.ReadAsync(ct)
            ? Results.Ok(new { dmServidores = l.GetBoolean(0), pedidosDe = l.GetString(1) })
            : Results.Ok(new { dmServidores = true, pedidosDe = "todos" });
    }

    private static async Task<IResult> SalvarPrivacidade(PrivacidadeRequest dados, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (dados.PedidosDe is not ("todos" or "servidores" or "ninguem")) return ArenaHttp.Erro("Escolha quem pode mandar pedidos de amizade.");
        await using var c = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.lobby_privacidade (usuario_id, dm_servidores, pedidos_de) VALUES ($1, $2, $3)
            ON CONFLICT (usuario_id) DO UPDATE SET dm_servidores = EXCLUDED.dm_servidores, pedidos_de = EXCLUDED.pedidos_de, atualizado_em = now()
            """, eu, dados.DmServidores, dados.PedidosDe);
        await c.ExecuteNonQueryAsync(ct);
        return Results.Ok(new { mensagem = "Privacidade salva." });
    }

    // ------------------------------------------------------------------
    // Emojis dos servidores
    // ------------------------------------------------------------------
    [GeneratedRegex("^[a-z0-9_]{2,32}$")]
    private static partial Regex NomeEmoji();

    private static async Task<IResult> MeusEmojis(NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        await using var c = ArenaHttp.Comando(banco,
            """
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'id', e.id, 'nome', e.nome, 'servidorId', e.servidor_id, 'servidor', s.nome
            ) ORDER BY s.nome, e.nome), '[]'::jsonb)::text
            FROM public.lobby_emojis e
            JOIN public.lobby_servidores s ON s.id = e.servidor_id
            JOIN public.lobby_membros m ON m.servidor_id = e.servidor_id AND m.usuario_id = $1
            """, eu);
        return Results.Text((string)(await c.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> ImagemEmoji(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        await using var c = ArenaHttp.Comando(banco, "SELECT tipo, imagem FROM public.lobby_emojis WHERE id = $1", id);
        await using var l = await c.ExecuteReaderAsync(ct);
        if (!await l.ReadAsync(ct)) return Results.NotFound();
        context.Response.Headers.CacheControl = "private, max-age=86400";
        return Results.Bytes(l.GetFieldValue<byte[]>(1), l.GetString(0));
    }

    private static async Task<IResult> EnviarEmoji(
        int id, string? nome, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        nome = (nome ?? "").Trim().ToLowerInvariant();
        if (!NomeEmoji().IsMatch(nome)) return ArenaHttp.Erro("O nome do emoji usa de 2 a 32 letras minúsculas, números ou _.");

        await using (var p = ArenaHttp.Comando(banco,
            "SELECT papel FROM public.lobby_membros WHERE servidor_id = $1 AND usuario_id = $2", id, eu))
        {
            if (await p.ExecuteScalarAsync(ct) is not ("dono" or "moderador"))
                return ArenaHttp.Erro("Só a moderação adiciona emojis.", 403);
        }

        var bytes = await LerCorpo(context, 256 * 1024, ct);
        if (bytes is null) return ArenaHttp.Erro("O emoji pode ter até 256 KB.", 413);
        var tipo = TipoImagem(bytes);
        if (tipo is not ("image/png" or "image/gif" or "image/webp")) return ArenaHttp.Erro("Use uma imagem PNG, GIF ou WEBP.");

        await using var c = ArenaHttp.Comando(banco,
            """
            WITH vagas AS (
                SELECT CASE
                    WHEN n >= 14 THEN 100 WHEN n >= 7 THEN 50 WHEN n >= 2 THEN 25 ELSE 10 END AS limite
                FROM (SELECT COUNT(*) AS n FROM public.lobby_impulsos WHERE servidor_id = $1) i
            )
            INSERT INTO public.lobby_emojis (servidor_id, nome, tipo, imagem, criado_por)
            SELECT $1, $2, $3, $4, $5 FROM vagas
            WHERE (SELECT COUNT(*) FROM public.lobby_emojis WHERE servidor_id = $1) < vagas.limite
            ON CONFLICT (servidor_id, nome) DO NOTHING
            RETURNING id
            """, id, nome, tipo, bytes, eu);
        if (await c.ExecuteScalarAsync(ct) is not int novo)
            return ArenaHttp.Erro("Já existe um emoji com esse nome, ou o servidor não tem mais vagas (impulsione para ganhar mais).", 409);

        canal.Enviar(await Membros(banco, id, ct), new { tipo = "servidor", servidorId = id });
        return Results.Ok(new { id = novo, nome });
    }

    private static async Task<IResult> ExcluirEmoji(int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        await using var c = ArenaHttp.Comando(banco,
            """
            DELETE FROM public.lobby_emojis e
            USING public.lobby_membros m
            WHERE e.id = $1 AND m.servidor_id = e.servidor_id AND m.usuario_id = $2 AND m.papel IN ('dono', 'moderador')
            RETURNING e.servidor_id
            """, id, eu);
        if (await c.ExecuteScalarAsync(ct) is not int servidor) return ArenaHttp.Erro("Emoji não encontrado.", 404);
        canal.Enviar(await Membros(banco, servidor, ct), new { tipo = "servidor", servidorId = servidor });
        return Results.Ok(new { mensagem = "Emoji excluído." });
    }

    // ------------------------------------------------------------------
    // Impulsos de servidor
    // ------------------------------------------------------------------
    private static async Task<IResult> Impulsionar(int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (!await EhElite(banco, eu, ct)) return ArenaHttp.Erro("Impulsionar servidores é do ARENA Elite.", 403);

        await using var c = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.lobby_impulsos (usuario_id, servidor_id)
            SELECT $2, $1
            WHERE EXISTS (SELECT 1 FROM public.lobby_membros WHERE servidor_id = $1 AND usuario_id = $2)
              AND (SELECT COUNT(*) FROM public.lobby_impulsos WHERE usuario_id = $2) < $3
            RETURNING (SELECT COUNT(*) + 1 FROM public.lobby_impulsos WHERE servidor_id = $1)
            """, id, eu, ImpulsosPorElite);
        if (await c.ExecuteScalarAsync(ct) is not long total)
            return ArenaHttp.Erro($"Você já usou os seus {ImpulsosPorElite} impulsos (ou não está neste servidor). Tire um impulso de outro servidor para usar aqui.", 409);

        canal.Enviar(await Membros(banco, id, ct), new { tipo = "servidor", servidorId = id });
        return Results.Ok(new { mensagem = "Servidor impulsionado!", impulsos = total, nivel = Nivel((int)total) });
    }

    private static async Task<IResult> RemoverImpulso(int id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        await using var c = ArenaHttp.Comando(banco,
            """
            DELETE FROM public.lobby_impulsos
            WHERE id = (SELECT id FROM public.lobby_impulsos WHERE servidor_id = $1 AND usuario_id = $2 ORDER BY id DESC LIMIT 1)
            """, id, eu);
        if (await c.ExecuteNonQueryAsync(ct) == 0) return ArenaHttp.Erro("Você não impulsiona este servidor.", 404);
        canal.Enviar(await Membros(banco, id, ct), new { tipo = "servidor", servidorId = id });
        return Results.Ok(new { mensagem = "Impulso retirado." });
    }

    // ------------------------------------------------------------------
    // Anexos (imagens nas conversas)
    // ------------------------------------------------------------------
    private static async Task<IResult> EnviarAnexo(
        string? nome, int? largura, int? altura, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var elite = await EhElite(banco, eu, ct);
        var limite = elite ? AnexoElite : AnexoGratis;

        var bytes = await LerCorpo(context, limite, ct);
        if (bytes is null)
            return ArenaHttp.Erro(elite
                ? "A imagem pode ter até 10 MB."
                : "A imagem pode ter até 2 MB. Com o ARENA Elite, até 10 MB.", 413);
        var tipo = TipoImagem(bytes);
        if (tipo is null) return ArenaHttp.Erro("Envie uma imagem PNG, JPG, GIF ou WEBP.");

        var arquivo = Path.GetFileName((nome ?? "imagem").Trim());
        if (arquivo.Length == 0) arquivo = "imagem";
        if (arquivo.Length > 120) arquivo = arquivo[^120..];

        // Limpa imagens enviadas e nunca usadas, e protege o espaço do banco.
        await using (var limpar = ArenaHttp.Comando(banco,
            "DELETE FROM public.lobby_anexos WHERE mensagem_id IS NULL AND criado_em < now() - interval '1 day'"))
        {
            await limpar.ExecuteNonQueryAsync(ct);
        }
        await using (var espaco = ArenaHttp.Comando(banco, "SELECT COALESCE(SUM(tamanho), 0)::bigint FROM public.lobby_anexos"))
        {
            if ((long)(await espaco.ExecuteScalarAsync(ct))! + bytes.Length > ArmazenamentoMaximo)
                return ArenaHttp.Erro("O espaço para imagens do Lobby está cheio no momento. Tente mais tarde.", 507);
        }

        await using var c = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.lobby_anexos (autor_id, nome, tipo, tamanho, largura, altura, dados)
            VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id
            """, eu, arquivo, tipo, bytes.Length,
            largura is > 0 and <= 20000 ? (object)largura.Value : DBNull.Value,
            altura is > 0 and <= 20000 ? (object)altura.Value : DBNull.Value,
            bytes);
        c.Parameters[4].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;
        c.Parameters[5].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;
        var id = (long)(await c.ExecuteScalarAsync(ct))!;
        return Results.Ok(new { id, nome = arquivo, tipo, tamanho = bytes.Length });
    }

    private static async Task<IResult> Anexo(long id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        // Quem pode ver: quem enviou, ou quem participa da conversa da mensagem.
        await using var c = ArenaHttp.Comando(banco,
            """
            SELECT a.tipo, a.nome, a.dados FROM public.lobby_anexos a
            LEFT JOIN public.lobby_mensagens m ON m.id = a.mensagem_id
            WHERE a.id = $1 AND (
                a.autor_id = $2
                OR EXISTS (SELECT 1 FROM public.lobby_canais c JOIN public.lobby_membros lm ON lm.servidor_id = c.servidor_id
                           WHERE c.id = m.canal_id AND lm.usuario_id = $2)
                OR EXISTS (SELECT 1 FROM public.lobby_diretas d WHERE d.id = m.direta_id AND $2 IN (d.usuario_a, d.usuario_b))
            )
            """, id, eu);
        await using var l = await c.ExecuteReaderAsync(ct);
        if (!await l.ReadAsync(ct)) return Results.NotFound();
        context.Response.Headers.CacheControl = "private, max-age=86400";
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        context.Response.Headers.ContentDisposition = $"inline; filename*=UTF-8''{Uri.EscapeDataString(l.GetString(1))}";
        return Results.Bytes(l.GetFieldValue<byte[]>(2), l.GetString(0));
    }

    // ------------------------------------------------------------------
    // Auxiliares
    // ------------------------------------------------------------------
    private static async Task<byte[]?> LerCorpo(HttpContext context, int limite, CancellationToken ct)
    {
        if (context.Request.ContentLength is > 0 and var tamanho && tamanho > limite) return null;
        using var memoria = new MemoryStream();
        var buffer = new byte[81920];
        int lidos;
        while ((lidos = await context.Request.Body.ReadAsync(buffer, ct)) > 0)
        {
            memoria.Write(buffer, 0, lidos);
            if (memoria.Length > limite) return null;
        }
        return memoria.Length == 0 ? null : memoria.ToArray();
    }

    /// <summary>Tipo real da imagem pelos primeiros bytes (não confia no nome).</summary>
    public static string? TipoImagem(byte[] b)
    {
        if (b.Length >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) return "image/png";
        if (b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return "image/jpeg";
        if (b.Length >= 6 && b[0] == 0x47 && b[1] == 0x49 && b[2] == 0x46 && b[3] == 0x38) return "image/gif";
        if (b.Length >= 12 && b[0] == 0x52 && b[1] == 0x49 && b[2] == 0x46 && b[3] == 0x46
            && b[8] == 0x57 && b[9] == 0x45 && b[10] == 0x42 && b[11] == 0x50) return "image/webp";
        return null;
    }

    private static async Task<List<int>> Membros(NpgsqlDataSource banco, int servidorId, CancellationToken ct)
    {
        await using var c = ArenaHttp.Comando(banco, "SELECT usuario_id FROM public.lobby_membros WHERE servidor_id = $1", servidorId);
        await using var l = await c.ExecuteReaderAsync(ct);
        var lista = new List<int>();
        while (await l.ReadAsync(ct)) lista.Add(l.GetInt32(0));
        return lista;
    }
}
