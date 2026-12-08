using System.Globalization;
using System.Net;
using System.Text;

namespace Arena.Api;

// Uma mensagem dentro de um chamado (e-mail no formato de "ticket").
public sealed record MensagemChamado(
    string Autor,
    string? Equipe,
    DateTime QuandoUtc,
    string Texto,
    bool DaEquipe,
    string? Assinatura = null);

// Dados de um e-mail de chamado: número, saudação, aviso, link e a conversa
// (da mais nova para a mais antiga, como nos e-mails de suporte da Riot).
public sealed record Chamado(
    string Numero,
    string? Nome,
    string Aviso,
    string? Link,
    IReadOnlyList<MensagemChamado> Conversa,
    bool ResponderPorEmail);

// Modelos de e-mail do ARENA. Tabelas e estilos inline (compatíveis com
// Gmail, Outlook e celular); fundo claro, como os e-mails de suporte das
// grandes plataformas, que o modo escuro do leitor inverte sozinho.
public static class ModeloEmail
{
    private const string CorTexto = "#1f2329";
    private const string CorSuave = "#6b7280";
    private const string CorLink = "#4f46e5";
    private const string Fonte = "Arial,Helvetica,sans-serif";

    public const string LinhaResposta = "##- Não escreva abaixo desta linha -##";

    private static string E(string? texto) => WebUtility.HtmlEncode(texto ?? "");

    private static string Paragrafos(string texto, string estilo = "") =>
        string.Join("", texto
            .Replace("\r\n", "\n")
            .Split("\n\n", StringSplitOptions.RemoveEmptyEntries)
            .Select(p => CodigoSozinho(p.Trim())
                // Código de verificação em destaque.
                ? $"<p style=\"margin:0 0 16px;font-size:28px;font-weight:700;letter-spacing:6px;{estilo}\">{E(p.Trim())}</p>"
                : $"<p style=\"margin:0 0 16px;line-height:1.6;{estilo}\">{E(p.Trim()).Replace("\n", "<br>")}</p>"));

    private static bool CodigoSozinho(string p) => p.Length is >= 4 and <= 8 && p.All(char.IsDigit);

    private static string Data(DateTime utc) =>
        utc.ToString("d 'de' MMM 'de' yyyy, HH:mm 'UTC'", CultureInfo.GetCultureInfo("pt-BR"));

    private static string Avatar(string site, bool daEquipe) =>
        $"<img src=\"{E(site)}/email/{(daEquipe ? "suporte" : "usuario")}.png\" width=\"48\" height=\"48\" alt=\"\" " +
        "style=\"display:block;border-radius:8px;border:0\">";

    private static string Separador() =>
        "<tr><td colspan=\"2\" style=\"padding:6px 0 18px\">" +
        "<div style=\"border-top:1px dotted #b8bcc6;height:1px;line-height:1px;font-size:1px\">&nbsp;</div></td></tr>";

    private static string Assinatura(string site, string nome, string equipe) =>
        $"<p style=\"margin:18px 0 2px;font-weight:700;color:{CorTexto}\">{E(nome)}</p>" +
        $"<p style=\"margin:0 0 10px;color:{CorTexto}\">{E(equipe)}</p>" +
        $"<img src=\"{E(site)}/email/assinatura.png\" width=\"72\" height=\"72\" alt=\"ARENA\" style=\"display:block;border:0\">";

    private static string Moldura(string assunto, string conteudo, string? preview) => $"""
        <!DOCTYPE html>
        <html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <meta name="color-scheme" content="light dark"><title>{E(assunto)}</title></head>
        <body style="margin:0;padding:0;background:#ffffff;font-family:{Fonte};color:{CorTexto};font-size:15px">
        <div style="display:none;max-height:0;overflow:hidden;opacity:0">{E(preview)}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff">
        <tr><td align="center" style="padding:20px 12px">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
        {conteudo}
        <tr><td style="padding:26px 0 0;font-size:11px;color:{CorSuave};line-height:1.5">
        ARENA — e-Sports Platform. Você recebeu este e-mail por causa de uma conta ou solicitação no ARENA.
        O ARENA não é endossado pela Riot Games.
        </td></tr>
        </table></td></tr></table></body></html>
        """;

