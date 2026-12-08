using System.Net.Mail;
using Npgsql;

namespace Arena.Api;

// Gestão de campeonatos pelo organizador (ou administrador):
// edição, exclusão, inscrições, organizadores e geração de confrontos.
public static class GestaoCampeonatosEndpoints
{
    public static readonly string[] Situacoes =
    {
        "Inscrições abertas",
        "Inscrições encerradas",
        "Em andamento",
        "Encerrado"
    };

    public sealed record EditarRequest(
        string? Nome,
        int LimiteEquipes,
        string? Status,
        string? Descricao,
        string? Formato,
        DateTimeOffset? InicioEm,
        string? Premiacao,
        string? Regulamento,
        string? Divisao = null,
        string? Split = null
    );

    public sealed record ExcluirRequest(string? Confirmacao);

    public sealed record OrganizadorRequest(string? Email);

    public sealed record GerarRequest(
        DateTimeOffset InicioEm,
        int DiasEntreRodadas,
        string? FormatoSerie,
        bool IdaEVolta
    );

    public static void MapearGestaoCampeonatos(this WebApplication app)
    {
        var grupo = app
            .MapGroup("/api/campeonatos/{id:int}/gestao")
            .RequireAuthorization()
            .ComProtecaoDeEscrita();

        grupo.MapGet("", Consultar);
        grupo.MapPost("/editar", Editar);
        grupo.MapPost("/excluir", Excluir);
        grupo.MapPost("/inscricoes/{equipeId:int}/remover", RemoverInscricao);
        grupo.MapPost("/organizadores", AdicionarOrganizador);
        grupo.MapPost("/organizadores/{usuarioId:int}/remover", RemoverOrganizador);
        grupo.MapPost("/gerar-confrontos", GerarConfrontos);
    }

    private static async Task<IResult?> Permissao(
        int id, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        return await ArenaHttp.PodeGerenciarCampeonato(banco, id, ArenaHttp.UsuarioId(context), ct) switch
        {
            null => ArenaHttp.Erro("Campeonato não encontrado.", 404),
            false => ArenaHttp.Erro("Somente um organizador deste campeonato pode gerenciá-lo.", 403),
            _ => null
        };
    }

