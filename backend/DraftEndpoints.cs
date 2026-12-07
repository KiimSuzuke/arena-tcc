using System.Text.Json;
using Npgsql;

namespace Arena.Api;

// Champion Select 5v5 do ARENA.
//
// * Cada jogo de uma série (partida_jogos) pode ter um Draft.
// * O organizador do campeonato (ou um administrador) conduz o Draft.
// * Cada ban/pick é gravado no banco na hora: recarregar a página não perde nada.
// * O prazo de cada ação é controlado pelo servidor (prazo_em). Quando ele
//   passa, a regra explícita de DraftRegras.RegraExpiracao é aplicada na
//   próxima consulta ou ação — nunca um campeão aleatório.
public static class DraftEndpoints
{
    public sealed record CriarDraftRequest(int? SegundosPorAcao);

    public sealed record ConfigurarRequest(int SegundosPorAcao);

    public sealed record JogadorRequest(string? Lado, string? Posicao, int? UsuarioId);

    public sealed record AcaoRequest(int Ordem, string? CampeaoId, string? Posicao);

    public sealed record TrocaRequest(string? Lado, string? PosicaoA, string? PosicaoB);

    private sealed class Linha
    {
        public int Id;
        public int CampeonatoId;
        public int PartidaId;
        public int JogoId;
        public string JogoStatus = "";
        public int AzulId;
        public int VermelhaId;
        public string Formato = "";
        public int Segundos;
        public string Status = "";
        public int AcaoAtual;
        public DateTime? PrazoEm;
    }

    public static void MapearDraft(this WebApplication app)
    {
        app.MapPost(
            "/api/campeonatos/{id:int}/confrontos/{partidaId:int}/serie/jogos/{numero:int}/draft",
            Criar
        ).RequireAuthorization().ComProtecaoDeEscrita();

        var grupo = app.MapGroup("/api/drafts").ComProtecaoDeEscrita();

        grupo.MapGet("", Historico);
        grupo.MapGet("/{draftId:int}", Consultar);

        grupo.MapPost("/{draftId:int}/configurar", Configurar).RequireAuthorization();
        grupo.MapPost("/{draftId:int}/jogadores", DefinirJogador).RequireAuthorization();
        grupo.MapPost("/{draftId:int}/iniciar", Iniciar).RequireAuthorization();
        grupo.MapPost("/{draftId:int}/acoes", RegistrarAcao).RequireAuthorization();
        grupo.MapPost("/{draftId:int}/pausar", Pausar).RequireAuthorization();
        grupo.MapPost("/{draftId:int}/retomar", Retomar).RequireAuthorization();
        grupo.MapPost("/{draftId:int}/desfazer", Desfazer).RequireAuthorization();
        grupo.MapPost("/{draftId:int}/trocar-posicoes", TrocarPosicoes).RequireAuthorization();
        grupo.MapPost("/{draftId:int}/cancelar", Cancelar).RequireAuthorization();
    }

    // ------------------------------------------------------------------
    // Criação
    // ------------------------------------------------------------------

