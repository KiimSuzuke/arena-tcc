using Npgsql;

namespace Arena.Api;

// Séries MD1/MD3/MD5: cada confronto (campeonato_partidas) tem um ou mais
// jogos (partida_jogos). Cada jogo pode ter o seu próprio Draft.
// Quando uma equipe atinge as vitórias necessárias, o confronto é finalizado
// exatamente como no registro de resultado já existente (status 'finalizada'
// + vencedora_id), mantendo a classificação e as estatísticas funcionando.
public static class SeriesEndpoints
{
    public sealed record NovoJogoRequest(int EquipeAzulId);

    public sealed record ResultadoJogoRequest(int VencedoraId);

    public static int JogosMaximos(string formato) => formato switch
    {
        "MD3" => 3,
        "MD5" => 5,
        _ => 1
    };

    public static int VitoriasNecessarias(string formato) =>
        JogosMaximos(formato) / 2 + 1;

    public static void MapearSeries(this WebApplication app)
    {
        var grupo = app
            .MapGroup("/api/campeonatos/{id:int}/confrontos/{partidaId:int}/serie")
            .ComProtecaoDeEscrita();

        grupo.MapGet("", Consultar);
        grupo.MapPost("/jogos", CriarJogo).RequireAuthorization();
        grupo.MapPost("/jogos/{numero:int}/resultado", RegistrarResultadoJogo)
            .RequireAuthorization();
    }

    private static async Task<IResult> Consultar(
        int id,
        int partidaId,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        var podeGerenciar = await ArenaHttp.PodeGerenciarCampeonato(
            banco, id, ArenaHttp.UsuarioId(context), ct
        );

        if (podeGerenciar is null)
        {
            return ArenaHttp.Erro("Campeonato não encontrado.", 404);
        }

        const string sql = """
            SELECT jsonb_build_object(
                'campeonato', jsonb_build_object('id', c.id, 'nome', c.nome),
                'partida', jsonb_build_object(
                    'id', p.id,
                    'rodada', p.rodada,
                    'status', p.status,
                    'inicioEm', p.inicio_em,
                    'formatoSerie', p.formato_serie,
                    'vencedoraId', p.vencedora_id,
                    'equipeA', jsonb_build_object('id', a.id, 'nome', a.nome, 'sigla', a.sigla),
                    'equipeB', jsonb_build_object('id', b.id, 'nome', b.nome, 'sigla', b.sigla)
                ),
                'jogos', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'id', j.id,
                            'numero', j.numero,
                            'status', j.status,
                            'vencedoraId', j.vencedora_id,
                            'equipeAzulId', j.equipe_azul_id,
                            'equipeVermelhaId', j.equipe_vermelha_id,
                            'draft', (
                                SELECT jsonb_build_object('id', d.id, 'status', d.status)
                                FROM public.drafts d
                                WHERE d.jogo_id = j.id
                            )
                        )
                        ORDER BY j.numero
                    )
                    FROM public.partida_jogos j
                    WHERE j.partida_id = p.id
                ), '[]'::jsonb)
            )::text
            FROM public.campeonato_partidas p
            JOIN public.campeonatos c ON c.id = p.campeonato_id
            JOIN public.equipes a ON a.id = p.equipe_a_id
            JOIN public.equipes b ON b.id = p.equipe_b_id
            WHERE p.id = $1 AND p.campeonato_id = $2
            """;

        await using var comando = ArenaHttp.Comando(banco, sql, partidaId, id);

        if (await comando.ExecuteScalarAsync(ct) is not string json)
        {
            return ArenaHttp.Erro("Partida não encontrada neste campeonato.", 404);
        }

        // Acrescenta permissões e regras da série sem montar outro objeto.
        using var documento = System.Text.Json.JsonDocument.Parse(json);
        var formato = documento.RootElement
            .GetProperty("partida").GetProperty("formatoSerie").GetString() ?? "MD1";

        return Results.Json(new
        {
            dados = documento.RootElement.Clone(),
            podeGerenciar = podeGerenciar.Value,
            jogosMaximos = JogosMaximos(formato),
            vitoriasNecessarias = VitoriasNecessarias(formato)
        });
    }

    // Cria o próximo jogo da série com a equipe escolhida no lado azul.
    private static async Task<IResult> CriarJogo(
        int id,
        int partidaId,
        NovoJogoRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        if (await ArenaHttp.PodeGerenciarCampeonato(banco, id, ArenaHttp.UsuarioId(context), ct) is not true)
        {
            return ArenaHttp.Erro("Somente um organizador deste campeonato pode criar jogos.", 403);
        }

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        int equipeA, equipeB;
        string status, formato;

        await using (var partida = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT equipe_a_id, equipe_b_id, status, formato_serie
            FROM public.campeonato_partidas
            WHERE id = $1 AND campeonato_id = $2
            FOR UPDATE
            """,
            partidaId, id))
        {
            await using var leitor = await partida.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
            {
                return ArenaHttp.Erro("Partida não encontrada.", 404);
            }

            equipeA = leitor.GetInt32(0);
            equipeB = leitor.GetInt32(1);
            status = leitor.GetString(2);
            formato = leitor.GetString(3);
        }

        if (status != "agendada")
        {
            return ArenaHttp.Erro("A série já foi finalizada.", 409);
        }

        if (dados.EquipeAzulId != equipeA && dados.EquipeAzulId != equipeB)
        {
            return ArenaHttp.Erro("Escolha uma das equipes do confronto para o lado azul.");
        }

        int quantidade;
        bool pendente;

        await using (var jogos = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT COUNT(*)::int, COALESCE(BOOL_OR(status = 'pendente'), FALSE)
            FROM public.partida_jogos
            WHERE partida_id = $1
            """,
            partidaId))
        {
            await using var leitor = await jogos.ExecuteReaderAsync(ct);
            await leitor.ReadAsync(ct);
            quantidade = leitor.GetInt32(0);
            pendente = leitor.GetBoolean(1);
        }

