using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;

namespace Arena.Api;

// Draft rápido: qualquer pessoa cria uma sala e recebe um link para cada time
// e um para espectadores (sem precisar de conta). Séries de 1 a 5 jogos nos
// modos Normal, Fearless (campeões escolhidos não voltam) e Ironman (nem
// escolhidos nem banidos voltam). O estado fica no servidor; os navegadores
// consultam a cada segundo.
public static class SalasDraftEndpoints
{
    public sealed record CriarSalaRequest(
        string? NomeA, string? NomeB, string? Modo, int Jogos, int Segundos, string[]? Desativados);

    public sealed record AcaoSalaRequest(string? Codigo, string? CampeaoId, bool TrocarLados);

    private const string Sequencia = "torneio_padrao";

    public static void MapearSalasDraft(this WebApplication app)
    {
        var grupo = app.MapGroup("/api/salas");

        grupo.AddEndpointFilter(async (contexto, proximo) =>
        {
            var http = contexto.HttpContext;
            http.Response.Headers.CacheControl = "no-store";

            if (!HttpMethods.IsGet(http.Request.Method) &&
                (http.Request.Headers["X-Arena-Request"] != "1" ||
                 !ArenaHttp.OrigemPermitida(http.Request.Headers.Origin.ToString())))
            {
                return ArenaHttp.Erro("Requisição inválida.", 403);
            }

            return await proximo(contexto);
        });

        grupo.MapPost("", Criar).RequireRateLimiting("salas");
        grupo.MapGet("/{id:guid}", Consultar);
        grupo.MapPost("/{id:guid}/pronto", (Guid id, AcaoSalaRequest d, NpgsqlDataSource b, CancellationToken ct) => Alterar(id, d, b, ct, Pronto));
        grupo.MapPost("/{id:guid}/hover", (Guid id, AcaoSalaRequest d, NpgsqlDataSource b, CancellationToken ct) => Alterar(id, d, b, ct, Hover));
        grupo.MapPost("/{id:guid}/confirmar", (Guid id, AcaoSalaRequest d, NpgsqlDataSource b, CancellationToken ct) => Alterar(id, d, b, ct, Confirmar));
        grupo.MapPost("/{id:guid}/proximo", (Guid id, AcaoSalaRequest d, NpgsqlDataSource b, CancellationToken ct) => Alterar(id, d, b, ct, Proximo));
    }

