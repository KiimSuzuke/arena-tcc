using Npgsql;

namespace Arena.Api;

// Caixa de entrada do Contato no painel de administração: ler, mudar o
// status, anotar e responder por e-mail.
public static class AtendimentoEndpoints
{
    public sealed record StatusRequest(string? Status, string? Notas);

    public sealed record RespostaRequest(string? Resposta, string? Status);

    private static readonly string[] Status = { "nova", "em_analise", "respondida", "recusada", "arquivada" };

    public static void MapearAtendimento(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/admin/atendimento")
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();

        grupo.MapGet("", Listar);
        grupo.MapPost("/{protocolo:guid}/status", MudarStatus);
        grupo.MapPost("/{protocolo:guid}/responder", Responder);

        var email = app.MapGroup("/api/admin/email")
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();

        email.MapGet("", Diagnostico);
        email.MapPost("/teste", Testar).RequireRateLimiting("login");
    }

    private static async Task<IResult> Listar(
        string? status,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var filtro = Status.Contains(status) ? status : null;

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT jsonb_build_object(
                'contagem', COALESCE((
                    SELECT jsonb_object_agg(status, total)
                    FROM (SELECT status, COUNT(*) AS total FROM public.mensagens_contato GROUP BY status) t
                ), '{}'::jsonb),
                'mensagens', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'protocolo', m.protocolo,
                        'nome', m.nome,
                        'email', m.email,
                        'assunto', m.assunto,
                        'mensagem', m.mensagem,
                        'status', m.status,
                        'notas', m.notas,
                        'resposta', m.resposta,
                        'respondidoEm', m.respondido_em,
                        'respondidoPor', r.nome,
                        'emailEncaminhado', m.email_encaminhado,
                        'usuarioId', m.usuario_id,
                        'criadoEm', m.criado_em
                    ) ORDER BY m.criado_em DESC)
                    FROM (
                        SELECT * FROM public.mensagens_contato
                        WHERE $1::varchar IS NULL OR status = $1::varchar
                        ORDER BY criado_em DESC
                        LIMIT 200
                    ) m
                    LEFT JOIN public.usuarios r ON r.id = m.respondido_por
                ), '[]'::jsonb)
            )::text
            """,
            (object?)filtro ?? DBNull.Value);

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> MudarStatus(
        Guid protocolo,
        StatusRequest dados,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var status = dados.Status?.Trim();
        var notas = dados.Notas?.Trim();

        if (status is not null && !Status.Contains(status))
            return ArenaHttp.Erro("Status inválido.");

        if (notas is { Length: > 2000 })
            return ArenaHttp.Erro("As notas devem ter até 2000 caracteres.");

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.mensagens_contato
            SET status = COALESCE($2::varchar, status),
                notas = COALESCE($3::varchar, notas)
            WHERE protocolo = $1
            """,
            protocolo, (object?)status ?? DBNull.Value, (object?)notas ?? DBNull.Value);

        return await comando.ExecuteNonQueryAsync(ct) > 0
            ? Results.Ok(new { mensagem = "Mensagem atualizada." })
            : ArenaHttp.Erro("Mensagem não encontrada.", 404);
    }

    private static async Task<IResult> Responder(
        Guid protocolo,
        RespostaRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        EnviadorEmail email,
        CancellationToken ct)
    {
        var resposta = dados.Resposta?.Trim() ?? "";
        var status = dados.Status == "recusada" ? "recusada" : "respondida";

        if (resposta.Length is < 5 or > 5000)
            return ArenaHttp.Erro("A resposta deve ter entre 5 e 5000 caracteres.");

        if (!email.Configurado)
            return ArenaHttp.Erro("O envio de e-mails não está configurado: responda pelo seu e-mail e marque como respondida.", 503);

        string nome, destino, assunto;
        int? usuarioId;

        await using (var ler = ArenaHttp.Comando(
            banco,
            "SELECT nome, email, assunto, usuario_id FROM public.mensagens_contato WHERE protocolo = $1",
            protocolo))
        {
            await using var leitor = await ler.ExecuteReaderAsync(ct);
            if (!await leitor.ReadAsync(ct)) return ArenaHttp.Erro("Mensagem não encontrada.", 404);

            nome = leitor.GetString(0);
            destino = leitor.GetString(1);
            assunto = leitor.GetString(2);
            usuarioId = leitor.IsDBNull(3) ? null : leitor.GetInt32(3);
        }

        var curto = protocolo.ToString()[..8].ToUpperInvariant();

        var enviado = await email.TentarEnviar(
            destino,
            $"Re: {assunto} — protocolo #{curto}",
            $"Olá, {nome}!\n\n{resposta}\n\n— Atendimento ARENA",
            ct,
            responderPara: email.Atendimento);

        if (!enviado)
            return ArenaHttp.Erro("O provedor de e-mail não aceitou o envio. Tente novamente em instantes.", 502);

        await using (var salvar = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.mensagens_contato
            SET resposta = $2, status = $3, respondido_em = NOW(), respondido_por = $4
            WHERE protocolo = $1
            """,
            protocolo, resposta, status, ArenaHttp.UsuarioId(context)))
        {
            await salvar.ExecuteNonQueryAsync(ct);
        }

        if (usuarioId is int id)
        {
            await PlataformaEndpoints.Notificar(
                banco, id, "atendimento",
                "O atendimento respondeu", $"Resposta enviada para o seu e-mail sobre \"{assunto}\".",
                null, ct);
        }

        return Results.Ok(new { mensagem = $"Resposta enviada para {destino}." });
    }

    private static IResult Diagnostico(EnviadorEmail email) => Results.Ok(new
    {
        configurado = email.Configurado,
        provedor = email.Provedor,
        atendimento = email.Atendimento
    });

    private static async Task<IResult> Testar(
        HttpContext context,
        NpgsqlDataSource banco,
        EnviadorEmail email,
        CancellationToken ct)
    {
        if (!email.Configurado) return ArenaHttp.Erro("O envio de e-mails não está configurado.", 503);

        await using var ler = ArenaHttp.Comando(
            banco, "SELECT email FROM public.usuarios WHERE id = $1", ArenaHttp.UsuarioId(context));
        var destino = (string)(await ler.ExecuteScalarAsync(ct))!;

        try
        {
            await email.Enviar(destino, "Teste de e-mail do ARENA",
                "Se você recebeu esta mensagem, o envio de e-mails do ARENA está funcionando.", ct);
            return Results.Ok(new { mensagem = $"E-mail de teste enviado para {destino}." });
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            return ArenaHttp.Erro("Falha no envio: " + ex.Message, 502);
        }
    }
}
