using System.Text.RegularExpressions;
using Npgsql;

namespace Arena.Api;

// Entrega o index.html do site com título, descrição e imagem de cada
// página. Quem gera a prévia de um link (WhatsApp, Discord, X, Google) lê
// só o HTML, sem executar o React; assim o link de um jogador mostra o nome
// dele, e não o texto genérico do ARENA.
public static partial class PreviaSocial
{
    private sealed record Previa(string Titulo, string Descricao);

    private const string DescricaoPadrao =
        "ARENA: campeonatos, equipes, rankings com Score, draft, coach e transmissões ao vivo de League of Legends.";

    private static readonly Dictionary<string, Previa> Fixas = new(StringComparer.OrdinalIgnoreCase)
    {
        ["/rankings"] = new("Rankings", "Ranking de jogadores e times do ARENA pelo Score, com divisões S, A, B, C e D."),
        ["/campeonatos"] = new("Campeonatos", "Campeonatos de League of Legends no ARENA: inscrições, tabela, chaveamento e partidas."),
        ["/torneios"] = new("Torneios", "Torneios do ARENA: inscreva seu time e acompanhe a classificação."),
        ["/equipes"] = new("Equipes", "Times do ARENA com elenco, Score e divisão."),
        ["/blog"] = new("Blog", "Novidades, guias e notícias do ARENA."),
        ["/transmissoes"] = new("Transmissões", "Partidas e lives do ARENA ao vivo."),
        ["/draft"] = new("Draft", "Simule o draft de League of Legends com picks e bans."),
        ["/coach"] = new("Coach", "Builds, runas e dicas por campeão de League of Legends."),
        ["/campeoes"] = new("Campeões", "Todos os campeões de League of Legends com funções e builds."),
        ["/academia"] = new("Academia", "Cursos e aulas para evoluir no competitivo."),
        ["/contato"] = new("Contato", "Fale com o ARENA: suporte, parcerias e patrocínio."),
        ["/servicos"] = new("Serviços", "Serviços do ARENA para jogadores, times e organizadores."),
        ["/tft"] = new("Biblioteca do TFT", "Unidades, traços e itens do set atual de Teamfight Tactics, com a tabela de receitas."),
        ["/tft/montador"] = new("Montador de composições de TFT", "Monte o tabuleiro, veja os traços ativos e compartilhe a composição."),
        ["/torneios/tft/classificacao"] = new("Torneios de TFT", "Classificação por pontos, lobbies de cada rodada e o ranking geral de TFT."),
        ["/torneios/tft/inscricao"] = new("Inscrição no TFT", "Inscreva-se nos torneios de Teamfight Tactics do ARENA com o seu Riot ID.")
    };

    private static string? modelo;
    private static DateTime modeloData;

    public static async Task Enviar(HttpContext context, string arquivo, NpgsqlDataSource banco)
    {
        var html = await Modelo(arquivo);
        var caminho = (context.Request.Path.Value ?? "/").TrimEnd('/');
        if (caminho.Length == 0) caminho = "/";

        Previa? previa = null;
        try
        {
            previa = Fixas.TryGetValue(caminho, out var fixa) ? fixa : await DoBanco(caminho, banco, context.RequestAborted);
        }
        catch (Exception ex) when (ex is NpgsqlException or InvalidOperationException or TimeoutException)
        {
            // Sem banco: segue com a prévia padrão.
        }

        var origem = $"{context.Request.Scheme}://{context.Request.Host}";
        var pagina = Aplicar(html, previa, origem, origem + caminho);
        if (caminho == "/lobby" || caminho.StartsWith("/lobby/", StringComparison.OrdinalIgnoreCase))
            pagina = ComoLobby(pagina, origem);
        await context.Response.WriteAsync(pagina, context.RequestAborted);
    }

    private static async Task<string> Modelo(string arquivo)
    {
        var data = File.GetLastWriteTimeUtc(arquivo);
        if (modelo is null || data != modeloData)
        {
            modelo = await File.ReadAllTextAsync(arquivo);
            modeloData = data;
        }
        return modelo;
    }