    private static string Hash(string codigo) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("sala:" + codigo))).ToLowerInvariant();

    private static string NovoCodigo() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(18)).Replace('+', '-').Replace('/', '_').TrimEnd('=');

    private static string Agora() => DateTimeOffset.UtcNow.ToString("O");

    // ------------------------------------------------------------------
    // Criação
    // ------------------------------------------------------------------
    private static async Task<IResult> Criar(
        CriarSalaRequest dados,
        HttpContext context,
        NpgsqlDataSource banco,
        SincronizadorCampeoes sincronizador,
        CancellationToken ct)
    {
        var nomeA = (dados.NomeA ?? "").Trim();
        var nomeB = (dados.NomeB ?? "").Trim();
        if (nomeA.Length == 0) nomeA = "Time 1";
        if (nomeB.Length == 0) nomeB = "Time 2";

        var modo = dados.Modo is "fearless" or "ironman" ? dados.Modo : "normal";
        var erros = new Dictionary<string, string[]>();

        if (nomeA.Length > 40 || nomeB.Length > 40) erros["nome"] = new[] { "Use até 40 caracteres no nome do time." };
        if (dados.Jogos is < 1 or > 5) erros["jogos"] = new[] { "Escolha de 1 a 5 jogos." };
        if (dados.Segundos is < 10 or > 300) erros["segundos"] = new[] { "O tempo por ação vai de 10 a 300 segundos." };
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        var falha = await CampeoesEndpoints.PrepararCatalogo(sincronizador, ct);
        if (falha is not null) return falha;

        // Só campeões que existem no catálogo podem ser desativados.
        var desativados = Array.Empty<string>();

        if (dados.Desativados is { Length: > 0 })
        {
            await using var validar = ArenaHttp.Comando(
                banco,
                "SELECT COALESCE(array_agg(id ORDER BY id), '{}') FROM public.lol_campeoes WHERE id = ANY($1)",
                (object)dados.Desativados.Take(170).ToArray());
            desativados = (string[])(await validar.ExecuteScalarAsync(ct))!;
        }

        var id = Guid.NewGuid();
        var codigoA = NovoCodigo();
        var codigoB = NovoCodigo();

        var estado = new JsonObject
        {
            ["status"] = "aguardando",
            ["jogoAtual"] = 1,
            ["acaoAtual"] = 1,
            ["prazoEm"] = null,
            ["prontoA"] = false,
            ["prontoB"] = false,
            ["hover"] = new JsonObject { ["A"] = null, ["B"] = null },
            ["jogos"] = new JsonArray(NovoJogo(1, "A"))
        };

        await using (var limpar = banco.CreateCommand(
            "DELETE FROM public.draft_salas WHERE atualizado_em < NOW() - INTERVAL '30 days'"))
        {
            await limpar.ExecuteNonQueryAsync(ct);
        }

        var usuarioId = ArenaHttp.UsuarioId(context);

        await using (var inserir = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.draft_salas
                (id, codigo_a, codigo_b, nome_a, nome_b, modo, total_jogos, segundos, desativados, estado, criado_por)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
            """,
            id, Hash(codigoA), Hash(codigoB), nomeA, nomeB, modo,
            (short)dados.Jogos, (short)dados.Segundos, (object)desativados, estado.ToJsonString(),
            usuarioId > 0 ? (object)usuarioId : DBNull.Value))
        {
            await inserir.ExecuteNonQueryAsync(ct);
        }

        return Results.Json(new { id, codigoA, codigoB }, statusCode: StatusCodes.Status201Created);
    }

    private static JsonObject NovoJogo(int numero, string azul) => new()
    {
        ["numero"] = numero,
        ["azul"] = azul,
        ["acoes"] = new JsonArray()
    };

    // ------------------------------------------------------------------
    // Leitura e alterações
    // ------------------------------------------------------------------
    private sealed class Sala
    {
        public Guid Id;
        public string HashA = "";
        public string HashB = "";
        public string NomeA = "";
        public string NomeB = "";
        public string Modo = "";
        public int TotalJogos;
        public int Segundos;
        public string[] Desativados = Array.Empty<string>();
        public JsonObject Estado = new();
        public int Versao;
    }

    private static async Task<Sala?> Carregar(NpgsqlConnection conexao, NpgsqlTransaction? transacao, Guid id, bool travar, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            conexao, transacao,
            """
            SELECT codigo_a, codigo_b, nome_a, nome_b, modo, total_jogos, segundos, desativados, estado::text, versao
            FROM public.draft_salas WHERE id = $1
            """ + (travar ? " FOR UPDATE" : ""),
            id);

        await using var leitor = await comando.ExecuteReaderAsync(ct);
        if (!await leitor.ReadAsync(ct)) return null;

        return new Sala
        {
            Id = id,
            HashA = leitor.GetString(0),
            HashB = leitor.GetString(1),
            NomeA = leitor.GetString(2),
            NomeB = leitor.GetString(3),
            Modo = leitor.GetString(4),
            TotalJogos = leitor.GetInt16(5),
            Segundos = leitor.GetInt16(6),
            Desativados = leitor.GetFieldValue<string[]>(7),
            Estado = JsonNode.Parse(leitor.GetString(8))!.AsObject(),
            Versao = leitor.GetInt32(9)
        };
    }

    private static string? TimeDoCodigo(Sala sala, string? codigo)
    {
        if (string.IsNullOrWhiteSpace(codigo) || codigo.Length > 64) return null;
        var hash = Encoding.ASCII.GetBytes(Hash(codigo.Trim()));
        if (CryptographicOperations.FixedTimeEquals(hash, Encoding.ASCII.GetBytes(sala.HashA))) return "A";
        if (CryptographicOperations.FixedTimeEquals(hash, Encoding.ASCII.GetBytes(sala.HashB))) return "B";
        return null;
    }

    private static JsonObject JogoAtual(Sala sala) =>
        sala.Estado["jogos"]!.AsArray()[(int)sala.Estado["jogoAtual"]! - 1]!.AsObject();

    // Time (A/B) que age na etapa atual.
    private static (DraftRegras.Etapa Etapa, string Time)? Vez(Sala sala)
    {
        if ((string?)sala.Estado["status"] != "em_andamento") return null;

        var etapas = DraftRegras.Sequencia(Sequencia);
        var acao = (int)sala.Estado["acaoAtual"]!;
        if (acao < 1 || acao > etapas.Count) return null;

        var etapa = etapas[acao - 1];
        var azul = (string)JogoAtual(sala)["azul"]!;
        var time = etapa.Lado == DraftRegras.Azul ? azul : (azul == "A" ? "B" : "A");
        return (etapa, time);
    }

    // Campeões indisponíveis no jogo atual: desativados, já usados neste jogo
    // e, conforme o modo, usados nos jogos anteriores da série.
    private static HashSet<string> Bloqueados(Sala sala, out HashSet<string> serie)
    {
        var etapas = DraftRegras.Sequencia(Sequencia);
        var bloqueados = new HashSet<string>(sala.Desativados);
        serie = new HashSet<string>();
        var atual = (int)sala.Estado["jogoAtual"]!;

        foreach (var jogo in sala.Estado["jogos"]!.AsArray())
        {
            var numero = (int)jogo!["numero"]!;

            foreach (var acao in jogo["acoes"]!.AsArray())
            {
                var campeao = (string?)acao!["campeaoId"];
                if (campeao is null) continue;

                if (numero == atual)
                {
                    bloqueados.Add(campeao);
                    continue;
                }

                var tipo = etapas[(int)acao["ordem"]! - 1].Tipo;

                if (sala.Modo == "ironman" || (sala.Modo == "fearless" && tipo == DraftRegras.Pick))
                {
                    bloqueados.Add(campeao);
                    serie.Add(campeao);
                }
            }
        }

        return bloqueados;
    }

    private static void Registrar(Sala sala, string? campeaoId, bool expirou)
    {
        var acao = (int)sala.Estado["acaoAtual"]!;

        JogoAtual(sala)["acoes"]!.AsArray().Add(new JsonObject
        {
            ["ordem"] = acao,
            ["campeaoId"] = campeaoId,
            ["expirou"] = expirou
        });

        sala.Estado["hover"] = new JsonObject { ["A"] = null, ["B"] = null };

        if (acao >= DraftRegras.Sequencia(Sequencia).Count)
        {
            var ultimo = (int)sala.Estado["jogoAtual"]! >= sala.TotalJogos;
            sala.Estado["status"] = ultimo ? "concluida" : "jogo_concluido";
            sala.Estado["prazoEm"] = null;
            return;
        }

        sala.Estado["acaoAtual"] = acao + 1;
        sala.Estado["prazoEm"] = DateTimeOffset.UtcNow.AddSeconds(sala.Segundos).ToString("O");
    }

    // Tempo esgotado: confirma o campeão em destaque (hover) se houver; sem
    // destaque, o ban fica vazio e o pick espera o time escolher (sem relógio).
    private static bool AplicarPrazo(Sala sala)
    {
        var mudou = false;

        for (var i = 0; i < 25; i++)
        {
            if (Vez(sala) is not { } vez) break;
            if (sala.Estado["prazoEm"] is not JsonNode prazoNo) break;
            if (DateTimeOffset.Parse((string)prazoNo!) > DateTimeOffset.UtcNow) break;

            var hover = (string?)sala.Estado["hover"]![vez.Time];
            var bloqueados = Bloqueados(sala, out _);

            if (hover is not null && !bloqueados.Contains(hover))
            {
                Registrar(sala, hover, false);
            }
            else if (vez.Etapa.Tipo == DraftRegras.Ban)
            {
                Registrar(sala, null, true);
            }
            else
            {
                sala.Estado["prazoEm"] = null;
            }

            mudou = true;
        }

        return mudou;
    }

    private static async Task Salvar(NpgsqlConnection conexao, NpgsqlTransaction transacao, Sala sala, CancellationToken ct)
    {
        await using var comando = ArenaHttp.Comando(
            conexao, transacao,
            "UPDATE public.draft_salas SET estado = $2::jsonb, versao = versao + 1, atualizado_em = NOW() WHERE id = $1",
            sala.Id, sala.Estado.ToJsonString());
        await comando.ExecuteNonQueryAsync(ct);
        sala.Versao++;
    }

    private static object Resposta(Sala sala, string? time)
    {
        var bloqueados = Bloqueados(sala, out var serie);
        var vez = Vez(sala);

        return new
        {
            id = sala.Id,
            nomes = new { A = sala.NomeA, B = sala.NomeB },
            modo = sala.Modo,
            totalJogos = sala.TotalJogos,
            segundos = sala.Segundos,
            desativados = sala.Desativados,
            versao = sala.Versao,
            servidorAgora = DateTimeOffset.UtcNow,
            seuTime = time,
            vez = vez is { } v ? new { time = v.Time, tipo = v.Etapa.Tipo, lado = v.Etapa.Lado, fase = v.Etapa.Fase, ordem = v.Etapa.Ordem } : null,
            sequencia = DraftRegras.Sequencia(Sequencia),
            bloqueadosSerie = serie,
            indisponiveis = bloqueados,
            estado = sala.Estado
        };
    }

    private static async Task<IResult> Consultar(Guid id, string? t, NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        var sala = await Carregar(conexao, transacao, id, travar: true, ct);
        if (sala is null) return ArenaHttp.Erro("Sala de Draft não encontrada.", 404);

        if (AplicarPrazo(sala)) await Salvar(conexao, transacao, sala, ct);
        await transacao.CommitAsync(ct);

        return Results.Json(Resposta(sala, TimeDoCodigo(sala, t)));
    }

    private static async Task<IResult> Alterar(
        Guid id, AcaoSalaRequest dados, NpgsqlDataSource banco, CancellationToken ct,
        Func<Sala, string, AcaoSalaRequest, NpgsqlDataSource, CancellationToken, Task<IResult?>> acao)
    {
        await using var conexao = await banco.OpenConnectionAsync(ct);
        await using var transacao = await conexao.BeginTransactionAsync(ct);

        var sala = await Carregar(conexao, transacao, id, travar: true, ct);
        if (sala is null) return ArenaHttp.Erro("Sala de Draft não encontrada.", 404);

        var time = TimeDoCodigo(sala, dados.Codigo);
        if (time is null) return ArenaHttp.Erro("Use o link do seu time para escolher. Espectadores só acompanham.", 403);

        var mudouPrazo = AplicarPrazo(sala);
        var erro = await acao(sala, time, dados, banco, ct);

        if (erro is not null)
        {
            if (mudouPrazo) await Salvar(conexao, transacao, sala, ct);
            await transacao.CommitAsync(ct);
            return erro;
        }

        await Salvar(conexao, transacao, sala, ct);
        await transacao.CommitAsync(ct);

        return Results.Json(Resposta(sala, time));
    }

    private static Task<IResult?> Pronto(Sala sala, string time, AcaoSalaRequest _, NpgsqlDataSource __, CancellationToken ___)
    {
        if ((string?)sala.Estado["status"] != "aguardando")
            return Task.FromResult<IResult?>(ArenaHttp.Erro("O Draft já começou.", 409));

        sala.Estado["pronto" + time] = true;

        if ((bool)sala.Estado["prontoA"]! && (bool)sala.Estado["prontoB"]!)
        {
            sala.Estado["status"] = "em_andamento";
            sala.Estado["acaoAtual"] = 1;
            sala.Estado["prazoEm"] = DateTimeOffset.UtcNow.AddSeconds(sala.Segundos).ToString("O");
        }

        return Task.FromResult<IResult?>(null);
    }

    private static async Task<IResult?> ValidarCampeao(Sala sala, string time, string? campeaoId, NpgsqlDataSource banco, CancellationToken ct)
    {
        if (Vez(sala) is not { } vez) return ArenaHttp.Erro("Não há escolha em andamento.", 409);
        if (vez.Time != time) return ArenaHttp.Erro("Ainda não é a vez do seu time.", 409);
        if (string.IsNullOrWhiteSpace(campeaoId)) return ArenaHttp.Erro("Escolha um campeão.");

        await using var existe = ArenaHttp.Comando(
            banco, "SELECT 1 FROM public.lol_campeoes WHERE id = $1 AND ativo", campeaoId);
        if (await existe.ExecuteScalarAsync(ct) is null) return ArenaHttp.Erro("Campeão não encontrado.", 404);

        if (Bloqueados(sala, out _).Contains(campeaoId))
            return ArenaHttp.Erro("Este campeão não está disponível neste jogo.", 409);

        return null;
    }

    private static async Task<IResult?> Hover(Sala sala, string time, AcaoSalaRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        if (await ValidarCampeao(sala, time, dados.CampeaoId, banco, ct) is IResult erro) return erro;
        sala.Estado["hover"]![time] = dados.CampeaoId;
        return null;
    }

    private static async Task<IResult?> Confirmar(Sala sala, string time, AcaoSalaRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        if (await ValidarCampeao(sala, time, dados.CampeaoId, banco, ct) is IResult erro) return erro;
        Registrar(sala, dados.CampeaoId, false);
        return null;
    }

    private static Task<IResult?> Proximo(Sala sala, string time, AcaoSalaRequest dados, NpgsqlDataSource _, CancellationToken __)
    {
        if ((string?)sala.Estado["status"] != "jogo_concluido")
            return Task.FromResult<IResult?>(ArenaHttp.Erro("O jogo atual ainda não terminou.", 409));

        var atual = JogoAtual(sala);
        var azul = (string)atual["azul"]!;
        var numero = (int)sala.Estado["jogoAtual"]! + 1;

        sala.Estado["jogos"]!.AsArray().Add(NovoJogo(numero, dados.TrocarLados ? (azul == "A" ? "B" : "A") : azul));
        sala.Estado["jogoAtual"] = numero;
        sala.Estado["acaoAtual"] = 1;
        sala.Estado["prazoEm"] = null;
        sala.Estado["prontoA"] = false;
        sala.Estado["prontoB"] = false;
        sala.Estado["status"] = "aguardando";

        return Task.FromResult<IResult?>(null);
    }
}
