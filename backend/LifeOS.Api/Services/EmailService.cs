using System.Net;
using System.Net.Http.Json;
using System.Net.Mail;

namespace LifeOS.Api.Services;

/// <summary>
/// Sends emails (password reset links).
/// Option 1 (works on Render's free plan): Brevo, set Email__BrevoApiKey.
/// Option 2: any SMTP server, set Email__SmtpHost, Email__SmtpPort, Email__SmtpUser, Email__SmtpPassword.
/// Both need Email__From (the sender address) and optionally Email__FromName.
/// </summary>
public class EmailService(IConfiguration config, IHttpClientFactory httpFactory, ILogger<EmailService> log)
{
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(config["Email:From"]) &&
        (!string.IsNullOrWhiteSpace(config["Email:BrevoApiKey"]) || !string.IsNullOrWhiteSpace(config["Email:SmtpHost"]));

    public async Task<bool> SendAsync(string to, string subject, string html, string text)
    {
        var from = config["Email:From"];
        var fromName = config["Email:FromName"] ?? "LifePulse";
        if (string.IsNullOrWhiteSpace(from))
        {
            log.LogWarning("Email not sent: Email:From is not set.");
            return false;
        }

        try
        {
            var brevoKey = config["Email:BrevoApiKey"];
            if (!string.IsNullOrWhiteSpace(brevoKey))
            {
                var http = httpFactory.CreateClient();
                using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email")
                {
                    Content = JsonContent.Create(new
                    {
                        sender = new { name = fromName, email = from },
                        to = new[] { new { email = to } },
                        subject,
                        htmlContent = html,
                        textContent = text,
                    }),
                };
                req.Headers.Add("api-key", brevoKey);
                using var res = await http.SendAsync(req);
                if (res.IsSuccessStatusCode) return true;
                log.LogWarning("Brevo refused the email: {Status} {Body}", (int)res.StatusCode, await res.Content.ReadAsStringAsync());
                return false;
            }

            var host = config["Email:SmtpHost"];
            if (!string.IsNullOrWhiteSpace(host))
            {
                using var smtp = new SmtpClient(host, int.TryParse(config["Email:SmtpPort"], out var port) ? port : 587)
                {
                    EnableSsl = true,
                    Credentials = new NetworkCredential(config["Email:SmtpUser"], config["Email:SmtpPassword"]),
                };
                using var msg = new MailMessage(new MailAddress(from, fromName), new MailAddress(to))
                {
                    Subject = subject,
                    Body = html,
                    IsBodyHtml = true,
                };
                await smtp.SendMailAsync(msg);
                return true;
            }

            log.LogWarning("Email not sent: no email provider is configured.");
            return false;
        }
        catch (Exception ex)
        {
            log.LogError(ex, "Sending email failed");
            return false;
        }
    }
}