    private static async Task<Previa?> DoBanco(string caminho, NpgsqlDataSource banco, CancellationToken ct)
    {
        var partes = caminho.Split('/', StringSplitOptions.RemoveEmptyEntries);

        // /tft/composicoes/{id}
        if (partes.Length == 3 && partes[0] == "tft" && partes[1] == "composicoes" && int.TryParse(partes[2], out var comp))
        {
            await using var c = ArenaHttp.Comando(banco,
                """
                SELECT c.nome, u.nome FROM public.tft_composicoes c
                JOIN public.usuarios u ON u.id = c.usuario_id
                WHERE c.id = $1 AND c.publica
                """, comp);
            await using var l = await c.ExecuteReaderAsync(ct);
            return await l.ReadAsync(ct)
                ? new Previa($"{l.GetString(0)} (TFT)", $"Composição de Teamfight Tactics montada por {l.GetString(1)} no ARENA.")
                : null;
        }

        if (partes.Length != 2) return null;

        string? sql = null;
        object? chave = null;
        var temId = int.TryParse(partes[1], out var id) && id > 0;
        switch (partes[0])
        {
            case "jogadores" when temId:
                sql = "SELECT nome, NULL, NULL FROM public.usuarios WHERE id = $1 AND desativado = FALSE";
                chave = id;
                break;
            case "equipes" when temId:
                sql = "SELECT nome, sigla, NULL FROM public.equipes WHERE id = $1";
                chave = id;
                break;
            case "campeonatos" when temId:
                sql = "SELECT nome, status, descricao FROM public.campeonatos WHERE id = $1";
                chave = id;
                break;
            case "blog" when partes[1].Length <= 140:
                sql = "SELECT titulo, resumo, NULL FROM public.blog_posts WHERE slug = $1 AND status = 'publicado'";
                chave = partes[1];
                break;
        }
        if (sql is null || chave is null) return null;

        using var limite = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limite.CancelAfter(TimeSpan.FromSeconds(3));

        await using var comando = ArenaHttp.Comando(banco, sql, chave);
        await using var leitor = await comando.ExecuteReaderAsync(limite.Token);
        if (!await leitor.ReadAsync(limite.Token)) return null;

        var nome = leitor.GetString(0);
        var extra = leitor.IsDBNull(1) ? null : leitor.GetString(1);
        var texto = leitor.IsDBNull(2) ? null : leitor.GetString(2);

        return partes[0] switch
        {
            "jogadores" => new Previa(nome, $"Score, divisão, times e histórico de partidas de {nome} no ARENA."),
            "equipes" => new Previa($"[{extra}] {nome}", $"Elenco, Score, divisão e partidas da equipe {nome} no ARENA."),
            "campeonatos" => new Previa(nome, Resumir(texto) ?? $"{extra} · campeonato de League of Legends no ARENA."),
            _ => new Previa(nome, Resumir(extra) ?? "Publicação do blog do ARENA.")
        };
    }

    private static string? Resumir(string? texto)
    {
        if (string.IsNullOrWhiteSpace(texto)) return null;
        var limpo = Espacos().Replace(Marcacao().Replace(texto, " "), " ").Trim();
        return limpo.Length <= 180 ? limpo : limpo[..177].TrimEnd() + "…";
    }

    private static string Aplicar(string html, Previa? previa, string origem, string url)
    {
        var titulo = previa is null ? null : $"{previa.Titulo} · ARENA";
        var descricao = previa?.Descricao ?? DescricaoPadrao;
        string Cod(string v) => Codificar(v);

        if (titulo is not null)
        {
            html = TagTitulo().Replace(html, _ => $"<title>{Cod(titulo)}</title>", 1);
            html = Meta("property", "og:title", titulo, html);
        }
        html = Meta("name", "description", descricao, html);
        html = Meta("property", "og:description", descricao, html);

        // Links de imagem absolutos: as prévias não entendem "/icone-512.png".
        html = Meta("property", "og:image", origem + "/icone-512.png", html);

        var extras = $"""<meta property="og:url" content="{Cod(url)}" />""";
        return html.Replace("</head>", extras + "\n  </head>");
    }

    // O ARENA Lobby é um aplicativo à parte: nome, ícone e manifest próprios
    // (instala separado do ARENA no computador e no celular).
    private static string ComoLobby(string html, string origem)
    {
        const string descricao = "ARENA Lobby: bate-papo, servidores, chamadas de voz e transmissão de tela com os amigos.";
        html = TagTitulo().Replace(html, "<title>ARENA Lobby</title>", 1);
        html = Meta("property", "og:title", "ARENA Lobby", html);
        html = Meta("name", "description", descricao, html);
        html = Meta("property", "og:description", descricao, html);
        html = Meta("property", "og:image", origem + "/icones-lobby/icone-512.png", html);
        html = Meta("name", "theme-color", "#14121d", html);
        return html
            .Replace("href=\"/manifest.webmanifest\"", "href=\"/lobby.webmanifest\"")
            .Replace("<link rel=\"icon\" href=\"/favicon.svg\"", "<link rel=\"icon\" href=\"/icones-lobby/favicon.svg\"")
            .Replace("<link rel=\"apple-touch-icon\" href=\"/apple-touch-icon.png\"", "<link rel=\"apple-touch-icon\" href=\"/icones-lobby/icone-192.png\"");
    }

    private static string Meta(string atributo, string nome, string valor, string html)
    {
        var padrao = new Regex($"""<meta\s+{atributo}="{Regex.Escape(nome)}"\s+content="[^"]*"\s*/?>""");
        return padrao.Replace(html, _ => $"""<meta {atributo}="{nome}" content="{Codificar(valor)}" />""", 1);
    }

    // Só os caracteres especiais do HTML (acentos ficam legíveis na prévia).
    private static string Codificar(string valor) => valor
        .Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;")
        .Replace("\"", "&quot;").Replace("'", "&#39;");

    [GeneratedRegex("<title>[^<]*</title>")]
    private static partial Regex TagTitulo();

    [GeneratedRegex("[#*_`>\\[\\]()]+")]
    private static partial Regex Marcacao();

    [GeneratedRegex("\\s+")]
    private static partial Regex Espacos();
}