    private static async Task<IResult> Criar(
        int id,
        int partidaId,
        int numero,
        CriarDraftRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        SincronizadorCampeoes sincronizador,
        CancellationToken ct)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);

        if (await ArenaHttp.PodeGerenciarCampeonato(banco, id, usuarioId, ct) is not true)
        {
            return ArenaHttp.Erro("Somente um organizador deste campeonato pode abrir o Draft.", 403);
        }

        var segundos = dados.SegundosPorAcao ?? 30;

        if (segundos is < 10 or > 300)
        {
            return ArenaHttp.Erro("O tempo por ação deve ficar entre 10 e 300 segundos.");
        }

        // O Draft referencia campeões do catálogo local.
        var falha = await CampeoesEndpoints.PrepararCatalogo(sincronizador, ct);
        if (falha is not null) return falha;

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        int jogoId, azul, vermelha;
        string statusJogo;

        await using (var jogo = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT j.id, j.equipe_azul_id, j.equipe_vermelha_id, j.status
            FROM public.partida_jogos j
            JOIN public.campeonato_partidas p ON p.id = j.partida_id
            WHERE j.partida_id = $1 AND j.numero = $2 AND p.campeonato_id = $3
            FOR UPDATE OF j
            """,
            partidaId, (short)numero, id))
        {
            await using var leitor = await jogo.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
            {
                return ArenaHttp.Erro("Jogo não encontrado. Crie o jogo da série antes de abrir o Draft.", 404);
            }

            jogoId = leitor.GetInt32(0);
            azul = leitor.GetInt32(1);
            vermelha = leitor.GetInt32(2);
            statusJogo = leitor.GetString(3);
        }

        if (statusJogo != "pendente")
        {
            return ArenaHttp.Erro("Este jogo já foi finalizado.", 409);
        }

        await using (var existente = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT id FROM public.drafts WHERE jogo_id = $1",
            jogoId))
        {
            if (await existente.ExecuteScalarAsync(ct) is int draftExistente)
            {
                return Results.Ok(new { id = draftExistente, jaExistia = true });
            }
        }

        int draftId;

        await using (var inserir = ArenaHttp.Comando(
            conexao, transacao,
            """
            INSERT INTO public.drafts (jogo_id, formato, segundos_por_acao, criado_por)
            VALUES ($1, 'torneio_padrao', $2, $3)
            RETURNING id
            """,
            jogoId, (short)segundos, usuarioId))
        {
            draftId = (int)(await inserir.ExecuteScalarAsync(ct))!;
        }

        // Cria os dez espaços e já preenche com as posições definidas no
        // elenco de cada equipe (equipe_integrantes.posicao).
        await using (var vagas = ArenaHttp.Comando(
            conexao, transacao,
            """
            INSERT INTO public.draft_jogadores (draft_id, lado, posicao, usuario_id)
            SELECT $1, lados.lado, pos.posicao, (
                SELECT i.usuario_id
                FROM public.equipe_integrantes i
                JOIN public.usuarios u ON u.id = i.usuario_id
                WHERE i.equipe_id = lados.equipe_id
                  AND i.posicao = pos.posicao
                  AND u.desativado = FALSE
            )
            FROM (VALUES ('AZUL', $2::int), ('VERMELHO', $3::int)) AS lados (lado, equipe_id)
            CROSS JOIN (VALUES ('TOP'), ('JGL'), ('MID'), ('AD'), ('SUP')) AS pos (posicao)
            """,
            draftId, azul, vermelha))
        {
            await vagas.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Json(new { id = draftId, jaExistia = false }, statusCode: StatusCodes.Status201Created);
    }

    // ------------------------------------------------------------------
    // Consulta e histórico
    // ------------------------------------------------------------------

    private static async Task<IResult> Consultar(
        int draftId,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        var linha = await Carregar(conexao, transacao, draftId, ct);

        if (linha is null)
        {
            return ArenaHttp.Erro("Draft não encontrado.", 404);
        }

        await AplicarPrazo(conexao, transacao, linha, ct);
        await transacao.CommitAsync(ct);

        return await Estado(banco, draftId, ArenaHttp.UsuarioId(context), ct);
    }

    private static async Task<IResult> Historico(
        int? campeonatoId,
        int? equipeId,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        const string sql = """
            SELECT COALESCE(jsonb_agg(item ORDER BY item->>'concluidoEm' DESC NULLS LAST, (item->>'id')::int DESC), '[]'::jsonb)::text
            FROM (
                SELECT jsonb_build_object(
                    'id', d.id,
                    'status', d.status,
                    'concluidoEm', d.concluido_em,
                    'criadoEm', d.criado_em,
                    'jogoNumero', j.numero,
                    'formatoSerie', p.formato_serie,
                    'partidaId', p.id,
                    'rodada', p.rodada,
                    'campeonato', jsonb_build_object('id', c.id, 'nome', c.nome),
                    'azul', jsonb_build_object('id', ea.id, 'nome', ea.nome, 'sigla', ea.sigla),
                    'vermelho', jsonb_build_object('id', ev.id, 'nome', ev.nome, 'sigla', ev.sigla),
                    'vencedoraId', j.vencedora_id,
                    'picks', COALESCE((
                        SELECT jsonb_agg(
                            jsonb_build_object('lado', a.lado, 'posicao', a.posicao, 'campeaoId', a.campeao_id)
                            ORDER BY a.ordem
                        )
                        FROM public.draft_acoes a
                        WHERE a.draft_id = d.id AND a.tipo = 'PICK'
                    ), '[]'::jsonb)
                ) AS item
                FROM public.drafts d
                JOIN public.partida_jogos j ON j.id = d.jogo_id
                JOIN public.campeonato_partidas p ON p.id = j.partida_id
                JOIN public.campeonatos c ON c.id = p.campeonato_id
                JOIN public.equipes ea ON ea.id = j.equipe_azul_id
                JOIN public.equipes ev ON ev.id = j.equipe_vermelha_id
                WHERE ($1::int IS NULL OR c.id = $1)
                  AND ($2::int IS NULL OR $2 IN (j.equipe_azul_id, j.equipe_vermelha_id))
                ORDER BY d.id DESC
                LIMIT 100
            ) AS lista
            """;

        await using var comando = banco.CreateCommand(sql);
        comando.Parameters.Add(new NpgsqlParameter { Value = (object?)campeonatoId ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer });
        comando.Parameters.Add(new NpgsqlParameter { Value = (object?)equipeId ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer });

        return Results.Content((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    // Estado completo do Draft para a tela.
    private static async Task<IResult> Estado(
        NpgsqlDataSource banco,
        int draftId,
        int usuarioId,
        CancellationToken ct)
    {
        const string sql = """
            SELECT jsonb_build_object(
                'id', d.id,
                'formato', d.formato,
                'status', d.status,
                'acaoAtual', d.acao_atual,
                'segundosPorAcao', d.segundos_por_acao,
                'prazoEm', d.prazo_em,
                'motivoPausa', d.motivo_pausa,
                'versao', d.versao,
                'criadoEm', d.criado_em,
                'iniciadoEm', d.iniciado_em,
                'concluidoEm', d.concluido_em,
                'servidorAgora', NOW(),
                'campeonato', jsonb_build_object('id', c.id, 'nome', c.nome),
                'partida', jsonb_build_object(
                    'id', p.id, 'rodada', p.rodada,
                    'formatoSerie', p.formato_serie, 'status', p.status
                ),
                'jogo', jsonb_build_object(
                    'id', j.id, 'numero', j.numero,
                    'status', j.status, 'vencedoraId', j.vencedora_id
                ),
                'azul', jsonb_build_object('id', ea.id, 'nome', ea.nome, 'sigla', ea.sigla),
                'vermelho', jsonb_build_object('id', ev.id, 'nome', ev.nome, 'sigla', ev.sigla),
                'jogadores', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'lado', dj.lado,
                            'posicao', dj.posicao,
                            'usuarioId', dj.usuario_id,
                            'nome', CASE WHEN u.desativado THEN 'Conta desativada' ELSE u.nome END
                        )
                        ORDER BY dj.lado, array_position(ARRAY['TOP','JGL','MID','AD','SUP']::varchar[], dj.posicao)
                    )
                    FROM public.draft_jogadores dj
                    LEFT JOIN public.usuarios u ON u.id = dj.usuario_id
                    WHERE dj.draft_id = d.id
                ), '[]'::jsonb),
                'elencos', jsonb_build_object(
                    'AZUL', COALESCE((
                        SELECT jsonb_agg(jsonb_build_object('usuarioId', u.id, 'nome', u.nome, 'posicao', i.posicao) ORDER BY u.nome)
                        FROM public.equipe_integrantes i
                        JOIN public.usuarios u ON u.id = i.usuario_id
                        WHERE i.equipe_id = ea.id AND u.desativado = FALSE
                    ), '[]'::jsonb),
                    'VERMELHO', COALESCE((
                        SELECT jsonb_agg(jsonb_build_object('usuarioId', u.id, 'nome', u.nome, 'posicao', i.posicao) ORDER BY u.nome)
                        FROM public.equipe_integrantes i
                        JOIN public.usuarios u ON u.id = i.usuario_id
                        WHERE i.equipe_id = ev.id AND u.desativado = FALSE
                    ), '[]'::jsonb)
                ),
                'acoes', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'ordem', a.ordem,
                            'tipo', a.tipo,
                            'lado', a.lado,
                            'campeaoId', a.campeao_id,
                            'campeaoNome', lc.nome,
                            'imagem', CASE WHEN lc.id IS NULL THEN NULL ELSE
                                'https://ddragon.leagueoflegends.com/cdn/' || lc.versao || '/img/champion/' || lc.imagem END,
                            'posicao', a.posicao,
                            'expirou', a.expirou,
                            'realizadoEm', a.realizado_em
                        )
                        ORDER BY a.ordem
                    )
                    FROM public.draft_acoes a
                    LEFT JOIN public.lol_campeoes lc ON lc.id = a.campeao_id
                    WHERE a.draft_id = d.id
                ), '[]'::jsonb)
            )::text
            FROM public.drafts d
            JOIN public.partida_jogos j ON j.id = d.jogo_id
            JOIN public.campeonato_partidas p ON p.id = j.partida_id
            JOIN public.campeonatos c ON c.id = p.campeonato_id
            JOIN public.equipes ea ON ea.id = j.equipe_azul_id
            JOIN public.equipes ev ON ev.id = j.equipe_vermelha_id
            WHERE d.id = $1
            """;

        await using var comando = ArenaHttp.Comando(banco, sql, draftId);

        if (await comando.ExecuteScalarAsync(ct) is not string json)
        {
            return ArenaHttp.Erro("Draft não encontrado.", 404);
        }

        using var documento = JsonDocument.Parse(json);
        var campeonatoId = documento.RootElement
            .GetProperty("campeonato").GetProperty("id").GetInt32();

        var podeGerenciar = usuarioId > 0 &&
            await ArenaHttp.PodeGerenciarCampeonato(banco, campeonatoId, usuarioId, ct) is true;

        var ladosCapitao = new List<string>();

        if (usuarioId > 0)
        {
            await using var capitao = ArenaHttp.Comando(
                banco,
                "SELECT id FROM public.equipes WHERE id IN ($1, $2) AND capitao_id = $3",
                documento.RootElement.GetProperty("azul").GetProperty("id").GetInt32(),
                documento.RootElement.GetProperty("vermelho").GetProperty("id").GetInt32(),
                usuarioId);

            await using var leitor = await capitao.ExecuteReaderAsync(ct);

            while (await leitor.ReadAsync(ct))
            {
                var equipe = leitor.GetInt32(0);
                if (equipe == documento.RootElement.GetProperty("azul").GetProperty("id").GetInt32()) ladosCapitao.Add("AZUL");
                if (equipe == documento.RootElement.GetProperty("vermelho").GetProperty("id").GetInt32()) ladosCapitao.Add("VERMELHO");
            }
        }

        var formato = documento.RootElement.GetProperty("formato").GetString() ?? "torneio_padrao";

        return Results.Json(new
        {
            draft = documento.RootElement.Clone(),
            sequencia = DraftRegras.Sequencia(formato),
            regraExpiracao = DraftRegras.RegraExpiracao,
            podeGerenciar,
            ladosCapitao
        });
    }

    // ------------------------------------------------------------------
    // Infraestrutura das alterações
    // ------------------------------------------------------------------

    private static async Task<Linha?> Carregar(
        NpgsqlConnection conexao,
        NpgsqlTransaction transacao,
        int draftId,
        CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT d.id, p.campeonato_id, p.id, j.id, j.status,
                   j.equipe_azul_id, j.equipe_vermelha_id,
                   d.formato, d.segundos_por_acao, d.status, d.acao_atual, d.prazo_em
            FROM public.drafts d
            JOIN public.partida_jogos j ON j.id = d.jogo_id
            JOIN public.campeonato_partidas p ON p.id = j.partida_id
            WHERE d.id = $1
            FOR UPDATE OF d
            """,
            draftId
        );

        await using var leitor = await comando.ExecuteReaderAsync(ct);

        if (!await leitor.ReadAsync(ct)) return null;

        return new Linha
        {
            Id = leitor.GetInt32(0),
            CampeonatoId = leitor.GetInt32(1),
            PartidaId = leitor.GetInt32(2),
            JogoId = leitor.GetInt32(3),
            JogoStatus = leitor.GetString(4),
            AzulId = leitor.GetInt32(5),
            VermelhaId = leitor.GetInt32(6),
            Formato = leitor.GetString(7),
            Segundos = leitor.GetInt16(8),
            Status = leitor.GetString(9),
            AcaoAtual = leitor.GetInt16(10),
            PrazoEm = leitor.IsDBNull(11) ? null : leitor.GetDateTime(11)
        };
    }

    // Aplica a regra de tempo esgotado para todas as ações vencidas.
    private static async Task AplicarPrazo(
        NpgsqlConnection conexao,
        NpgsqlTransaction transacao,
        Linha linha,
        CancellationToken ct)
    {
        var sequencia = DraftRegras.Sequencia(linha.Formato);
        var alterou = false;

        while (
            linha.Status == "em_andamento" &&
            linha.PrazoEm is DateTime prazo &&
            prazo <= DateTime.UtcNow &&
            linha.AcaoAtual <= sequencia.Count
        )
        {
            var etapa = sequencia[linha.AcaoAtual - 1];
            alterou = true;

            if (etapa.Tipo == DraftRegras.Ban)
            {
                await using var inserir = ArenaHttp.Comando(
                    conexao, transacao,
                    """
                    INSERT INTO public.draft_acoes (draft_id, ordem, tipo, lado, expirou, realizado_em)
                    VALUES ($1, $2, 'BAN', $3, TRUE, $4)
                    """,
                    linha.Id, (short)etapa.Ordem, etapa.Lado, prazo
                );

                await inserir.ExecuteNonQueryAsync(ct);

                linha.AcaoAtual++;

                if (linha.AcaoAtual > sequencia.Count)
                {
                    linha.Status = "concluido";
                    linha.PrazoEm = null;
                }
                else
                {
                    // O tempo da próxima ação começou quando o anterior acabou.
                    linha.PrazoEm = prazo.AddSeconds(linha.Segundos);
                }
            }
            else
            {
                linha.Status = "pausado";
                linha.PrazoEm = null;
            }
        }

        if (!alterou) return;

        await using var salvar = ArenaHttp.Comando(
            conexao, transacao,
            """
            UPDATE public.drafts
            SET status = $2::varchar,
                acao_atual = $3,
                prazo_em = $4,
                motivo_pausa = CASE WHEN $2::varchar = 'pausado'
                    THEN 'Tempo esgotado em um pick. O organizador decide quando retomar.'
                    ELSE NULL END,
                concluido_em = CASE WHEN $2::varchar = 'concluido' THEN NOW() ELSE concluido_em END,
                versao = versao + 1
            WHERE id = $1
            """,
            linha.Id,
            linha.Status,
            (short)linha.AcaoAtual,
            linha.PrazoEm is DateTime p ? (object)p : DBNull.Value
        );

        // DBNull precisa de tipo explícito para timestamptz.
        salvar.Parameters[3].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.TimestampTz;

        await salvar.ExecuteNonQueryAsync(ct);
    }

    // Executa uma alteração do organizador com o Draft travado.
    // A função devolve um erro (IResult) ou null para confirmar.
    private static async Task<IResult> Alterar(
        int draftId,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct,
        Func<NpgsqlConnection, NpgsqlTransaction, Linha, int, Task<IResult?>> acao,
        bool capitaoNaVez = false)
    {
        var usuarioId = ArenaHttp.UsuarioId(context);

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        var linha = await Carregar(conexao, transacao, draftId, ct);

        if (linha is null)
        {
            return ArenaHttp.Erro("Draft não encontrado.", 404);
        }

        var organizador = await ArenaHttp.PodeGerenciarCampeonato(banco, linha.CampeonatoId, usuarioId, ct) is true;

        if (!organizador && !capitaoNaVez)
        {
            return ArenaHttp.Erro("Somente um organizador deste campeonato pode conduzir o Draft.", 403);
        }

        await AplicarPrazo(conexao, transacao, linha, ct);

        // Capitães: só fazem o ban/pick do próprio lado, na vez dele.
        if (!organizador)
        {
            var lados = await LadosDoCapitao(conexao, transacao, linha, usuarioId, ct);

            if (lados.Count == 0)
            {
                await transacao.CommitAsync(ct);
                return ArenaHttp.Erro("Somente os capitães das equipes ou um organizador escolhem neste Draft.", 403);
            }

            var sequenciaAtual = DraftRegras.Sequencia(linha.Formato);
            var etapaAtual = linha.AcaoAtual >= 1 && linha.AcaoAtual <= sequenciaAtual.Count
                ? sequenciaAtual[linha.AcaoAtual - 1]
                : null;

            if (etapaAtual is null || !lados.Contains(etapaAtual.Lado))
            {
                await transacao.CommitAsync(ct);
                return ArenaHttp.Erro("Ainda não é a vez do seu time.", 409);
            }
        }

        IResult? erro;

        try
        {
            erro = await acao(conexao, transacao, linha, usuarioId);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return ArenaHttp.Erro(
                ex.ConstraintName switch
                {
                    "draft_acoes_campeao_unico" => "Este campeão já foi banido ou escolhido neste Draft.",
                    "draft_acoes_posicao_unica" => "Esta posição já tem um campeão neste lado.",
                    "draft_jogadores_usuario_unico" => "Este jogador já está escalado em outra posição.",
                    _ => "A seleção mudou. Atualize o Draft e tente novamente."
                },
                409
            );
        }

        if (erro is not null)
        {
            // Mantém a aplicação do prazo mesmo quando a ação é recusada.
            await transacao.CommitAsync(ct);
            return erro;
        }

        await using (var versao = ArenaHttp.Comando(
            conexao, transacao,
            "UPDATE public.drafts SET versao = versao + 1 WHERE id = $1",
            draftId))
        {
            await versao.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return await Estado(banco, draftId, usuarioId, ct);
    }

    // Descarta um Draft não concluído (ex.: aberto por engano ou abandonado),
    // liberando o jogo para um novo Draft ou para o registro do resultado.
    private static async Task<IResult> Cancelar(
        int draftId, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        var linha = await Carregar(conexao, transacao, draftId, ct);
        if (linha is null) return ArenaHttp.Erro("Draft não encontrado.", 404);

        if (await ArenaHttp.PodeGerenciarCampeonato(banco, linha.CampeonatoId, ArenaHttp.UsuarioId(context), ct) is not true)
            return ArenaHttp.Erro("Somente um organizador deste campeonato pode cancelar o Draft.", 403);

        if (linha.Status == "concluido")
            return ArenaHttp.Erro("Drafts concluídos fazem parte do histórico e não podem ser cancelados.", 409);

        foreach (var sql in new[]
        {
            "DELETE FROM public.draft_acoes WHERE draft_id = $1",
            "DELETE FROM public.draft_jogadores WHERE draft_id = $1",
            "DELETE FROM public.drafts WHERE id = $1"
        })
        {
            await using var comando = ArenaHttp.Comando(conexao, transacao, sql, draftId);
            await comando.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new
        {
            mensagem = "Draft cancelado.",
            campeonatoId = linha.CampeonatoId,
            partidaId = linha.PartidaId
        });
    }

    private static async Task<List<string>> LadosDoCapitao(
        NpgsqlConnection conexao, NpgsqlTransaction transacao, Linha linha, int usuarioId, CancellationToken ct)
    {
        var lados = new List<string>();

        await using var comando = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT id FROM public.equipes WHERE id IN ($1, $2) AND capitao_id = $3",
            linha.AzulId, linha.VermelhaId, usuarioId);

        await using var leitor = await comando.ExecuteReaderAsync(ct);

        while (await leitor.ReadAsync(ct))
        {
            var equipe = leitor.GetInt32(0);
            if (equipe == linha.AzulId) lados.Add("AZUL");
            if (equipe == linha.VermelhaId) lados.Add("VERMELHO");
        }

        return lados;
    }

    private static string? Normalizar(string? valor, params string[] permitidos)
    {
        var texto = valor?.Trim().ToUpperInvariant() ?? "";
        return permitidos.Contains(texto) ? texto : null;
    }

    // ------------------------------------------------------------------
    // Ações do organizador
    // ------------------------------------------------------------------

    private static Task<IResult> Configurar(
        int draftId, ConfigurarRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct) =>
        Alterar(draftId, context, banco, ct, async (conexao, transacao, linha, _) =>
        {
            if (linha.Status != "preparando")
                return ArenaHttp.Erro("O tempo só pode ser alterado antes de iniciar o Draft.", 409);

            if (dados.SegundosPorAcao is < 10 or > 300)
                return ArenaHttp.Erro("O tempo por ação deve ficar entre 10 e 300 segundos.");

            await using var comando = ArenaHttp.Comando(
                conexao, transacao,
                "UPDATE public.drafts SET segundos_por_acao = $2 WHERE id = $1",
                linha.Id, (short)dados.SegundosPorAcao
            );

            await comando.ExecuteNonQueryAsync(ct);
            return null;
        });

    private static Task<IResult> DefinirJogador(
        int draftId, JogadorRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct) =>
        Alterar(draftId, context, banco, ct, async (conexao, transacao, linha, _) =>
        {
            var lado = Normalizar(dados.Lado, DraftRegras.Azul, DraftRegras.Vermelho);
            var posicao = Normalizar(dados.Posicao, ArenaHttp.Posicoes);

            if (lado is null || posicao is null)
                return ArenaHttp.Erro("Informe o lado e a posição.");

            if (linha.Status == "concluido" && linha.JogoStatus != "pendente")
                return ArenaHttp.Erro("O jogo já foi finalizado.", 409);

            if (dados.UsuarioId is int jogador)
            {
                var equipeId = lado == DraftRegras.Azul ? linha.AzulId : linha.VermelhaId;

                await using var verificar = ArenaHttp.Comando(
                    conexao, transacao,
                    """
                    SELECT EXISTS (
                        SELECT 1
                        FROM public.equipe_integrantes i
                        JOIN public.usuarios u ON u.id = i.usuario_id
                        WHERE i.equipe_id = $1 AND i.usuario_id = $2 AND u.desativado = FALSE
                    )
                    """,
                    equipeId, jogador
                );

                if (await verificar.ExecuteScalarAsync(ct) is not true)
                    return ArenaHttp.Erro("O jogador não faz parte do elenco desta equipe.");
            }

            await using var comando = ArenaHttp.Comando(
                conexao, transacao,
                """
                UPDATE public.draft_jogadores
                SET usuario_id = $4
                WHERE draft_id = $1 AND lado = $2 AND posicao = $3
                """,
                linha.Id, lado, posicao,
                dados.UsuarioId is int u ? (object)u : DBNull.Value
            );

            comando.Parameters[3].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;

            await comando.ExecuteNonQueryAsync(ct);
            return null;
        });

    private static Task<IResult> Iniciar(
        int draftId, HttpContext context, NpgsqlDataSource banco, CancellationToken ct) =>
        Alterar(draftId, context, banco, ct, async (conexao, transacao, linha, _) =>
        {
            if (linha.Status != "preparando")
                return ArenaHttp.Erro("Este Draft já foi iniciado.", 409);

            if (linha.JogoStatus != "pendente")
                return ArenaHttp.Erro("O jogo já foi finalizado.", 409);

            await using var comando = ArenaHttp.Comando(
                conexao, transacao,
                """
                UPDATE public.drafts
                SET status = 'em_andamento',
                    acao_atual = 1,
                    iniciado_em = NOW(),
                    prazo_em = NOW() + make_interval(secs => segundos_por_acao)
                WHERE id = $1
                """,
                linha.Id
            );

            await comando.ExecuteNonQueryAsync(ct);
            return null;
        });

    private static Task<IResult> RegistrarAcao(
        int draftId, AcaoRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct) =>
        Alterar(draftId, context, banco, ct, async (conexao, transacao, linha, usuarioId) =>
        {
            var sequencia = DraftRegras.Sequencia(linha.Formato);

            if (linha.Status == "pausado")
                return ArenaHttp.Erro("O Draft está pausado. Retome para continuar.", 409);

            if (linha.Status != "em_andamento")
                return ArenaHttp.Erro(
                    linha.Status == "concluido" ? "O Draft já foi concluído." : "Inicie o Draft primeiro.",
                    409
                );

            // Evita envio duplicado ou atrasado (outra pessoa já agiu, ou o
            // tempo do ban acabou entre a escolha e o envio).
            if (dados.Ordem != linha.AcaoAtual)
                return ArenaHttp.Erro("A vez mudou. A tela foi atualizada com a etapa atual.", 409);

            var etapa = sequencia[linha.AcaoAtual - 1];
            var campeaoId = dados.CampeaoId?.Trim() ?? "";

            if (campeaoId.Length is < 1 or > 40)
                return ArenaHttp.Erro("Selecione um campeão.");

            await using (var campeao = ArenaHttp.Comando(
                conexao, transacao,
                "SELECT ativo FROM public.lol_campeoes WHERE id = $1",
                campeaoId))
            {
                if (await campeao.ExecuteScalarAsync(ct) is not true)
                    return ArenaHttp.Erro("Campeão inválido ou indisponível.");
            }

            await using (var usado = ArenaHttp.Comando(
                conexao, transacao,
                "SELECT tipo FROM public.draft_acoes WHERE draft_id = $1 AND campeao_id = $2",
                linha.Id, campeaoId))
            {
                if (await usado.ExecuteScalarAsync(ct) is string tipoUsado)
                    return ArenaHttp.Erro(
                        tipoUsado == DraftRegras.Ban
                            ? "Este campeão foi banido e não pode ser escolhido."
                            : "Este campeão já foi escolhido neste Draft.",
                        409
                    );
            }

            string? posicao = null;

            if (etapa.Tipo == DraftRegras.Pick)
            {
                posicao = Normalizar(dados.Posicao, ArenaHttp.Posicoes);

                if (posicao is null)
                    return ArenaHttp.Erro("Escolha a posição deste pick.");
            }

            await using (var inserir = ArenaHttp.Comando(
                conexao, transacao,
                """
                INSERT INTO public.draft_acoes
                    (draft_id, ordem, tipo, lado, campeao_id, posicao, realizado_por)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                """,
                linha.Id, (short)etapa.Ordem, etapa.Tipo, etapa.Lado, campeaoId,
                (object?)posicao ?? DBNull.Value, usuarioId))
            {
                inserir.Parameters[5].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Varchar;
                await inserir.ExecuteNonQueryAsync(ct);
            }

            var concluiu = linha.AcaoAtual >= sequencia.Count;

            await using (var avancar = ArenaHttp.Comando(
                conexao, transacao,
                concluiu
                    ? """
                      UPDATE public.drafts
                      SET acao_atual = 21, status = 'concluido', prazo_em = NULL,
                          concluido_em = NOW()
                      WHERE id = $1
                      """
                    : """
                      UPDATE public.drafts
                      SET acao_atual = acao_atual + 1,
                          prazo_em = NOW() + make_interval(secs => segundos_por_acao)
                      WHERE id = $1
                      """,
                linha.Id))
            {
                await avancar.ExecuteNonQueryAsync(ct);
            }

            return null;
        }, capitaoNaVez: true);

    private static Task<IResult> Pausar(
        int draftId, HttpContext context, NpgsqlDataSource banco, CancellationToken ct) =>
        Alterar(draftId, context, banco, ct, async (conexao, transacao, linha, _) =>
        {
            if (linha.Status != "em_andamento")
                return ArenaHttp.Erro("O Draft não está em andamento.", 409);

            await using var comando = ArenaHttp.Comando(
                conexao, transacao,
                """
                UPDATE public.drafts
                SET status = 'pausado', prazo_em = NULL,
                    motivo_pausa = 'Pausado pelo organizador.'
                WHERE id = $1
                """,
                linha.Id
            );

            await comando.ExecuteNonQueryAsync(ct);
            return null;
        });

    // Retomar reinicia o tempo da ação atual.
    private static Task<IResult> Retomar(
        int draftId, HttpContext context, NpgsqlDataSource banco, CancellationToken ct) =>
        Alterar(draftId, context, banco, ct, async (conexao, transacao, linha, _) =>
        {
            if (linha.Status != "pausado")
                return ArenaHttp.Erro("O Draft não está pausado.", 409);

            await using var comando = ArenaHttp.Comando(
                conexao, transacao,
                """
                UPDATE public.drafts
                SET status = 'em_andamento', motivo_pausa = NULL,
                    prazo_em = NOW() + make_interval(secs => segundos_por_acao)
                WHERE id = $1
                """,
                linha.Id
            );

            await comando.ExecuteNonQueryAsync(ct);
            return null;
        });

    // Corrige um clique errado: remove a última ação e volta uma etapa.
    // O Draft fica pausado para o organizador retomar quando estiver pronto.
    private static Task<IResult> Desfazer(
        int draftId, HttpContext context, NpgsqlDataSource banco, CancellationToken ct) =>
        Alterar(draftId, context, banco, ct, async (conexao, transacao, linha, _) =>
        {
            if (linha.JogoStatus != "pendente")
                return ArenaHttp.Erro("O jogo já tem resultado; o Draft não pode mais mudar.", 409);

            if (linha.Status == "preparando" || linha.AcaoAtual <= 1)
                return ArenaHttp.Erro("Não há ação para desfazer.", 409);

            await using (var remover = ArenaHttp.Comando(
                conexao, transacao,
                "DELETE FROM public.draft_acoes WHERE draft_id = $1 AND ordem = $2",
                linha.Id, (short)(linha.AcaoAtual - 1)))
            {
                await remover.ExecuteNonQueryAsync(ct);
            }

            await using var voltar = ArenaHttp.Comando(
                conexao, transacao,
                """
                UPDATE public.drafts
                SET acao_atual = acao_atual - 1,
                    status = 'pausado',
                    prazo_em = NULL,
                    concluido_em = NULL,
                    motivo_pausa = 'Última ação desfeita pelo organizador.'
                WHERE id = $1
                """,
                linha.Id
            );

            await voltar.ExecuteNonQueryAsync(ct);
            return null;
        });

    // Troca as posições de dois picks do mesmo lado (como a troca de rotas
    // no fim do Champion Select).
    private static Task<IResult> TrocarPosicoes(
        int draftId, TrocaRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct) =>
        Alterar(draftId, context, banco, ct, async (conexao, transacao, linha, _) =>
        {
            var lado = Normalizar(dados.Lado, DraftRegras.Azul, DraftRegras.Vermelho);
            var a = Normalizar(dados.PosicaoA, ArenaHttp.Posicoes);
            var b = Normalizar(dados.PosicaoB, ArenaHttp.Posicoes);

            if (lado is null || a is null || b is null || a == b)
                return ArenaHttp.Erro("Informe o lado e duas posições diferentes.");

            if (linha.JogoStatus != "pendente")
                return ArenaHttp.Erro("O jogo já tem resultado; o Draft não pode mais mudar.", 409);

            // Duas linhas são reescritas para não violar a posição única no
            // meio da troca. As ordens originais são preservadas.
            var picks = new List<(short Ordem, string Campeao, string Posicao, int? Autor, DateTime Em)>();

            await using (var ler = ArenaHttp.Comando(
                conexao, transacao,
                """
                SELECT ordem, campeao_id, posicao, realizado_por, realizado_em
                FROM public.draft_acoes
                WHERE draft_id = $1 AND lado = $2 AND posicao IN ($3, $4)
                """,
                linha.Id, lado, a, b))
            {
                await using var leitor = await ler.ExecuteReaderAsync(ct);

                while (await leitor.ReadAsync(ct))
                {
                    picks.Add((
                        leitor.GetInt16(0),
                        leitor.GetString(1),
                        leitor.GetString(2),
                        leitor.IsDBNull(3) ? null : leitor.GetInt32(3),
                        leitor.GetDateTime(4)
                    ));
                }
            }

            if (picks.Count == 0)
                return ArenaHttp.Erro("Ainda não há picks nessas posições.", 409);

            await using (var remover = ArenaHttp.Comando(
                conexao, transacao,
                "DELETE FROM public.draft_acoes WHERE draft_id = $1 AND ordem = ANY($2)",
                linha.Id, picks.Select(p => p.Ordem).ToArray()))
            {
                await remover.ExecuteNonQueryAsync(ct);
            }

            foreach (var pick in picks)
            {
                var novaPosicao = pick.Posicao == a ? b : a;

                await using var inserir = ArenaHttp.Comando(
                    conexao, transacao,
                    """
                    INSERT INTO public.draft_acoes
                        (draft_id, ordem, tipo, lado, campeao_id, posicao, realizado_por, realizado_em)
                    VALUES ($1, $2, 'PICK', $3, $4, $5, $6, $7)
                    """,
                    linha.Id, pick.Ordem, lado, pick.Campeao, novaPosicao,
                    pick.Autor is int autor ? (object)autor : DBNull.Value, pick.Em
                );

                inserir.Parameters[5].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Integer;
                await inserir.ExecuteNonQueryAsync(ct);
            }

            return null;
        });
}