        if (pendente)
        {
            return ArenaHttp.Erro("Registre o vencedor do jogo atual antes de criar o próximo.", 409);
        }

        if (quantidade >= JogosMaximos(formato))
        {
            return ArenaHttp.Erro($"A série {formato} já tem todos os jogos.", 409);
        }

        var vermelha = dados.EquipeAzulId == equipeA ? equipeB : equipeA;

        await using var inserir = ArenaHttp.Comando(
            conexao, transacao,
            """
            INSERT INTO public.partida_jogos
                (partida_id, numero, equipe_azul_id, equipe_vermelha_id)
            VALUES ($1, $2, $3, $4)
            RETURNING id
            """,
            partidaId, (short)(quantidade + 1), dados.EquipeAzulId, vermelha
        );

        var jogoId = (int)(await inserir.ExecuteScalarAsync(ct))!;

        await transacao.CommitAsync(ct);

        return Results.Json(
            new { id = jogoId, numero = quantidade + 1 },
            statusCode: StatusCodes.Status201Created
        );
    }

    private static async Task<IResult> RegistrarResultadoJogo(
        int id,
        int partidaId,
        int numero,
        ResultadoJogoRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        CancellationToken ct)
    {
        if (await ArenaHttp.PodeGerenciarCampeonato(banco, id, ArenaHttp.UsuarioId(context), ct) is not true)
        {
            return ArenaHttp.Erro("Somente um organizador deste campeonato pode registrar resultados.", 403);
        }

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        string status, formato;

        await using (var partida = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT status, formato_serie
            FROM public.campeonato_partidas
            WHERE id = $1 AND campeonato_id = $2
            FOR UPDATE
            """,
            partidaId, id))
        {
            await using var leitor = await partida.ExecuteReaderAsync(ct);

            if (!await leitor.ReadAsync(ct))
            {
                return ArenaHttp.Erro("Partida não encontrada.", 404);
            }

            status = leitor.GetString(0);
            formato = leitor.GetString(1);
        }

        if (status != "agendada")
        {
            return ArenaHttp.Erro("A série já foi finalizada.", 409);
        }

        // Um Draft iniciado precisa terminar antes do resultado do jogo.
        await using (var draft = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT d.status
            FROM public.partida_jogos j
            JOIN public.drafts d ON d.jogo_id = j.id
            WHERE j.partida_id = $1 AND j.numero = $2
            """,
            partidaId, (short)numero))
        {
            if (await draft.ExecuteScalarAsync(ct) is string situacao && situacao != "concluido")
            {
                return ArenaHttp.Erro("Conclua o Draft deste jogo antes de registrar o vencedor.", 409);
            }
        }

        await using (var atualizar = ArenaHttp.Comando(
            conexao, transacao,
            """
            UPDATE public.partida_jogos
            SET vencedora_id = $3, status = 'finalizado'
            WHERE partida_id = $1
              AND numero = $2
              AND status = 'pendente'
              AND $3 IN (equipe_azul_id, equipe_vermelha_id)
            RETURNING id
            """,
            partidaId, (short)numero, dados.VencedoraId))
        {
            if (await atualizar.ExecuteScalarAsync(ct) is not int)
            {
                return ArenaHttp.Erro(
                    "Não foi possível registrar: o jogo não existe, já foi finalizado ou a equipe não participa dele.",
                    409
                );
            }
        }

        // Verifica se alguma equipe venceu a série.
        int? campea = null;

        await using (var placar = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT vencedora_id
            FROM public.partida_jogos
            WHERE partida_id = $1 AND vencedora_id IS NOT NULL
            GROUP BY vencedora_id
            HAVING COUNT(*) >= $2
            """,
            partidaId, VitoriasNecessarias(formato)))
        {
            if (await placar.ExecuteScalarAsync(ct) is int vencedora)
            {
                campea = vencedora;
            }
        }

        if (campea is int equipeCampea)
        {
            await using var finalizar = ArenaHttp.Comando(
                conexao, transacao,
                """
                UPDATE public.campeonato_partidas
                SET status = 'finalizada', vencedora_id = $2
                WHERE id = $1 AND status = 'agendada'
                """,
                partidaId, equipeCampea
            );

            await finalizar.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new
        {
            numero,
            vencedoraId = dados.VencedoraId,
            serieFinalizada = campea is not null,
            vencedoraSerieId = campea,
            mensagem = campea is null
                ? "Resultado do jogo registrado."
                : "Resultado registrado. A série foi finalizada."
        });
    }
}
