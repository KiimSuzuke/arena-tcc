using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

public sealed record VotoRequest(int[]? Opcoes);
public sealed record PapelRequest(string? Papel);
public sealed record BanirRequest(string? Motivo);
public sealed record SilenciarRequest(string? Alvo, bool Ligado);

// Recursos extras do ARENA Lobby: mensagens fixadas, busca, enquetes,
// moderação (cargos, expulsar e banir), bloqueio e conversas silenciadas.
public static partial class LobbyEndpoints
{
    private const int LimiteFixadas = 50;
    private static readonly int[] DuracoesEnquete = { 1, 4, 8, 24, 72, 168 };

    private static void MapearRecursos(RouteGroupBuilder grupo)
    {
        grupo.MapPost("/mensagens/{id:long}/fixar", Fixar);
        grupo.MapGet("/conversas/{chave}/fixadas", Fixadas);
        grupo.MapGet("/buscar", Buscar);

        grupo.MapPost("/mensagens/{id:long}/votar", Votar);
        grupo.MapPost("/mensagens/{id:long}/encerrar", EncerrarEnquete);

        grupo.MapPost("/servidores/{id:int}/membros/{usuarioId:int}/papel", MudarPapel);
        grupo.MapPost("/servidores/{id:int}/membros/{usuarioId:int}/expulsar", Expulsar);
        grupo.MapPost("/servidores/{id:int}/membros/{usuarioId:int}/banir", Banir);
        grupo.MapGet("/servidores/{id:int}/banidos", Banidos);
        grupo.MapPost("/servidores/{id:int}/banidos/{usuarioId:int}/remover", Desbanir);

        grupo.MapPost("/bloqueios/{usuarioId:int}", Bloquear);
        grupo.MapPost("/bloqueios/{usuarioId:int}/remover", Desbloquear);
        grupo.MapPost("/silenciar", Silenciar);
    }

    // ------------------------------------------------------------------
    // Auxiliares
    // ------------------------------------------------------------------

