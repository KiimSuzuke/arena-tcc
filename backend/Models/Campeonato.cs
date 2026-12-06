namespace Arena.Api.Models;

public class Campeonato
{
    public int Id { get; set; }

    public string Nome { get; set; } = "";

    public string Jogo { get; set; } = "";

    public string Status { get; set; } = "";

    public int EquipesInscritas { get; set; }

    public int LimiteEquipes { get; set; }
}