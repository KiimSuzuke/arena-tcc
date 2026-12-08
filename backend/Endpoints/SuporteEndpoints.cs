using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

// Chat de suporte: a pessoa fala primeiro com o assistente (IA); depois de
// duas tentativas sem solução ele oferece transferir para um atendente.
// No horário de atendimento a conversa aparece na hora no painel dos
// administradores; fora dele, a conversa vai por e-mail para o ARENA.
public static class SuporteEndpoints
{
    public sealed record NovaConversaRequest(string? Pagina);
    public sealed record MensagemRequest(string? Texto);
    public sealed record AcaoRequest(string? Acao);

    private const string CabecalhoToken = "X-Suporte-Token";
    private static readonly Regex EmailValido = new(@"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$", RegexOptions.Compiled);

    private static string Hash(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("suporte:" + token))).ToLowerInvariant();

    private const string MensagemJson =
        """
        jsonb_build_object(
            'id', m.id, 'autor', m.autor,
            'autorNome', CASE m.autor WHEN 'atendente' THEN (SELECT u.nome FROM public.usuarios u WHERE u.id = m.autor_id) END,
            'texto', m.texto, 'acoes', m.acoes, 'criadoEm', m.criado_em)
        """;

    public static void MapearSuporte(this WebApplication app)
    {
        app.MapGet("/api/suporte/status", (AssistenteSuporte assistente) =>
            Results.Ok(new { online = assistente.Online(), horario = assistente.Horario, ia = assistente.IaConfigurada }));

        var grupo = app.MapGroup("/api/suporte").ComProtecaoAnonima();

        grupo.MapPost("/conversas", NovaConversa).RequireRateLimiting("suporte-novo");
        grupo.MapGet("/conversa", ConversaAtual);
        grupo.MapPost("/mensagens", EnviarMensagem).RequireRateLimiting("suporte");
        grupo.MapPost("/acoes", Acao).RequireRateLimiting("suporte");
        grupo.MapPost("/digitando", Digitando).RequireRateLimiting("suporte");
        grupo.MapGet("/eventos", EventosConversa);

        var admin = app.MapGroup("/api/admin/suporte")
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();

        admin.MapGet("", ListarAdmin);
        admin.MapPost("/testar-ia", async (AssistenteSuporte assistente, CancellationToken ct) =>
        {
            var (ok, detalhe) = await assistente.Testar(ct);
            return Results.Ok(new { ok, detalhe, provedor = assistente.NomeProvedorIA });
        }).RequireRateLimiting("login");
        admin.MapGet("/eventos", EventosAtendentes);
        admin.MapGet("/{id:long}", ConversaAdmin);
        admin.MapPost("/{id:long}/mensagens", ResponderAdmin);
        admin.MapPost("/{id:long}/encerrar", EncerrarAdmin);
        admin.MapPost("/{id:long}/digitando", (long id, SuporteCanal canal) =>
        {
            canal.Publicar(id, new { tipo = "digitando", conversaId = id, quem = "atendente" }, paraAtendentes: false);
            return Results.NoContent();
        });
    }

    // ------------------------------------------------------------------
    // Utilitários
    // ------------------------------------------------------------------
    private sealed record Conversa(long Id, string Status, int Tentativas, int RespostasBot, int? UsuarioId,
        string? Nome, string? Email, DateTime? EmailEnviadoEm);

    private static async Task<Conversa?> PorToken(HttpContext http, NpgsqlDataSource banco, CancellationToken ct)
    {
        var token = http.Request.Headers[CabecalhoToken].ToString();
        if (token.Length is < 20 or > 100) return null;
        // Vale o token do navegador ou a chave enviada no e-mail do chamado.
        return await Carregar(banco,
            """
            (c.token_hash = $1 OR EXISTS (
                SELECT 1 FROM public.suporte_acessos a
                WHERE a.conversa_id = c.id AND a.token_hash = $1 AND a.expira_em > now()))
            """,
            Hash(token), ct);
    }

    private static async Task<Conversa?> Carregar(NpgsqlDataSource banco, string filtro, object valor, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $"""
            SELECT c.id, c.status, c.tentativas, c.respostas_bot, c.usuario_id,
                   COALESCE(c.nome, u.nome), COALESCE(c.email, u.email), c.email_enviado_em
            FROM public.suporte_conversas c
            LEFT JOIN public.usuarios u ON u.id = c.usuario_id
            WHERE {filtro}
            """,
            valor);

        await using var leitor = await comando.ExecuteReaderAsync(ct);
        if (!await leitor.ReadAsync(ct)) return null;

        return new Conversa(
            leitor.GetInt64(0), leitor.GetString(1), leitor.GetInt16(2), leitor.GetInt16(3),
            leitor.IsDBNull(4) ? null : leitor.GetInt32(4),
            leitor.IsDBNull(5) ? null : leitor.GetString(5),
            leitor.IsDBNull(6) ? null : leitor.GetString(6),
            leitor.IsDBNull(7) ? null : leitor.GetDateTime(7));
    }

    // Número do chamado exibido para a pessoa e nos e-mails (#100042).
    public static string NumeroChamado(long id) => (100000 + id).ToString(System.Globalization.CultureInfo.InvariantCulture);

    // Gera uma chave de acesso (30 dias) e devolve o link do chamado.
    private static async Task<string> LinkDoChamado(NpgsqlDataSource banco, long id, CancellationToken ct)
    {
        var chave = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
        await using var comando = ArenaHttp.Comando(banco,
            "INSERT INTO public.suporte_acessos (token_hash, conversa_id) VALUES ($1, $2)", Hash(chave), id);
        await comando.ExecuteNonQueryAsync(ct);
        return $"{ArenaHttp.SitePrincipal}/suporte/chamado/{NumeroChamado(id)}?chave={chave}";
    }

    // Últimas mensagens da conversa, da mais nova para a mais antiga.
    private static async Task<List<MensagemChamado>> ConversaDoChamado(
        NpgsqlDataSource banco, long id, string? nomePessoa, CancellationToken ct)
    {
        var lista = new List<MensagemChamado>();
        await using var comando = ArenaHttp.Comando(banco,
            """
            SELECT autor, autor_id, texto, criado_em
            FROM public.suporte_mensagens
            WHERE conversa_id = $1 AND autor <> 'sistema'
            ORDER BY id DESC
            LIMIT 12
            """, id);
        await using var leitor = await comando.ExecuteReaderAsync(ct);
        while (await leitor.ReadAsync(ct))
        {
            var autor = leitor.GetString(0);
            var autorId = leitor.IsDBNull(1) ? (int?)null : leitor.GetInt32(1);
            var texto = leitor.GetString(2);
            var quando = DateTime.SpecifyKind(leitor.GetDateTime(3), DateTimeKind.Utc);

            lista.Add(autor switch
            {
                // Como na Riot: cada atendente assina com um apelido fixo.
                "atendente" => new MensagemChamado($"Guardião Nº {autorId ?? 1}", "Suporte ARENA", quando, texto, true,
                    Assinatura: $"Guardião Nº {autorId ?? 1}"),
                "bot" => new MensagemChamado("Assistente ARENA", "IA", quando, texto, true),
                _ => new MensagemChamado(nomePessoa ?? "Você", null, quando, texto, false)
            });
        }
        return lista;
    }

    // Envia o e-mail do chamado para a pessoa (se ela deixou e-mail).
    private static async Task<bool> AvisarPessoa(
        NpgsqlDataSource banco, EnviadorEmail email, Conversa conversa, string assunto, string aviso, CancellationToken ct)
    {
        if (conversa.Email is not string destino || !email.Configurado) return false;

        var numero = NumeroChamado(conversa.Id);
        var chamado = new Chamado(
            numero,
            conversa.Nome,
            aviso,
            await LinkDoChamado(banco, conversa.Id, ct),
            await ConversaDoChamado(banco, conversa.Id, conversa.Nome, ct),
            ResponderPorEmail: email.Atendimento is not null);

        return await email.TentarEnviarChamado(destino, assunto, chamado, ct, responderPara: email.Atendimento);
    }

    // Grava a mensagem, atualiza a conversa e avisa quem está ouvindo.
    private static async Task<string> Gravar(
        NpgsqlDataSource banco, SuporteCanal canal, long conversaId, string autor, string texto,
        CancellationToken ct, int? autorId = null, string[]? acoes = null)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $"""
            WITH m AS (
                INSERT INTO public.suporte_mensagens (conversa_id, autor, autor_id, texto, acoes)
                VALUES ($1, $2, $3, $4, $5::jsonb)
                RETURNING *
            ), c AS (
                UPDATE public.suporte_conversas SET atualizado_em = now() WHERE id = $1
            )
            SELECT {MensagemJson}::text FROM m
            """,
            conversaId, autor, (object?)autorId ?? DBNull.Value, texto,
            acoes is null ? DBNull.Value : JsonSerializer.Serialize(acoes));

        var mensagem = (string)(await comando.ExecuteScalarAsync(ct))!;
        canal.Publicar(conversaId, new { tipo = "mensagem", conversaId, mensagem = JsonDocument.Parse(mensagem).RootElement });
        return mensagem;
    }

    private static async Task MudarStatus(NpgsqlDataSource banco, SuporteCanal canal, long id, string status,
        CancellationToken ct, int? tentativas = null, string? extraSql = null)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $"""
            UPDATE public.suporte_conversas
            SET status = $2, tentativas = COALESCE($3, tentativas), atualizado_em = now() {extraSql}
            WHERE id = $1
            """,
            id, status, (object?)(short?)tentativas ?? DBNull.Value);
        comando.Parameters[2].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Smallint;
        await comando.ExecuteNonQueryAsync(ct);
        canal.Publicar(id, new { tipo = "status", conversaId = id, status });
    }

    private static async Task<string> Mensagens(NpgsqlDataSource banco, long id, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            $"""
            SELECT COALESCE(jsonb_agg({MensagemJson} ORDER BY m.id), '[]'::jsonb)::text
            FROM (SELECT * FROM public.suporte_mensagens WHERE conversa_id = $1 ORDER BY id DESC LIMIT 200) m
            """,
            id);
        return (string)(await comando.ExecuteScalarAsync(ct))!;
    }

    private static IResult Estado(Conversa c, string mensagens, AssistenteSuporte assistente, string? token = null) =>
        Results.Text(
            JsonSerializer.Serialize(new
            {
                id = c.Id,
                numero = NumeroChamado(c.Id),
                token,
                status = c.Status,
                online = assistente.Online(),
                horario = assistente.Horario,
                mensagens = JsonDocument.Parse(mensagens).RootElement
            }, new JsonSerializerOptions(JsonSerializerDefaults.Web)),
            "application/json");

    // ------------------------------------------------------------------
    // Lado da pessoa
    // ------------------------------------------------------------------
    private static async Task<IResult> NovaConversa(
        NovaConversaRequest dados, HttpContext http, NpgsqlDataSource banco, SuporteCanal canal,
        AssistenteSuporte assistente, CancellationToken ct)
    {
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .Replace('+', '-').Replace('/', '_').TrimEnd('=');
        var usuarioId = ArenaHttp.UsuarioId(http);
        var pagina = (dados.Pagina ?? "").Trim();
        if (pagina.Length > 200 || !pagina.StartsWith('/')) pagina = "";

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.suporte_conversas (token_hash, usuario_id, pagina)
            VALUES ($1, $2, NULLIF($3, ''))
            RETURNING id
            """,
            Hash(token), usuarioId > 0 ? usuarioId : DBNull.Value, pagina);

        var id = (long)(await comando.ExecuteScalarAsync(ct))!;
        var conversa = (await Carregar(banco, "c.id = $1", id, ct))!;
        var primeiroNome = conversa.Nome?.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();

        await Gravar(banco, canal, id, "bot",
            $"Olá{(primeiroNome is null ? "" : ", " + primeiroNome)}! Sou a assistente virtual do ARENA (uma IA). " +
            "Posso ajudar com campeonatos, equipes, divisões e rankings, Draft, Coach, sua conta e novidades do blog. " +
            "Se eu não conseguir resolver, transfiro você para o nosso suporte. Como posso ajudar?",
            ct);

        return Estado(conversa, await Mensagens(banco, id, ct), assistente, token);
    }

    private static async Task<IResult> ConversaAtual(
        HttpContext http, NpgsqlDataSource banco, AssistenteSuporte assistente, CancellationToken ct)
    {
        var conversa = await PorToken(http, banco, ct);
        if (conversa is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);
        return Estado(conversa, await Mensagens(banco, conversa.Id, ct), assistente);
    }

    private static async Task<IResult> EnviarMensagem(
        MensagemRequest dados, HttpContext http, NpgsqlDataSource banco, SuporteCanal canal,
        AssistenteSuporte assistente, EnviadorEmail email, ILoggerFactory logs, CancellationToken ct)
    {
        var texto = (dados.Texto ?? "").Trim();
        if (texto.Length == 0) return ArenaHttp.Erro("Escreva uma mensagem.");
        if (texto.Length > 1000) return ArenaHttp.Erro("A mensagem pode ter no máximo 1000 caracteres.");

        var conversa = await PorToken(http, banco, ct);
        if (conversa is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);
        if (conversa.Status == "encerrada") return ArenaHttp.Erro("Esta conversa foi encerrada. Comece uma nova.", 409);

        await Gravar(banco, canal, conversa.Id, "usuario", texto, ct);

        switch (conversa.Status)
        {
            case "email":
            {
                var possivel = texto.Trim().Trim('.', ',', ';').ToLowerInvariant();
                if (!EmailValido.IsMatch(possivel) || possivel.Length > 160)
                {
                    await Gravar(banco, canal, conversa.Id, "sistema",
                        "Não reconheci um e-mail válido. Digite só o seu e-mail (ex.: nome@gmail.com) para te respondermos.", ct);
                    return Results.Accepted();
                }

                await using (var salvar = ArenaHttp.Comando(banco,
                    "UPDATE public.suporte_conversas SET email = $2 WHERE id = $1", conversa.Id, possivel))
                {
                    await salvar.ExecuteNonQueryAsync(ct);
                }

                await TransferirForaDoHorario(banco, canal, assistente, email, conversa with { Email = possivel }, ct);
                return Results.Accepted();
            }

            case "aguardando":
            case "humano":
                // Vai direto para o atendente (já foi avisado pelo evento).
                return Results.Accepted();

            case "oferta":
                if (Regex.IsMatch(texto, @"^\s*(sim|s|quero|pode|claro|ok|isso|por favor)\b", RegexOptions.IgnoreCase))
                {
                    await Transferir(banco, canal, assistente, email, conversa, ct);
                    return Results.Accepted();
                }
                if (Regex.IsMatch(texto, @"^\s*(n[aã]o|nao|n)\b", RegexOptions.IgnoreCase))
                {
                    await RecusarTransferencia(banco, canal, conversa, ct);
                    return Results.Accepted();
                }
                await MudarStatus(banco, canal, conversa.Id, "bot", ct);
                break;
        }

        IniciarResposta(banco, canal, assistente, logs, conversa.Id, naoResolveu: false);
        return Results.Accepted();
    }

    private static async Task<IResult> Acao(
        AcaoRequest dados, HttpContext http, NpgsqlDataSource banco, SuporteCanal canal,
        AssistenteSuporte assistente, EnviadorEmail email, ILoggerFactory logs, CancellationToken ct)
    {
        var conversa = await PorToken(http, banco, ct);
        if (conversa is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);
        if (conversa.Status == "encerrada") return ArenaHttp.Erro("Esta conversa foi encerrada.", 409);

        switch (dados.Acao)
        {
            case "resolveu" when conversa.Status == "bot":
                await Gravar(banco, canal, conversa.Id, "usuario", "Resolveu, obrigado!", ct);
                await MudarStatus(banco, canal, conversa.Id, "bot", ct, tentativas: 0);
                await Gravar(banco, canal, conversa.Id, "bot", "Que ótimo! Posso ajudar em mais alguma coisa?", ct);
                return Results.Accepted();

            case "nao_resolveu" when conversa.Status == "bot":
                await Gravar(banco, canal, conversa.Id, "usuario", "Não resolveu.", ct);
                await MudarStatus(banco, canal, conversa.Id, "bot", ct, tentativas: conversa.Tentativas + 1);
                IniciarResposta(banco, canal, assistente, logs, conversa.Id, naoResolveu: true);
                return Results.Accepted();

            case "transferir_sim" when conversa.Status is "oferta" or "bot":
                await Gravar(banco, canal, conversa.Id, "usuario", "Sim, quero falar com o suporte.", ct);
                await Transferir(banco, canal, assistente, email, conversa, ct);
                return Results.Accepted();

            case "transferir_nao" when conversa.Status == "oferta":
                await Gravar(banco, canal, conversa.Id, "usuario", "Não, obrigado.", ct);
                await RecusarTransferencia(banco, canal, conversa, ct);
                return Results.Accepted();

            case "encerrar":
                await Gravar(banco, canal, conversa.Id, "sistema", "Conversa encerrada pela pessoa.", ct);
                await MudarStatus(banco, canal, conversa.Id, "encerrada", ct);
                return Results.Accepted();

            default:
                return ArenaHttp.Erro("Ação inválida para o momento da conversa.", 409);
        }
    }

    private static async Task<IResult> Digitando(HttpContext http, NpgsqlDataSource banco, SuporteCanal canal, CancellationToken ct)
    {
        var conversa = await PorToken(http, banco, ct);
        if (conversa is null || conversa.Status is not ("aguardando" or "humano")) return Results.NoContent();

        canal.Publicar(conversa.Id, new { tipo = "digitando", conversaId = conversa.Id, quem = "usuario" });
        return Results.NoContent();
    }

    private static async Task<IResult> EventosConversa(
        HttpContext http, NpgsqlDataSource banco, SuporteCanal canal, CancellationToken ct)
    {
        var conversa = await PorToken(http, banco, ct);
        if (conversa is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);

        var ouvinte = canal.OuvirConversa(conversa.Id);
        try
        {
            await SuporteCanal.Transmitir(http, ouvinte.Reader, ct);
        }
        finally
        {
            canal.Sair(conversa.Id, ouvinte);
        }
        return Results.Empty;
    }

    // ------------------------------------------------------------------
    // Assistente: responde em segundo plano e publica pelo canal.
    // ------------------------------------------------------------------
    private static void IniciarResposta(
        NpgsqlDataSource banco, SuporteCanal canal, AssistenteSuporte assistente, ILoggerFactory logs,
        long conversaId, bool naoResolveu)
    {
        canal.Publicar(conversaId, new { tipo = "digitando", conversaId, quem = "bot" });

        _ = Task.Run(async () =>
        {
            using var limite = new CancellationTokenSource(TimeSpan.FromSeconds(45));
            var ct = limite.Token;

            try
            {
                var conversa = await Carregar(banco, "c.id = $1", conversaId, ct);
                if (conversa is null || conversa.Status != "bot") return;

                // Limite de respostas do assistente por conversa.
                if (conversa.RespostasBot >= 40)
                {
                    await OferecerTransferencia(banco, canal, conversa.Id,
                        "Já conversamos bastante por aqui e quero garantir que você seja bem atendido.", ct);
                    return;
                }

                var historico = new List<AssistenteSuporte.Turno>();
                await using (var comando = ArenaHttp.Comando(banco,
                    """
                    SELECT autor, texto FROM (
                        SELECT autor, texto, id FROM public.suporte_mensagens
                        WHERE conversa_id = $1 AND autor IN ('usuario', 'bot')
                        ORDER BY id DESC LIMIT 16) x
                    ORDER BY id
                    """, conversaId))
                await using (var leitor = await comando.ExecuteReaderAsync(ct))
                {
                    while (await leitor.ReadAsync(ct))
                        historico.Add(new AssistenteSuporte.Turno(leitor.GetString(0), leitor.GetString(1)));
                }

                var resposta = await assistente.Responder(conversa.UsuarioId ?? 0, historico, naoResolveu, ct);
                logs.CreateLogger("Suporte").LogInformation(
                    "Conversa {Id}: resposta pronta ({Fonte}, sem solução: {SemSolucao}, quer humano: {Humano})",
                    conversaId, resposta.Fonte, resposta.SemSolucao, resposta.QuerHumano);

                await using (var contar = ArenaHttp.Comando(banco,
                    "UPDATE public.suporte_conversas SET respostas_bot = respostas_bot + 1 WHERE id = $1", conversaId))
                {
                    await contar.ExecuteNonQueryAsync(ct);
                }

                if (resposta.QuerHumano)
                {
                    await OferecerTransferencia(banco, canal, conversaId, resposta.Texto, ct);
                    return;
                }

                // Depois de 2 tentativas sem solução, a próxima resposta já
                // vem com a pergunta de transferência.
                if (conversa.Tentativas >= 2)
                {
                    await OferecerTransferencia(banco, canal, conversaId, resposta.Texto, ct);
                    return;
                }

                if (resposta.SemSolucao)
                {
                    await Gravar(banco, canal, conversaId, "bot", resposta.Texto, ct);
                    await MudarStatus(banco, canal, conversaId, "bot", ct, tentativas: conversa.Tentativas + 1);
                    return;
                }

                await Gravar(banco, canal, conversaId, "bot", resposta.Texto, ct,
                    acoes: new[] { "resolveu", "nao_resolveu" });
                logs.CreateLogger("Suporte").LogInformation("Conversa {Id}: resposta gravada e enviada", conversaId);
            }
            catch (Exception ex)
            {
                logs.CreateLogger("Suporte").LogError(ex, "Falha ao responder no chat de suporte");
                try
                {
                    await Gravar(banco, canal, conversaId, "bot",
                        "Tive um problema para responder agora. Quer que eu transfira você para o nosso suporte?",
                        CancellationToken.None, acoes: new[] { "transferir_sim", "transferir_nao" });
                    await MudarStatus(banco, canal, conversaId, "oferta", CancellationToken.None);
                }
                catch
                {
                    // sem banco: nada mais a fazer
                }
            }
        });
    }

    private static async Task OferecerTransferencia(NpgsqlDataSource banco, SuporteCanal canal, long id, string antes, CancellationToken ct)
    {
        await Gravar(banco, canal, id, "bot",
            antes.TrimEnd() + "\n\nDeseja que eu transfira você para um dos nossos suportes?", ct,
            acoes: new[] { "transferir_sim", "transferir_nao" });
        await MudarStatus(banco, canal, id, "oferta", ct);
    }

    private static async Task RecusarTransferencia(NpgsqlDataSource banco, SuporteCanal canal, Conversa conversa, CancellationToken ct)
    {
        await MudarStatus(banco, canal, conversa.Id, "bot", ct, tentativas: 0);
        await Gravar(banco, canal, conversa.Id, "bot",
            "Tudo bem! Continuo por aqui. Se quiser, me explique de outro jeito ou pergunte outra coisa.", ct);
    }

    private static async Task Transferir(
        NpgsqlDataSource banco, SuporteCanal canal, AssistenteSuporte assistente, EnviadorEmail email,
        Conversa conversa, CancellationToken ct)
    {
        if (!assistente.Online())
        {
            if (conversa.Email is null)
            {
                await MudarStatus(banco, canal, conversa.Id, "email", ct);
                await Gravar(banco, canal, conversa.Id, "sistema",
                    $"Nosso suporte está offline agora. Atendimento: {assistente.Horario}. " +
                    "Digite o seu e-mail para te respondermos assim que possível.", ct);
                return;
            }

            await TransferirForaDoHorario(banco, canal, assistente, email, conversa, ct);
            return;
        }

        await MudarStatus(banco, canal, conversa.Id, "aguardando", ct, extraSql: ", transferida_em = now()");
        await Gravar(banco, canal, conversa.Id, "sistema",
            $"Transferindo você para o suporte do ARENA (chamado #{NumeroChamado(conversa.Id)})… " +
            "Um atendente vai responder aqui mesmo em instantes. Pode ir escrevendo o que precisa.", ct);
        await AvisarAdministradores(banco, conversa, ct);

        await AvisarPessoa(banco, email, conversa,
            $"[ARENA Player Support] #{NumeroChamado(conversa.Id)}",
            $"Recebemos a sua solicitação (#{NumeroChamado(conversa.Id)}). Um atendente vai responder pelo chat do site; " +
            "se você sair, a resposta também chega por aqui. Para acompanhar ou adicionar algum comentário, " +
            "responda a este e-mail ou clique no link abaixo.", ct);
    }

    private static async Task TransferirForaDoHorario(
        NpgsqlDataSource banco, SuporteCanal canal, AssistenteSuporte assistente, EnviadorEmail email,
        Conversa conversa, CancellationToken ct)
    {
        await MudarStatus(banco, canal, conversa.Id, "aguardando", ct, extraSql: ", transferida_em = now()");

        var enviado = false;
        var numero = NumeroChamado(conversa.Id);
        if (assistente.EmailContato is string caixa)
        {
            enviado = await email.TentarEnviarChamado(
                caixa,
                $"[ARENA Suporte] Novo chamado #{numero} fora do horário",
                new Chamado(
                    numero,
                    null,
                    $"{conversa.Nome ?? "Um visitante"} ({conversa.Email}) pediu atendimento no chat fora do horário. " +
                    "Responda pelo painel (Administração → Suporte) ou respondendo a este e-mail.",
                    ArenaHttp.SitePrincipal + "/admin?aba=suporte&c=" + conversa.Id,
                    await ConversaDoChamado(banco, conversa.Id, conversa.Nome, ct),
                    ResponderPorEmail: false),
                ct,
                responderPara: conversa.Email);
        }

        await AvisarPessoa(banco, email, conversa,
            $"[ARENA Player Support] #{numero}",
            $"Recebemos a sua solicitação (#{numero}). Nosso suporte está offline agora ({assistente.Horario}) " +
            "e vai responder assim que voltar. Agora é só responder a este e-mail ou clicar no link abaixo para adicionar qualquer comentário.", ct);

        if (enviado)
        {
            await using var marcar = ArenaHttp.Comando(banco,
                "UPDATE public.suporte_conversas SET email_enviado_em = now() WHERE id = $1", conversa.Id);
            await marcar.ExecuteNonQueryAsync(ct);
        }

        await Gravar(banco, canal, conversa.Id, "sistema",
            $"Nosso suporte está offline agora. Atendimento: {assistente.Horario}. " +
            $"Sua conversa foi enviada para a equipe e a resposta vai para {conversa.Email}. " +
            "Se voltar aqui, você também verá a resposta neste chat.", ct);

        await AvisarAdministradores(banco, conversa, ct);
    }

    private static async Task AvisarAdministradores(NpgsqlDataSource banco, Conversa conversa, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT public.arena_notificar(u.id, 'suporte', 'Novo atendimento no chat',
                   COALESCE($2, 'Um visitante') || ' pediu para falar com o suporte.',
                   '/admin?aba=suporte&c=' || $1::text)
            FROM public.usuarios u
            WHERE u.administrador AND NOT u.desativado
            """,
            conversa.Id, (object?)conversa.Nome ?? DBNull.Value);
        await comando.ExecuteNonQueryAsync(ct);
    }

    // ------------------------------------------------------------------
    // Painel dos atendentes (administradores)
    // ------------------------------------------------------------------
    private static async Task<IResult> ListarAdmin(string? filtro, NpgsqlDataSource banco, AssistenteSuporte assistente, CancellationToken ct)
    {
        var abertas = filtro != "todas";
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT jsonb_build_object(
                'online', $2::boolean, 'horario', $3::text, 'ia', $4::boolean,
                'iaProvedor', $5::text, 'iaModelos', $6::text, 'iaErro', $7::text,
                'conversas', COALESCE(jsonb_agg(jsonb_build_object(
                    'id', c.id, 'status', c.status,
                    'nome', COALESCE(c.nome, u.nome), 'email', COALESCE(c.email, u.email),
                    'usuarioId', c.usuario_id, 'pagina', c.pagina,
                    'criadoEm', c.criado_em, 'atualizadoEm', c.atualizado_em,
                    'atendente', (SELECT a.nome FROM public.usuarios a WHERE a.id = c.atendente_id),
                    'emailEnviado', c.email_enviado_em IS NOT NULL,
                    'ultima', (SELECT jsonb_build_object('autor', m.autor, 'texto', left(m.texto, 140), 'criadoEm', m.criado_em)
                               FROM public.suporte_mensagens m WHERE m.conversa_id = c.id ORDER BY m.id DESC LIMIT 1),
                    'mensagens', (SELECT COUNT(*) FROM public.suporte_mensagens m WHERE m.conversa_id = c.id))
                    ORDER BY CASE c.status WHEN 'aguardando' THEN 0 WHEN 'humano' THEN 1 WHEN 'email' THEN 2
                                           WHEN 'oferta' THEN 3 WHEN 'bot' THEN 4 ELSE 5 END,
                             c.atualizado_em DESC), '[]'::jsonb))::text
            FROM (SELECT * FROM public.suporte_conversas
                  WHERE NOT $1::boolean OR status <> 'encerrada' OR atualizado_em > now() - INTERVAL '1 day'
                  ORDER BY atualizado_em DESC LIMIT 100) c
            LEFT JOIN public.usuarios u ON u.id = c.usuario_id
            """,
            abertas, assistente.Online(), assistente.Horario, assistente.IaConfigurada,
            assistente.NomeProvedorIA, string.Join(", ", assistente.ModelosIA),
            (object?)assistente.UltimoErroIA ?? DBNull.Value);

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> ConversaAdmin(long id, NpgsqlDataSource banco, AssistenteSuporte assistente, CancellationToken ct)
    {
        var conversa = await Carregar(banco, "c.id = $1", id, ct);
        if (conversa is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);

        return Results.Text(
            JsonSerializer.Serialize(new
            {
                id = conversa.Id,
                status = conversa.Status,
                nome = conversa.Nome,
                email = conversa.Email,
                usuarioId = conversa.UsuarioId,
                emailEnviado = conversa.EmailEnviadoEm is not null,
                mensagens = JsonDocument.Parse(await Mensagens(banco, id, ct)).RootElement
            }, new JsonSerializerOptions(JsonSerializerDefaults.Web)),
            "application/json");
    }

    private static async Task<IResult> ResponderAdmin(
        long id, MensagemRequest dados, HttpContext http, NpgsqlDataSource banco, SuporteCanal canal,
        EnviadorEmail email, CancellationToken ct)
    {
        var texto = (dados.Texto ?? "").Trim();
        if (texto.Length == 0) return ArenaHttp.Erro("Escreva uma mensagem.");
        if (texto.Length > 2000) return ArenaHttp.Erro("A mensagem pode ter no máximo 2000 caracteres.");

        var conversa = await Carregar(banco, "c.id = $1", id, ct);
        if (conversa is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);
        if (conversa.Status == "encerrada") return ArenaHttp.Erro("Conversa encerrada.", 409);

        var atendente = ArenaHttp.UsuarioId(http);
        await MudarStatus(banco, canal, id, "humano", ct, extraSql: $", atendente_id = {atendente}");
        var mensagem = await Gravar(banco, canal, id, "atendente", texto, ct, autorId: atendente);

        // Se a pessoa não está com o chat aberto e deixou e-mail, a resposta
        // também vai por e-mail.
        var porEmail = false;
        if (!canal.ConversaConectada(id))
        {
            var numero = NumeroChamado(id);
            porEmail = await AvisarPessoa(banco, email, conversa,
                $"[ARENA Player Support] Re: #{numero}",
                $"Só queríamos avisar que sua solicitação (#{numero}) foi atualizada. " +
                "Agora é só responder a este e-mail ou clicar no link abaixo para adicionar qualquer comentário.", ct);
        }

        return Results.Text(
            JsonSerializer.Serialize(new { mensagem = JsonDocument.Parse(mensagem).RootElement, porEmail },
                new JsonSerializerOptions(JsonSerializerDefaults.Web)),
            "application/json");
    }

    private static async Task<IResult> EncerrarAdmin(
        long id, NpgsqlDataSource banco, SuporteCanal canal, EnviadorEmail email, CancellationToken ct)
    {
        var conversa = await Carregar(banco, "c.id = $1", id, ct);
        if (conversa is null) return ArenaHttp.Erro("Conversa não encontrada.", 404);
        if (conversa.Status == "encerrada") return Results.NoContent();

        await Gravar(banco, canal, id, "sistema", "Atendimento encerrado pelo suporte. Obrigado pelo contato!", ct);
        await MudarStatus(banco, canal, id, "encerrada", ct);

        // Só avisa por e-mail quem chegou a falar com um atendente.
        if (conversa.Status is "humano" or "aguardando" && !canal.ConversaConectada(id))
        {
            var numero = NumeroChamado(id);
            await AvisarPessoa(banco, email, conversa,
                $"[ARENA Player Support] Re: #{numero} (resolvido)",
                $"A sua solicitação (#{numero}) foi marcada como resolvida. Se ainda precisar de ajuda, " +
                "abra um novo atendimento pelo chat do site.", ct);
        }

        return Results.NoContent();
    }

    private static async Task<IResult> EventosAtendentes(HttpContext http, SuporteCanal canal, CancellationToken ct)
    {
        var ouvinte = canal.OuvirAtendentes();
        try
        {
            await SuporteCanal.Transmitir(http, ouvinte.Reader, ct);
        }
        finally
        {
            canal.Sair(null, ouvinte);
        }
        return Results.Empty;
    }
}