    private static async Task<IResult> Consultar(
        int id, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        var permitido = await ArenaHttp.PodeGerenciarCampeonato(banco, id, ArenaHttp.UsuarioId(context), ct);

        if (permitido is null) return ArenaHttp.Erro("Campeonato não encontrado.", 404);
        if (permitido is false) return Results.Ok(new { podeGerenciar = false });

        const string sql = """
            SELECT jsonb_build_object(
                'podeGerenciar', TRUE,
                'situacoes', to_jsonb($2::text[]),
                'campeonato', jsonb_build_object(
                    'id', c.id, 'nome', c.nome, 'jogo', c.jogo, 'status', c.status,
                    'equipesInscritas', c.equipes_inscritas, 'limiteEquipes', c.limite_equipes,
                    'descricao', c.descricao, 'formato', c.formato, 'inicioEm', c.inicio_em,
                    'premiacao', c.premiacao, 'regulamento', c.regulamento,
                    'divisao', c.divisao, 'split', c.split
                ),
                'totalPartidas', (
                    SELECT COUNT(*) FROM public.campeonato_partidas p WHERE p.campeonato_id = c.id
                ),
                'inscricoes', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'equipeId', e.id, 'nome', e.nome, 'sigla', e.sigla,
                            'capitaoNome', u.nome, 'criadoEm', i.criado_em,
                            'protocolo', i.protocolo,
                            'temPartidas', EXISTS (
                                SELECT 1 FROM public.campeonato_partidas p
                                WHERE p.campeonato_id = c.id
                                  AND e.id IN (p.equipe_a_id, p.equipe_b_id)
                            )
                        )
                        ORDER BY i.criado_em
                    )
                    FROM public.campeonato_inscricoes i
                    JOIN public.equipes e ON e.id = i.equipe_id
                    JOIN public.usuarios u ON u.id = e.capitao_id
                    WHERE i.campeonato_id = c.id
                ), '[]'::jsonb),
                'organizadores', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object('usuarioId', u.id, 'nome', u.nome, 'email', u.email)
                        ORDER BY u.nome
                    )
                    FROM public.campeonato_organizadores o
                    JOIN public.usuarios u ON u.id = o.usuario_id
                    WHERE o.campeonato_id = c.id
                ), '[]'::jsonb)
            )::text
            FROM public.campeonatos c
            WHERE c.id = $1
            """;

        await using var comando = ArenaHttp.Comando(banco, sql, id, Situacoes);

        return Results.Content((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static string? Texto(string? valor, int maximo, string campo, Dictionary<string, string[]> erros)
    {
        var texto = valor?.Trim() ?? "";

        if (texto.Length > maximo)
        {
            erros[campo] = new[] { $"Use no máximo {maximo} caracteres." };
        }

        return texto.Length == 0 ? null : texto;
    }

    private static async Task<IResult> Editar(
        int id, EditarRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        if (await Permissao(id, context, banco, ct) is IResult negado) return negado;

        var erros = new Dictionary<string, string[]>();
        var nome = dados.Nome?.Trim() ?? "";

        if (nome.Length is < 3 or > 50)
            erros["nome"] = new[] { "O nome deve ter entre 3 e 50 caracteres." };

        string? jogo;
        await using (var ler = ArenaHttp.Comando(banco, "SELECT jogo FROM public.campeonatos WHERE id = $1", id))
        {
            jogo = await ler.ExecuteScalarAsync(ct) as string;
        }

        if (jogo == TftEndpoints.Jogo)
        {
            if (dados.LimiteEquipes is not (8 or 16 or 24 or 32 or 48 or 64))
                erros["limiteEquipes"] = new[] { "O torneio de TFT deve ter 8, 16, 24, 32, 48 ou 64 vagas." };
        }
        else if (dados.LimiteEquipes is not (4 or 8 or 12 or 16 or 20))
        {
            erros["limiteEquipes"] = new[] { "O campeonato deve ter 4, 8, 12, 16 ou 20 equipes." };
        }

        var status = dados.Status?.Trim() ?? "";

        if (!Situacoes.Contains(status))
            erros["status"] = new[] { "Escolha uma situação válida." };

        var descricao = Texto(dados.Descricao, 2000, "descricao", erros);
        var formato = Texto(dados.Formato, 120, "formato", erros);
        var premiacao = Texto(dados.Premiacao, 1000, "premiacao", erros);
        var regulamento = Texto(dados.Regulamento, 8000, "regulamento", erros);
        var divisao = dados.Divisao?.Trim().ToUpperInvariant() is { Length: 1 } d && "SABCD".Contains(d) ? d : null;
        var split = Texto(dados.Split, 20, "split", erros);

        if (erros.Count > 0) return Results.ValidationProblem(erros);

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.campeonatos
            SET nome = $2, limite_equipes = $3, status = $4, descricao = $5,
                formato = $6, inicio_em = $7, premiacao = $8, regulamento = $9,
                divisao = $10, split = $11
            WHERE id = $1 AND equipes_inscritas <= $3
            RETURNING id
            """,
            id, nome, dados.LimiteEquipes, status,
            (object?)descricao ?? DBNull.Value,
            (object?)formato ?? DBNull.Value,
            dados.InicioEm is DateTimeOffset inicio ? (object)inicio.UtcDateTime : DBNull.Value,
            (object?)premiacao ?? DBNull.Value,
            (object?)regulamento ?? DBNull.Value,
            (object?)divisao ?? DBNull.Value,
            (object?)split ?? DBNull.Value
        );

        comando.Parameters[4].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text;
        comando.Parameters[5].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Varchar;
        comando.Parameters[6].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.TimestampTz;
        comando.Parameters[7].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text;
        comando.Parameters[8].NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text;

        try
        {
            if (await comando.ExecuteScalarAsync(ct) is not int)
            {
                return ArenaHttp.Erro("O limite não pode ser menor que o número de equipes já inscritas.", 409);
            }
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.CheckViolation)
        {
            return ArenaHttp.Erro("O banco recusou um dos valores (regra de validação da tabela campeonatos).", 409);
        }

        return Results.Ok(new { mensagem = "Campeonato atualizado." });
    }

    // Exclui somente campeonatos sem partidas cadastradas. Inscrições e
    // organizadores são removidos junto, na mesma transação.
    private static async Task<IResult> Excluir(
        int id, ExcluirRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        if (await Permissao(id, context, banco, ct) is IResult negado) return negado;

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        await using (var ler = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT nome FROM public.campeonatos WHERE id = $1 FOR UPDATE",
            id))
        {
            if (await ler.ExecuteScalarAsync(ct) is not string nome)
                return ArenaHttp.Erro("Campeonato não encontrado.", 404);

            if (!string.Equals(dados.Confirmacao?.Trim(), nome, StringComparison.Ordinal))
                return ArenaHttp.Erro("Digite o nome exato do campeonato para confirmar a exclusão.");
        }

        await using (var partidas = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT EXISTS (SELECT 1 FROM public.campeonato_partidas WHERE campeonato_id = $1)
                OR EXISTS (SELECT 1 FROM public.tft_rodadas WHERE campeonato_id = $1)
            """,
            id))
        {
            if (await partidas.ExecuteScalarAsync(ct) is true)
                return ArenaHttp.Erro(
                    "Este campeonato já tem partidas e não pode ser excluído. Altere a situação para Encerrado.",
                    409
                );
        }

        foreach (var sql in new[]
        {
            "DELETE FROM public.campeonato_inscricoes WHERE campeonato_id = $1",
            "DELETE FROM public.campeonato_organizadores WHERE campeonato_id = $1",
            "DELETE FROM public.campeonatos WHERE id = $1"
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
            return ArenaHttp.Erro("Existem outros registros ligados a este campeonato.", 409);
        }

        return Results.Ok(new { mensagem = "Campeonato excluído." });
    }

    private static async Task<IResult> RemoverInscricao(
        int id, int equipeId, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        if (await Permissao(id, context, banco, ct) is IResult negado) return negado;

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        // Mesma ordem de travas da inscrição: campeonato primeiro.
        await using (var travar = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT id FROM public.campeonatos WHERE id = $1 FOR UPDATE",
            id))
        {
            await travar.ExecuteScalarAsync(ct);
        }

        await using (var partidas = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT EXISTS (
                SELECT 1 FROM public.campeonato_partidas
                WHERE campeonato_id = $1 AND $2 IN (equipe_a_id, equipe_b_id)
            )
            """,
            id, equipeId))
        {
            if (await partidas.ExecuteScalarAsync(ct) is true)
                return ArenaHttp.Erro("A equipe já tem partidas neste campeonato e não pode ser removida.", 409);
        }

        await using (var remover = ArenaHttp.Comando(
            conexao, transacao,
            """
            DELETE FROM public.campeonato_inscricoes
            WHERE campeonato_id = $1 AND equipe_id = $2
            RETURNING equipe_id
            """,
            id, equipeId))
        {
            if (await remover.ExecuteScalarAsync(ct) is not int)
                return ArenaHttp.Erro("Inscrição não encontrada.", 404);
        }

        await using (var contador = ArenaHttp.Comando(
            conexao, transacao,
            """
            UPDATE public.campeonatos
            SET equipes_inscritas = GREATEST(equipes_inscritas - 1, 0)
            WHERE id = $1
            """,
            id))
        {
            await contador.ExecuteNonQueryAsync(ct);
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new { mensagem = "Inscrição removida e vaga liberada." });
    }

    private static async Task<IResult> AdicionarOrganizador(
        int id, OrganizadorRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        if (await Permissao(id, context, banco, ct) is IResult negado) return negado;

        var email = dados.Email?.Trim().ToLowerInvariant() ?? "";

        if (email.Length > 254 || !MailAddress.TryCreate(email, out _))
            return ArenaHttp.Erro("Informe o e-mail de uma conta do ARENA.");

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.campeonato_organizadores (campeonato_id, usuario_id)
            SELECT $1, u.id
            FROM public.usuarios u
            WHERE lower(u.email) = $2 AND u.desativado = FALSE
            ON CONFLICT DO NOTHING
            RETURNING usuario_id
            """,
            id, email
        );

        if (await comando.ExecuteScalarAsync(ct) is not int)
        {
            return ArenaHttp.Erro("Nenhuma conta ativa com esse e-mail, ou ela já é organizadora.", 404);
        }

        return Results.Ok(new { mensagem = "Organizador adicionado." });
    }

    private static async Task<IResult> RemoverOrganizador(
        int id, int usuarioId, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        if (await Permissao(id, context, banco, ct) is IResult negado) return negado;

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            DELETE FROM public.campeonato_organizadores
            WHERE campeonato_id = $1
              AND usuario_id = $2
              AND (
                  SELECT COUNT(*) FROM public.campeonato_organizadores
                  WHERE campeonato_id = $1
              ) > 1
            RETURNING usuario_id
            """,
            id, usuarioId
        );

        if (await comando.ExecuteScalarAsync(ct) is not int)
        {
            return ArenaHttp.Erro("O campeonato precisa de pelo menos um organizador.", 409);
        }

        return Results.Ok(new { mensagem = "Organizador removido." });
    }

    // Pontos corridos (método do círculo): cada equipe enfrenta todas as
    // outras uma vez (ou duas, com ida e volta). Só funciona em campeonatos
    // ainda sem partidas, para não duplicar confrontos.
    private static async Task<IResult> GerarConfrontos(
        int id, GerarRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        if (await Permissao(id, context, banco, ct) is IResult negado) return negado;

        await using (var ler = ArenaHttp.Comando(banco, "SELECT jogo FROM public.campeonatos WHERE id = $1", id))
        {
            if (await ler.ExecuteScalarAsync(ct) as string == TftEndpoints.Jogo)
                return ArenaHttp.Erro("No TFT as partidas são em lobbies: use \"Gerar rodada\" na página do torneio.", 409);
        }

        var formato = dados.FormatoSerie?.Trim().ToUpperInvariant() ?? "MD1";

        if (formato is not ("MD1" or "MD3" or "MD5"))
            return ArenaHttp.Erro("Formato de série inválido.");

        if (dados.DiasEntreRodadas is < 0 or > 60)
            return ArenaHttp.Erro("Use de 0 a 60 dias entre as rodadas.");

        if (dados.InicioEm == default)
            return ArenaHttp.Erro("Informe a data e o horário da primeira rodada.");

        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        await using (var travar = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT id FROM public.campeonatos WHERE id = $1 FOR UPDATE",
            id))
        {
            await travar.ExecuteScalarAsync(ct);
        }

        await using (var existentes = ArenaHttp.Comando(
            conexao, transacao,
            "SELECT EXISTS (SELECT 1 FROM public.campeonato_partidas WHERE campeonato_id = $1)",
            id))
        {
            if (await existentes.ExecuteScalarAsync(ct) is true)
                return ArenaHttp.Erro("Este campeonato já tem partidas. A geração automática só vale para a tabela inicial.", 409);
        }

        var equipes = new List<int?>();

        await using (var ler = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT equipe_id FROM public.campeonato_inscricoes
            WHERE campeonato_id = $1
            ORDER BY criado_em, equipe_id
            """,
            id))
        {
            await using var leitor = await ler.ExecuteReaderAsync(ct);
            while (await leitor.ReadAsync(ct)) equipes.Add(leitor.GetInt32(0));
        }

