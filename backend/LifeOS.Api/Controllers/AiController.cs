using System.Text.RegularExpressions;
using LifeOS.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Caching.Memory;

namespace LifeOS.Api.Controllers;

/// <summary>
/// Passes AI chat requests to Google Gemini. The API key stays on the server
/// (set Gemini__ApiKey on Render), so it never reaches the browser.
/// </summary>
[ApiController]
[Authorize]
[Route("api/ai")]
public partial class AiController(IHttpClientFactory httpFactory, IConfiguration config, IMemoryCache cache) : ControllerBase
{
    /// <summary>AI messages one account may send per day (Gemini__DailyLimitPerUser on Render).</summary>
    private int DailyLimit => int.TryParse(config["Gemini:DailyLimitPerUser"], out var n) && n > 0 ? n : 50;

    [GeneratedRegex("^[a-z0-9][a-z0-9.\\-]{1,60}$")]
    private static partial Regex ModelPattern();

    // ── POST /api/ai/stream/{model} ─────────────────────────────────────────
    // Body: the same JSON the browser used to send to Gemini (contents, systemInstruction, generationConfig).
    // Response: Gemini's server-sent events, streamed through as they arrive.
    [HttpPost("stream/{model}")]
    [EnableRateLimiting("ai")]
    [RequestSizeLimit(400_000)]
    public async Task Stream(string model)
    {
        var ct = HttpContext.RequestAborted;
        var apiKey = config["Gemini:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            await Error(503, "The AI assistant isn't set up on the server yet (Gemini:ApiKey is missing).", "NOT_CONFIGURED");
            return;
        }
        if (!ModelPattern().IsMatch(model))
        {
            await Error(400, "Unknown model.");
            return;
        }

        // Daily cap per account. Counted in memory, so it resets if the server restarts.
        var userId = TokenService.GetUserId(User);
        var dayKey = $"ai-count:{userId}:{DateTime.UtcNow:yyyy-MM-dd}";
        var used = cache.GetOrCreate(dayKey, e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(25);
            return new Counter();
        })!;
        if (Interlocked.Increment(ref used.Value) > DailyLimit)
        {
            await Error(429, $"You've reached today's limit of {DailyLimit} AI messages. It resets tomorrow.", "DAILY_LIMIT");
            return;
        }

        string body;
        using (var reader = new StreamReader(Request.Body))
            body = await reader.ReadToEndAsync(ct);

        var url = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse";
        using var req = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json"),
        };
        req.Headers.Add("x-goog-api-key", apiKey);

        var http = httpFactory.CreateClient();
        http.Timeout = TimeSpan.FromMinutes(3);
        HttpResponseMessage res;
        try
        {
            res = await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            return; // the user stopped the answer
        }
        catch (Exception)
        {
            Interlocked.Decrement(ref used.Value);
            await Error(502, "Couldn't reach Gemini. Please try again in a moment.");
            return;
        }

        using (res)
        {
            if (!res.IsSuccessStatusCode)
            {
                Interlocked.Decrement(ref used.Value); // failed tries don't count
                // Pass Gemini's error through so the app can switch to another model
                Response.StatusCode = (int)res.StatusCode;
                Response.ContentType = "application/json";
                await res.Content.CopyToAsync(Response.Body, ct);
                return;
            }

            Response.StatusCode = 200;
            Response.ContentType = "text/event-stream";
            Response.Headers.CacheControl = "no-cache";
            Response.Headers["X-Accel-Buffering"] = "no";
            HttpContext.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();

            await using var upstream = await res.Content.ReadAsStreamAsync(ct);
            var buffer = new byte[8192];
            try
            {
                int read;
                while ((read = await upstream.ReadAsync(buffer, ct)) > 0)
                {
                    await Response.Body.WriteAsync(buffer.AsMemory(0, read), ct);
                    await Response.Body.FlushAsync(ct);
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                // the user stopped the answer
            }
        }
    }

    private async Task Error(int status, string message, string? code = null)
    {
        Response.StatusCode = status;
        // Same shape as Gemini's own errors, so the app handles both the same way
        await Response.WriteAsJsonAsync(new { error = new { code = status, message, status = code ?? "ERROR" } });
    }

    private sealed class Counter
    {
        public int Value;
    }
}