    // E-mail de chamado: aviso, link e a conversa com autor, equipe e horário.
    public static (string Html, string Texto) Chamado(string site, string assunto, Chamado c)
    {
        var html = new StringBuilder();

        if (c.ResponderPorEmail)
        {
            html.Append($"<tr><td style=\"padding:0 0 18px;color:{CorSuave};font-size:13px\">{E(LinhaResposta)}</td></tr>");
        }

        html.Append("<tr><td style=\"padding:0 0 6px\">");
        if (c.Nome is { Length: > 0 }) html.Append($"<p style=\"margin:0 0 16px\">Ei, {E(c.Nome)},</p>");
        html.Append(Paragrafos(c.Aviso));
        if (c.Link is not null)
        {
            html.Append($"<p style=\"margin:0 0 22px\"><a href=\"{E(c.Link)}\" style=\"color:{CorLink};word-break:break-all\">{E(c.Link)}</a></p>");
        }
        html.Append("</td></tr>");

        html.Append("<tr><td><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\">");
        html.Append(Separador());

        foreach (var m in c.Conversa)
        {
            var autor = m.Equipe is { Length: > 0 } ? $"{E(m.Autor)} <span style=\"font-weight:400\">({E(m.Equipe)})</span>" : E(m.Autor);
            html.Append("<tr>");
            html.Append($"<td width=\"60\" valign=\"top\" style=\"padding:0 12px 0 0\">{Avatar(site, m.DaEquipe)}</td>");
            html.Append("<td valign=\"top\" style=\"padding:0 0 8px\">");
            html.Append($"<p style=\"margin:0;font-size:17px;font-weight:700;color:{CorTexto}\">{autor}</p>");
            html.Append($"<p style=\"margin:2px 0 14px;font-size:14px;color:{CorSuave}\">{E(Data(m.QuandoUtc))}</p>");
            html.Append(Paragrafos(m.Texto));
            if (m.DaEquipe && m.Assinatura is not null)
            {
                html.Append(Assinatura(site, m.Assinatura, "ARENA Player Support"));
            }
            html.Append("</td></tr>");
            html.Append(Separador());
        }

        html.Append("</table></td></tr>");

        // Versão em texto puro (leitores sem HTML).
        var texto = new StringBuilder();
        if (c.ResponderPorEmail) texto.AppendLine(LinhaResposta).AppendLine();
        if (c.Nome is { Length: > 0 }) texto.AppendLine($"Ei, {c.Nome},").AppendLine();
        texto.AppendLine(c.Aviso).AppendLine();
        if (c.Link is not null) texto.AppendLine(c.Link).AppendLine();
        foreach (var m in c.Conversa)
        {
            texto.AppendLine("--------------------------------");
            texto.AppendLine(m.Equipe is { Length: > 0 } ? $"{m.Autor} ({m.Equipe})" : m.Autor);
            texto.AppendLine(Data(m.QuandoUtc)).AppendLine();
            texto.AppendLine(m.Texto);
            if (m.DaEquipe && m.Assinatura is not null) texto.AppendLine().AppendLine(m.Assinatura).AppendLine("ARENA Player Support");
            texto.AppendLine();
        }

        return (Moldura(assunto, html.ToString(), c.Aviso), texto.ToString());
    }

    // E-mail comum (verificação, senha, contato, coach) no mesmo visual:
    // texto, link visível + botão e a assinatura da equipe.
    public static string Carta(string site, string assunto, string texto, (string Rotulo, string Link)? botao)
    {
        var html = new StringBuilder();
        html.Append("<tr><td>");
        html.Append(Paragrafos(texto));

        if (botao is { } b)
        {
            html.Append(
                "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin:6px 0 14px\"><tr>" +
                $"<td style=\"background:#7c5cff;border-radius:8px\"><a href=\"{E(b.Link)}\" " +
                "style=\"display:inline-block;padding:12px 22px;color:#ffffff;font-weight:700;text-decoration:none\">" +
                $"{E(b.Rotulo)}</a></td></tr></table>");
            html.Append($"<p style=\"margin:0 0 6px;font-size:13px;color:{CorSuave}\">Se o botão não abrir, use este link:</p>");
            html.Append($"<p style=\"margin:0 0 14px\"><a href=\"{E(b.Link)}\" style=\"color:{CorLink};word-break:break-all\">{E(b.Link)}</a></p>");
        }

        html.Append(Assinatura(site, "Equipe ARENA", "ARENA Player Support"));
        html.Append("</td></tr>");
        return Moldura(assunto, html.ToString(), texto.Split('\n').FirstOrDefault());
    }
}
