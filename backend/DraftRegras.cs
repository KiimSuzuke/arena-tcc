namespace Arena.Api;

// Regras do Draft 5v5. A sequência fica no código (e não no banco) para que
// novos formatos possam ser adicionados sem migração: basta registrar outra
// lista em Formatos.
public static class DraftRegras
{
    public const string Azul = "AZUL";
    public const string Vermelho = "VERMELHO";
    public const string Ban = "BAN";
    public const string Pick = "PICK";

    public sealed record Etapa(int Ordem, string Tipo, string Lado, string Fase);

    // Formato competitivo padrão (torneios profissionais):
    //   Bans 1:  A V A V A V
    //   Picks 1: A1 V1 V2 A2 A3 V3
    //   Bans 2:  V A V A
    //   Picks 2: V4 A4 A5 V5
    public static readonly IReadOnlyList<Etapa> TorneioPadrao = new[]
    {
        new Etapa(1, Ban, Azul, "Bans — fase 1"),
        new Etapa(2, Ban, Vermelho, "Bans — fase 1"),
        new Etapa(3, Ban, Azul, "Bans — fase 1"),
        new Etapa(4, Ban, Vermelho, "Bans — fase 1"),
        new Etapa(5, Ban, Azul, "Bans — fase 1"),
        new Etapa(6, Ban, Vermelho, "Bans — fase 1"),
        new Etapa(7, Pick, Azul, "Picks — fase 1"),
        new Etapa(8, Pick, Vermelho, "Picks — fase 1"),
        new Etapa(9, Pick, Vermelho, "Picks — fase 1"),
        new Etapa(10, Pick, Azul, "Picks — fase 1"),
        new Etapa(11, Pick, Azul, "Picks — fase 1"),
        new Etapa(12, Pick, Vermelho, "Picks — fase 1"),
        new Etapa(13, Ban, Vermelho, "Bans — fase 2"),
        new Etapa(14, Ban, Azul, "Bans — fase 2"),
        new Etapa(15, Ban, Vermelho, "Bans — fase 2"),
        new Etapa(16, Ban, Azul, "Bans — fase 2"),
        new Etapa(17, Pick, Vermelho, "Picks — fase 2"),
        new Etapa(18, Pick, Azul, "Picks — fase 2"),
        new Etapa(19, Pick, Azul, "Picks — fase 2"),
        new Etapa(20, Pick, Vermelho, "Picks — fase 2"),
    };

    public static readonly IReadOnlyDictionary<string, IReadOnlyList<Etapa>> Formatos =
        new Dictionary<string, IReadOnlyList<Etapa>>
        {
            ["torneio_padrao"] = TorneioPadrao
        };

    public static IReadOnlyList<Etapa> Sequencia(string formato) =>
        Formatos.TryGetValue(formato, out var etapas) ? etapas : TorneioPadrao;

    // Regra de tempo esgotado (explícita, sem escolha aleatória):
    //   * BAN  -> registrado como "sem ban" e o Draft segue.
    //   * PICK -> o Draft é pausado até o organizador retomar.
    public const string RegraExpiracao =
        "Ban com tempo esgotado fica vazio e o Draft continua. Pick com tempo esgotado pausa o Draft até o organizador retomar.";
}
