using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Text;
using System.Text.Json;

namespace Arena.Api;

// Envio de e-mails transacionais (verificação, recuperação de senha, contato,
// coach). Configuração por variáveis de ambiente — nunca no código:
//
//   Email__Provedor      brevo | resend | smtp   (opcional: deduzido pela chave)
//   Email__ChaveApi      chave da API do Brevo ou do Resend
//   Email__Remetente     endereço remetente verificado no provedor
//   Email__RemetenteNome nome exibido (padrão "ARENA")
//
// Brevo e Resend usam HTTPS (porta 443). O plano gratuito do Render bloqueia
// as portas de SMTP (25, 465 e 587), por isso o SMTP só serve fora dele:
//   Email__Host, Email__Porta, Email__Usuario, Email__Senha
public sealed class EnviadorEmail
{
    private static readonly HttpClient Cliente = new() { Timeout = TimeSpan.FromSeconds(15) };

    private readonly IConfiguration configuracao;
    private readonly ILogger<EnviadorEmail> logger;

    public EnviadorEmail(IConfiguration configuracao, ILogger<EnviadorEmail> logger)
    {
        this.configuracao = configuracao;
        this.logger = logger;
    }

    // Lê "Email:Chave" e também a grafia com um sublinhado só ("Email_Chave"),
    // comum ao criar a variável no painel do Render.
    private string? Config(string chave)
    {
        var valor = configuracao[chave];
        if (string.IsNullOrWhiteSpace(valor)) valor = configuracao[chave.Replace(":", "_")];
        return string.IsNullOrWhiteSpace(valor) ? null : valor.Trim();
    }

    private string Remetente => Config("Email:Remetente") ?? "";

    private string NomeRemetente =>
        Config("Email:RemetenteNome") ?? "ARENA";

    private string ChaveApi => Config("Email:ChaveApi") ?? "";

    public string Provedor
    {
        get
        {
            var escolhido = Config("Email:Provedor")?.ToLowerInvariant();

            if (escolhido is "brevo" or "resend" or "smtp") return escolhido;
            if (ChaveApi.StartsWith("re_")) return "resend";
            if (ChaveApi.Length > 0) return "brevo";
            if (Config("Email:Host") is not null) return "smtp";
            return "";
        }
    }

    public bool Configurado =>
        Remetente.Length > 0 &&
        Provedor switch
        {
            "brevo" or "resend" => ChaveApi.Length > 0,
            "smtp" => Config("Email:Host") is not null,
            _ => false
        };

    // Caixa que recebe as mensagens do Contato e os pedidos de Coach.
    public string? Atendimento => Config("Arena:EmailAtendimento");

    public async Task Enviar(
        string para,
        string assunto,
        string texto,
        CancellationToken ct,
        string? responderPara = null,
        (string Rotulo, string Link)? botao = null)
    {
        if (!Configurado)
            throw new InvalidOperationException("O envio de e-mails não foi configurado.");

        var html = Html(assunto, texto, botao);

        switch (Provedor)
        {
            case "brevo":
            {
                var corpo = new Dictionary<string, object?>
                {
                    ["sender"] = new { name = NomeRemetente, email = Remetente },
                    ["to"] = new[] { new { email = para } },
                    ["subject"] = assunto,
                    ["htmlContent"] = html,
                    ["textContent"] = texto
                };

                if (responderPara is not null) corpo["replyTo"] = new { email = responderPara };

                using var pedido = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email")
                {
                    Content = new StringContent(JsonSerializer.Serialize(corpo), Encoding.UTF8, "application/json")
                };

                pedido.Headers.Add("api-key", ChaveApi);
                pedido.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                await EnviarHttp(pedido, ct);
                break;
            }

            case "resend":
            {
                var corpo = new Dictionary<string, object?>
                {
                    ["from"] = $"{NomeRemetente} <{Remetente}>",
                    ["to"] = new[] { para },
                    ["subject"] = assunto,
                    ["html"] = html,
                    ["text"] = texto
                };

                if (responderPara is not null) corpo["reply_to"] = responderPara;

                using var pedido = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails")
                {
                    Content = new StringContent(JsonSerializer.Serialize(corpo), Encoding.UTF8, "application/json")
                };

                pedido.Headers.Authorization = new AuthenticationHeaderValue("Bearer", ChaveApi);
                await EnviarHttp(pedido, ct);
                break;
            }

            default:
            {
                using var cliente = new SmtpClient(
                    Config("Email:Host"),
                    int.TryParse(Config("Email:Porta"), out var porta) ? porta : 587)
                {
                    EnableSsl = true,
                    Credentials = Config("Email:Usuario") is string usuario
                        ? new NetworkCredential(usuario, Config("Email:Senha"))
                        : null
                };

                using var mensagem = new MailMessage(
                    new MailAddress(Remetente, NomeRemetente), new MailAddress(para))
                {
                    Subject = assunto,
                    Body = html,
                    IsBodyHtml = true,
                    BodyEncoding = Encoding.UTF8,
                    SubjectEncoding = Encoding.UTF8
                };

                mensagem.AlternateViews.Add(
                    AlternateView.CreateAlternateViewFromString(texto, Encoding.UTF8, "text/plain"));

                if (responderPara is not null) mensagem.ReplyToList.Add(responderPara);

                await cliente.SendMailAsync(mensagem, ct);
                break;
            }
        }
    }