    // true se um dos dois bloqueou o outro.
    private static async Task<bool> Bloqueado(NpgsqlDataSource banco, int a, int b, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT EXISTS (SELECT 1 FROM public.lobby_bloqueios
                           WHERE (usuario_id = $1 AND bloqueado_id = $2) OR (usuario_id = $2 AND bloqueado_id = $1))
            """, a, b);
        return (bool)(await comando.ExecuteScalarAsync(ct))!;
    }

    // Tira a pessoa do servidor e devolve os impulsos que ela tinha nele.
    private static async Task RemoverMembro(NpgsqlDataSource banco, int servidorId, int usuarioId, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            """
            WITH impulsos AS (
                DELETE FROM public.lobby_impulsos WHERE servidor_id = $1 AND usuario_id = $2
            )
            DELETE FROM public.lobby_membros WHERE servidor_id = $1 AND usuario_id = $2
            """, servidorId, usuarioId);
        await comando.ExecuteNonQueryAsync(ct);
    }

    // Tira a pessoa das salas de voz do servidor (expulsa ou banida).
    private static async Task TirarDaVoz(NpgsqlDataSource banco, CanalLobby canal, int servidorId, int usuarioId, CancellationToken ct)
    {
        var salas = new List<string>();
        await using (var comando = ArenaHttp.Comando(banco,
            "SELECT 'c' || id FROM public.lobby_canais WHERE servidor_id = $1 AND tipo = 'voz'", servidorId))
        await using (var leitor = await comando.ExecuteReaderAsync(ct))
        {
            while (await leitor.ReadAsync(ct)) salas.Add(leitor.GetString(0));
        }
        foreach (var sala in salas)
        {
            if (canal.Sair(sala, usuarioId)) await AvisarSala(banco, canal, sala, usuarioId, ct);
        }
    }

    private static async Task<string?> ChaveDaMensagem(NpgsqlDataSource banco, long id, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            "SELECT CASE WHEN canal_id IS NOT NULL THEN 'c' || canal_id ELSE 'd' || direta_id END FROM public.lobby_mensagens WHERE id = $1", id);
        return await comando.ExecuteScalarAsync(ct) as string;
    }

    private static async Task<string> MensagemComoJson(NpgsqlDataSource banco, long id, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(banco,
            $"SELECT {MensagemJson}::text FROM public.lobby_mensagens m JOIN public.usuarios u ON u.id = m.autor_id WHERE m.id = $1", id);
        return (string)(await comando.ExecuteScalarAsync(ct))!;
    }

    private static void AvisarMensagem(CanalLobby canal, List<int> destinatarios, string chave, string json)
    {
        using var documento = JsonDocument.Parse(json);
        canal.Enviar(destinatarios, new { tipo = "mensagem-editada", chave, mensagem = documento.RootElement.Clone() });
    }

    // Moderador ou dono do servidor do canal (false em conversa direta).
    private static async Task<bool> ModeraCanal(NpgsqlDataSource banco, string chave, int eu, CancellationToken ct)
    {
        if (chave[0] != 'c') return false;
        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT EXISTS (SELECT 1 FROM public.lobby_canais c JOIN public.lobby_membros lm ON lm.servidor_id = c.servidor_id
                           WHERE c.id = $1 AND lm.usuario_id = $2 AND lm.papel IN ('dono', 'moderador'))
            """, int.Parse(chave[1..]), eu);
        return (bool)(await comando.ExecuteScalarAsync(ct))!;
    }

    internal sealed record EnqueteValida(string Pergunta, string[] Opcoes, bool Multipla, int Horas);

    private static (EnqueteValida? Enquete, string? Erro) ValidarEnquete(LobbyEnqueteRequest? dados)
    {
        if (dados is null) return (null, null);
        var pergunta = (dados.Pergunta ?? "").Trim();
        if (pergunta.Length is 0 or > 300) return (null, "Escreva a pergunta da enquete (até 300 caracteres).");
        var opcoes = (dados.Opcoes ?? []).Select(o => (o ?? "").Trim()).Where(o => o.Length > 0).ToArray();
        if (opcoes.Length is < 2 or > 10) return (null, "A enquete precisa de 2 a 10 opções.");
        if (opcoes.Any(o => o.Length > 80)) return (null, "Cada opção pode ter até 80 caracteres.");
        if (opcoes.Distinct(StringComparer.OrdinalIgnoreCase).Count() != opcoes.Length) return (null, "As opções da enquete não podem se repetir.");
        if (!DuracoesEnquete.Contains(dados.Horas)) return (null, "Escolha a duração da enquete: 1, 4, 8, 24, 72 ou 168 horas.");
        return (new EnqueteValida(pergunta, opcoes, dados.Multipla, dados.Horas), null);
    }

    // ------------------------------------------------------------------
    // Mensagens fixadas
    // ------------------------------------------------------------------
    private static async Task<IResult> Fixar(
        long id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await ChaveDaMensagem(banco, id, ct) is not { } chave) return ArenaHttp.Erro("Mensagem não encontrada.", 404);
        var destinatarios = await Participantes(banco, chave, eu, ct);
        if (destinatarios is null) return ArenaHttp.Erro("Mensagem não encontrada.", 404);

        // Em conversa direta, os dois fixam; em canal, só a moderação.
        if (chave[0] == 'c' && !await ModeraCanal(banco, chave, eu, ct))
            return ArenaHttp.Erro("Só a moderação do servidor fixa mensagens.", 403);

        var filtro = chave[0] == 'c' ? "canal_id" : "direta_id";
        await using (var comando = ArenaHttp.Comando(banco,
            $"""
            UPDATE public.lobby_mensagens m
            SET fixada_em = CASE WHEN m.fixada_em IS NULL THEN now() END,
                fixada_por = CASE WHEN m.fixada_em IS NULL THEN $2::int END
            WHERE m.id = $1 AND (
                m.fixada_em IS NOT NULL OR
                (SELECT COUNT(*) FROM public.lobby_mensagens f WHERE f.{filtro} = m.{filtro} AND f.fixada_em IS NOT NULL) < $3)
            RETURNING m.fixada_em IS NOT NULL
            """, id, eu, LimiteFixadas))
        {
            if (await comando.ExecuteScalarAsync(ct) is not bool)
                return ArenaHttp.Erro($"Esta conversa já tem {LimiteFixadas} mensagens fixadas. Desafixe alguma antes.", 409);
        }

        var json = await MensagemComoJson(banco, id, ct);
        AvisarMensagem(canal, destinatarios, chave, json);
        canal.Enviar(destinatarios, new { tipo = "fixadas", chave });
        return Results.Text(json, "application/json");
    }

    private static async Task<IResult> Fixadas(string chave, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Participantes(banco, chave, eu, ct, exigirTexto: true) is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);

        await using var comando = ArenaHttp.Comando(banco,
            $"""
            SELECT COALESCE(jsonb_agg(x.j ORDER BY x.fixada_em DESC), '[]'::jsonb)::text
            FROM (
                SELECT m.fixada_em, {MensagemJson} AS j
                FROM public.lobby_mensagens m JOIN public.usuarios u ON u.id = m.autor_id
                WHERE {Filtro(chave)} AND m.fixada_em IS NOT NULL
            ) x
            """, int.Parse(chave[1..]));
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    // ------------------------------------------------------------------
    // Busca de mensagens (numa conversa ou em todos os canais de um servidor)
    // ------------------------------------------------------------------
    [GeneratedRegex(@"[\\%_]")]
    private static partial Regex CaracteresLike();

    private static async Task<IResult> Buscar(
        string? q, string? chave, int? servidor, int? autor, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var termo = (q ?? "").Trim();
        if (termo.Length is < 2 or > 100) return ArenaHttp.Erro("Busque com 2 a 100 caracteres.");
        var padrao = "%" + CaracteresLike().Replace(termo, m => "\\" + m.Value) + "%";

        string onde;
        object alvo;
        if (!string.IsNullOrEmpty(chave))
        {
            if (await Participantes(banco, chave, eu, ct, exigirTexto: true) is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);
            onde = Filtro(chave);
            alvo = int.Parse(chave[1..]);
        }
        else if (servidor is { } s)
        {
            if (await Papel(banco, s, eu, ct) is null) return ArenaHttp.Erro("Servidor não encontrado.", 404);
            onde = "m.canal_id IN (SELECT c.id FROM public.lobby_canais c WHERE c.servidor_id = $1 AND c.tipo = 'texto')";
            alvo = s;
        }
        else
        {
            return ArenaHttp.Erro("Escolha onde buscar.");
        }

        await using var comando = ArenaHttp.Comando(banco,
            $"""
            SELECT COALESCE(jsonb_agg(x.j || jsonb_build_object('local', x.local) ORDER BY x.id DESC), '[]'::jsonb)::text
            FROM (
                SELECT m.id, {MensagemJson} AS j,
                       (SELECT c.nome FROM public.lobby_canais c WHERE c.id = m.canal_id) AS local
                FROM public.lobby_mensagens m JOIN public.usuarios u ON u.id = m.autor_id
                WHERE {onde}
                  AND (m.texto ILIKE $2 ESCAPE '\'
                       OR EXISTS (SELECT 1 FROM public.lobby_enquetes e WHERE e.mensagem_id = m.id AND e.pergunta ILIKE $2 ESCAPE '\'))
                  AND ($3::int IS NULL OR m.autor_id = $3)
                ORDER BY m.id DESC
                LIMIT 25
            ) x
            """, alvo, padrao, (object?)autor ?? DBNull.Value);
        comando.Parameters[2].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    // ------------------------------------------------------------------
    // Enquetes
    // ------------------------------------------------------------------
    private static async Task<IResult> Votar(
        long id, VotoRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await ChaveDaMensagem(banco, id, ct) is not { } chave) return ArenaHttp.Erro("Enquete não encontrada.", 404);
        var destinatarios = await Participantes(banco, chave, eu, ct);
        if (destinatarios is null) return ArenaHttp.Erro("Enquete não encontrada.", 404);

        int quantidade;
        bool multipla, encerrada;
        await using (var ler = ArenaHttp.Comando(banco,
            "SELECT cardinality(opcoes), multipla, termina_em <= now() FROM public.lobby_enquetes WHERE mensagem_id = $1", id))
        await using (var leitor = await ler.ExecuteReaderAsync(ct))
        {
            if (!await leitor.ReadAsync(ct)) return ArenaHttp.Erro("Enquete não encontrada.", 404);
            quantidade = leitor.GetInt32(0);
            multipla = leitor.GetBoolean(1);
            encerrada = leitor.GetBoolean(2);
        }
        if (encerrada) return ArenaHttp.Erro("Esta enquete já foi encerrada.", 409);

        var opcoes = (dados.Opcoes ?? []).Distinct().ToArray();
        if (opcoes.Any(o => o < 0 || o >= quantidade)) return ArenaHttp.Erro("Opção inválida.");
        if (!multipla && opcoes.Length > 1) return ArenaHttp.Erro("Esta enquete aceita só uma opção.");

        // Troca o voto inteiro (lista vazia = tirar o voto).
        await using (var conexao = await banco.OpenConnectionAsync(ct))
        await using (var transacao = await conexao.BeginTransactionAsync(ct))
        {
            await using (var apagar = ArenaHttp.Comando(conexao, transacao,
                "DELETE FROM public.lobby_votos WHERE mensagem_id = $1 AND usuario_id = $2", id, eu))
            {
                await apagar.ExecuteNonQueryAsync(ct);
            }
            if (opcoes.Length > 0)
            {
                await using var inserir = ArenaHttp.Comando(conexao, transacao,
                    """
                    INSERT INTO public.lobby_votos (mensagem_id, usuario_id, opcao)
                    SELECT $1, $2, o::smallint FROM unnest($3::int[]) AS o
                    """, id, eu, opcoes);
                await inserir.ExecuteNonQueryAsync(ct);
            }
            await transacao.CommitAsync(ct);
        }

        var json = await MensagemComoJson(banco, id, ct);
        AvisarMensagem(canal, destinatarios, chave, json);
        return Results.Text(json, "application/json");
    }

    private static async Task<IResult> EncerrarEnquete(
        long id, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await ChaveDaMensagem(banco, id, ct) is not { } chave) return ArenaHttp.Erro("Enquete não encontrada.", 404);
        var destinatarios = await Participantes(banco, chave, eu, ct);
        if (destinatarios is null) return ArenaHttp.Erro("Enquete não encontrada.", 404);

        await using (var comando = ArenaHttp.Comando(banco,
            """
            UPDATE public.lobby_enquetes e SET termina_em = now()
            WHERE e.mensagem_id = $1 AND e.termina_em > now()
              AND EXISTS (SELECT 1 FROM public.lobby_mensagens m WHERE m.id = e.mensagem_id AND m.autor_id = $2)
            """, id, eu))
        {
            if (await comando.ExecuteNonQueryAsync(ct) == 0)
                return ArenaHttp.Erro("Só quem criou a enquete pode encerrá-la (e ela precisa estar aberta).", 403);
        }

        var json = await MensagemComoJson(banco, id, ct);
        AvisarMensagem(canal, destinatarios, chave, json);
        return Results.Text(json, "application/json");
    }

    // ------------------------------------------------------------------
    // Moderação do servidor
    // ------------------------------------------------------------------
    private static async Task<IResult> MudarPapel(
        int id, int usuarioId, PapelRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Papel(banco, id, eu, ct) != "dono") return ArenaHttp.Erro("Só o dono muda os cargos.", 403);
        if (dados.Papel is not ("moderador" or "membro")) return ArenaHttp.Erro("Cargo inválido.");
        var atual = await Papel(banco, id, usuarioId, ct);
        if (atual is null) return ArenaHttp.Erro("Pessoa não encontrada no servidor.", 404);
        if (atual == "dono") return ArenaHttp.Erro("O cargo do dono não muda.", 409);

        await using var comando = ArenaHttp.Comando(banco,
            "UPDATE public.lobby_membros SET papel = $3 WHERE servidor_id = $1 AND usuario_id = $2", id, usuarioId, dados.Papel);
        await comando.ExecuteNonQueryAsync(ct);
        var membros = await MembrosDoServidor(banco, id, ct);
        canal.Enviar(membros, new { tipo = "servidor", servidorId = id });
        canal.Enviar(usuarioId, new { tipo = "servidores" });
        return Results.Ok(new { mensagem = dados.Papel == "moderador" ? "Agora é moderador." : "Agora é membro." });
    }

    // Dono modera todos; moderador modera só membros.
    private static async Task<IResult?> PodeModerarPessoa(NpgsqlDataSource banco, int servidorId, int eu, int alvo, CancellationToken ct)
    {
        var meu = await Papel(banco, servidorId, eu, ct);
        if (meu is not ("dono" or "moderador")) return ArenaHttp.Erro("Só a moderação faz isso.", 403);
        if (alvo == eu) return ArenaHttp.Erro("Você não pode fazer isso consigo mesmo.");
        var dele = await Papel(banco, servidorId, alvo, ct);
        if (dele == "dono" || (dele == "moderador" && meu != "dono")) return ArenaHttp.Erro("Você não pode moderar esta pessoa.", 403);
        return null;
    }

    private static async Task<IResult> Expulsar(
        int id, int usuarioId, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await PodeModerarPessoa(banco, id, eu, usuarioId, ct) is { } negado) return negado;
        if (await Papel(banco, id, usuarioId, ct) is null) return ArenaHttp.Erro("Pessoa não encontrada no servidor.", 404);

        var membros = await MembrosDoServidor(banco, id, ct);
        await RemoverMembro(banco, id, usuarioId, ct);
        await TirarDaVoz(banco, canal, id, usuarioId, ct);
        canal.Enviar(usuarioId, new { tipo = "servidores", removido = id });
        canal.Enviar(membros.Where(m => m != usuarioId), new { tipo = "servidor", servidorId = id });
        return Results.Ok(new { mensagem = "Pessoa expulsa do servidor." });
    }

    private static async Task<IResult> Banir(
        int id, int usuarioId, BanirRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await PodeModerarPessoa(banco, id, eu, usuarioId, ct) is { } negado) return negado;
        var motivo = (dados.Motivo ?? "").Trim();
        if (motivo.Length > 200) return ArenaHttp.Erro("O motivo pode ter até 200 caracteres.");

        await using (var existe = ArenaHttp.Comando(banco, "SELECT 1 FROM public.usuarios WHERE id = $1", usuarioId))
        {
            if (await existe.ExecuteScalarAsync(ct) is null) return ArenaHttp.Erro("Pessoa não encontrada.", 404);
        }

        var membros = await MembrosDoServidor(banco, id, ct);
        await using (var comando = ArenaHttp.Comando(banco,
            """
            INSERT INTO public.lobby_banimentos (servidor_id, usuario_id, por, motivo) VALUES ($1, $2, $3, $4)
            ON CONFLICT (servidor_id, usuario_id) DO UPDATE SET por = EXCLUDED.por, motivo = EXCLUDED.motivo, em = now()
            """, id, usuarioId, eu, motivo))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }
        await RemoverMembro(banco, id, usuarioId, ct);
        await TirarDaVoz(banco, canal, id, usuarioId, ct);
        canal.Enviar(usuarioId, new { tipo = "servidores", removido = id });
        canal.Enviar(membros.Where(m => m != usuarioId), new { tipo = "servidor", servidorId = id });
        return Results.Ok(new { mensagem = "Pessoa banida do servidor." });
    }

    private static async Task<IResult> Banidos(int id, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Papel(banco, id, eu, ct) is not ("dono" or "moderador")) return ArenaHttp.Erro("Só a moderação vê os banidos.", 403);
        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'usuario', jsonb_build_object('id', u.id, 'nome', u.nome, 'temFoto', u.foto_png IS NOT NULL),
                'motivo', b.motivo, 'em', b.em, 'por', p.nome) ORDER BY b.em DESC), '[]'::jsonb)::text
            FROM public.lobby_banimentos b
            JOIN public.usuarios u ON u.id = b.usuario_id
            LEFT JOIN public.usuarios p ON p.id = b.por
            WHERE b.servidor_id = $1
            """, id);
        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> Desbanir(
        int id, int usuarioId, NpgsqlDataSource banco, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (await Papel(banco, id, eu, ct) is not ("dono" or "moderador")) return ArenaHttp.Erro("Só a moderação tira banimentos.", 403);
        await using var comando = ArenaHttp.Comando(banco,
            "DELETE FROM public.lobby_banimentos WHERE servidor_id = $1 AND usuario_id = $2", id, usuarioId);
        if (await comando.ExecuteNonQueryAsync(ct) == 0) return ArenaHttp.Erro("Banimento não encontrado.", 404);
        return Results.Ok(new { mensagem = "Banimento retirado. A pessoa pode voltar por convite." });
    }

    // ------------------------------------------------------------------
    // Bloqueio e conversas silenciadas
    // ------------------------------------------------------------------
    private static async Task<IResult> Bloquear(
        int usuarioId, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        if (usuarioId == eu) return ArenaHttp.Erro("Você não pode bloquear a si mesmo.");
        await using (var existe = ArenaHttp.Comando(banco, "SELECT 1 FROM public.usuarios WHERE id = $1", usuarioId))
        {
            if (await existe.ExecuteScalarAsync(ct) is null) return ArenaHttp.Erro("Pessoa não encontrada.", 404);
        }

        // Bloquear desfaz a amizade (e pedidos pendentes).
        var (a, b) = eu < usuarioId ? (eu, usuarioId) : (usuarioId, eu);
        await using (var comando = ArenaHttp.Comando(banco,
            """
            WITH amizade AS (
                DELETE FROM public.amizades WHERE usuario_a = $3 AND usuario_b = $4
            )
            INSERT INTO public.lobby_bloqueios (usuario_id, bloqueado_id) VALUES ($1, $2) ON CONFLICT DO NOTHING
            """, eu, usuarioId, a, b))
        {
            await comando.ExecuteNonQueryAsync(ct);
        }

        canal.Enviar(eu, new { tipo = "amizade" });
        canal.Enviar(usuarioId, new { tipo = "amizade" });
        return Results.Ok(new { mensagem = "Pessoa bloqueada. Ela não pode mais mandar mensagens diretas nem pedidos de amizade para você." });
    }

    private static async Task<IResult> Desbloquear(
        int usuarioId, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        await using var comando = ArenaHttp.Comando(banco,
            "DELETE FROM public.lobby_bloqueios WHERE usuario_id = $1 AND bloqueado_id = $2", eu, usuarioId);
        if (await comando.ExecuteNonQueryAsync(ct) == 0) return ArenaHttp.Erro("Esta pessoa não está bloqueada.", 404);
        canal.Enviar(eu, new { tipo = "amizade" });
        return Results.Ok(new { mensagem = "Desbloqueado." });
    }

    [GeneratedRegex(@"^(c|d|s)(\d{1,9})$")]
    private static partial Regex AlvoSilenciar();

    private static async Task<IResult> Silenciar(
        SilenciarRequest dados, NpgsqlDataSource banco, CanalLobby canal, HttpContext context, CancellationToken ct)
    {
        var eu = ArenaHttp.UsuarioId(context);
        var alvo = dados.Alvo ?? "";
        var m = AlvoSilenciar().Match(alvo);
        if (!m.Success) return ArenaHttp.Erro("Conversa inválida.");
        var permitido = m.Groups[1].Value == "s"
            ? await Papel(banco, int.Parse(m.Groups[2].Value), eu, ct) is not null
            : await Participantes(banco, alvo, eu, ct) is not null;
        if (!permitido) return ArenaHttp.Erro("Conversa não encontrada.", 404);

        await using var comando = ArenaHttp.Comando(banco,
            dados.Ligado
                ? "INSERT INTO public.lobby_silenciados (usuario_id, alvo) VALUES ($1, $2) ON CONFLICT DO NOTHING"
                : "DELETE FROM public.lobby_silenciados WHERE usuario_id = $1 AND alvo = $2",
            eu, alvo);
        await comando.ExecuteNonQueryAsync(ct);
        canal.Enviar(eu, new { tipo = "silenciados" });
        return Results.Ok(new { mensagem = dados.Ligado ? "Notificações silenciadas." : "Notificações ativadas." });
    }
}