        if (equipes.Count < 2)
            return ArenaHttp.Erro("São necessárias pelo menos duas equipes inscritas.", 409);

        if (equipes.Count % 2 == 1) equipes.Add(null); // folga

        var n = equipes.Count;
        var rodadas = new List<List<(int A, int B)>>();
        var giro = new List<int?>(equipes);

        for (var r = 0; r < n - 1; r++)
        {
            var jogos = new List<(int, int)>();

            for (var i = 0; i < n / 2; i++)
            {
                var casa = giro[i];
                var fora = giro[n - 1 - i];

                if (casa is int a && fora is int b)
                {
                    // Alterna o mando para equilibrar o lado inicial.
                    jogos.Add(r % 2 == 0 ? (a, b) : (b, a));
                }
            }

            rodadas.Add(jogos);

            // Mantém o primeiro fixo e gira os demais.
            var ultimo = giro[n - 1];
            giro.RemoveAt(n - 1);
            giro.Insert(1, ultimo);
        }

        if (dados.IdaEVolta)
        {
            rodadas.AddRange(
                rodadas.Select(r => r.Select(j => (j.B, j.A)).ToList()).ToList()
            );
        }

        var total = 0;

        for (var r = 0; r < rodadas.Count; r++)
        {
            var inicio = dados.InicioEm.UtcDateTime.AddDays(r * dados.DiasEntreRodadas);

            foreach (var (a, b) in rodadas[r])
            {
                await using var inserir = ArenaHttp.Comando(
                    conexao, transacao,
                    """
                    INSERT INTO public.campeonato_partidas
                        (campeonato_id, rodada, equipe_a_id, equipe_b_id, inicio_em, status, formato_serie)
                    VALUES ($1, $2, $3, $4, $5, 'agendada', $6)
                    """,
                    id, r + 1, a, b, inicio, formato
                );

                await inserir.ExecuteNonQueryAsync(ct);
                total++;
            }
        }

        await transacao.CommitAsync(ct);

        return Results.Ok(new
        {
            mensagem = $"{total} partidas geradas em {rodadas.Count} rodadas.",
            partidas = total,
            rodadas = rodadas.Count
        });
    }
}