    // Versão que nunca lança: devolve false e registra o motivo no log.
    public async Task<bool> TentarEnviar(
        string para,
        string assunto,
        string texto,
        CancellationToken ct,
        string? responderPara = null,
        (string Rotulo, string Link)? botao = null)
    {
        if (!Configurado) return false;

        try
        {
            await Enviar(para, assunto, texto, ct, responderPara, botao);
            return true;
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogError("Falha ao enviar e-mail ({Provedor}): {Erro}", Provedor, ex.Message);
            return false;
        }
    }

    private static async Task EnviarHttp(HttpRequestMessage pedido, CancellationToken ct)
    {
        using var resposta = await Cliente.SendAsync(pedido, ct);

        if (!resposta.IsSuccessStatusCode)
        {
            var detalhe = await resposta.Content.ReadAsStringAsync(ct);
            throw new HttpRequestException(
                $"Provedor de e-mail respondeu HTTP {(int)resposta.StatusCode}: {detalhe[..Math.Min(detalhe.Length, 300)]}");
        }
    }

    // Modelo simples e compatível com os principais leitores de e-mail.
    private static string Html(string assunto, string texto, (string Rotulo, string Link)? botao)
    {
        var paragrafos = string.Join("", texto
            .Replace("\r\n", "\n")
            .Split("\n\n", StringSplitOptions.RemoveEmptyEntries)
            .Select(p => $"<p style=\"margin:0 0 14px;line-height:1.55\">{WebUtility.HtmlEncode(p).Replace("\n", "<br>")}</p>"));

        var acao = botao is { } b
            ? $"<p style=\"margin:22px 0\"><a href=\"{WebUtility.HtmlEncode(b.Link)}\" " +
              "style=\"background:#b8a5ff;color:#141020;padding:12px 22px;border-radius:8px;" +
              $"text-decoration:none;font-weight:700\">{WebUtility.HtmlEncode(b.Rotulo)}</a></p>"
            : "";

        return $"""
            <!DOCTYPE html>
            <html lang="pt-BR"><body style="margin:0;background:#101117;font-family:Arial,Helvetica,sans-serif">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#101117;padding:24px 0">
            <tr><td align="center">
            <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#1a1c26;border-radius:12px;color:#e8ecf4">
            <tr><td style="padding:24px 28px;border-bottom:1px solid #36394a">
            <strong style="font-size:22px;letter-spacing:2px;color:#ffffff">ARENA<span style="color:#b8a5ff">.</span></strong>
            <div style="font-size:12px;color:#8b97b0">e-Sports Platform</div>
            </td></tr>
            <tr><td style="padding:26px 28px;font-size:15px">
            <h1 style="font-size:18px;margin:0 0 16px;color:#ffffff">{WebUtility.HtmlEncode(assunto)}</h1>
            {paragrafos}{acao}
            </td></tr>
            <tr><td style="padding:16px 28px;border-top:1px solid #36394a;font-size:12px;color:#8b97b0">
            Mensagem automática do ARENA. ARENA não é endossado pela Riot Games.
            </td></tr>
            </table></td></tr></table></body></html>
            """;
    }
}
