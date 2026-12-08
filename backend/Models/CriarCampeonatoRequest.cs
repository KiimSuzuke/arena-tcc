namespace Arena.Api.Models;
public class CriarCampeonatoRequest
{
    public string Nome { get; set; } = "";
    
    public int LimiteEquipes { get; set; }

    // "lol" (padrão) ou "tft".
    public string? Jogo { get; set; }
}