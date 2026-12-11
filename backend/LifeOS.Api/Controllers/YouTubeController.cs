using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Caching.Memory;

namespace LifeOS.Api.Controllers;

/// <summary>
/// Passes YouTube searches to the YouTube Data API. The API key stays on the server
/// (set YouTube__ApiKey on Render). Results are cached and shared between users,
/// because YouTube allows only about 100 searches a day on the free quota.
/// </summary>
[ApiController]
[Authorize]
[Route("api/youtube")]
[EnableRateLimiting("youtube")]
public class YouTubeController(IHttpClientFactory httpFactory, IConfiguration config, IMemoryCache cache) : ControllerBase
{
    // Only these query settings are passed on to YouTube
    private static readonly HashSet<string> SearchParams =
    [
        "part", "type", "maxResults", "q", "safeSearch", "videoEmbeddable",
        "videoDuration", "videoCategoryId", "pageToken", "order", "relevanceLanguage", "regionCode",
    ];
    private static readonly HashSet<string> VideoParams = ["part", "id"];

    // ── GET /api/youtube/search?q=... ───────────────────────────────────────
    [HttpGet("search")]
    public Task<IActionResult> Search() => Forward("search", SearchParams, TimeSpan.FromHours(6));

    // ── GET /api/youtube/videos?id=... ──────────────────────────────────────
    [HttpGet("videos")]
    public Task<IActionResult> Videos() => Forward("videos", VideoParams, TimeSpan.FromHours(24));

    private async Task<IActionResult> Forward(string endpoint, HashSet<string> allowed, TimeSpan cacheFor)
    {
        var apiKey = config["YouTube:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
            return StatusCode(503, new { error = new { message = "YouTube isn't set up on the server yet.", errors = new[] { new { reason = "notConfigured" } } } });

        var pairs = Request.Query
            .Where(kv => allowed.Contains(kv.Key))
            .OrderBy(kv => kv.Key, StringComparer.Ordinal)
            .Select(kv => $"{Uri.EscapeDataString(kv.Key)}={Uri.EscapeDataString(kv.Value.ToString())}")
            .ToList();
        if (endpoint == "search" && !Request.Query.ContainsKey("q"))
            return BadRequest(new { message = "Missing search text." });
        if (endpoint == "videos" && !Request.Query.ContainsKey("id"))
            return BadRequest(new { message = "Missing video id." });

        var query = string.Join("&", pairs);
        var cacheKey = $"yt:{endpoint}:{query.ToLowerInvariant()}";
        if (cache.TryGetValue(cacheKey, out string? cached) && cached is not null)
            return Content(cached, "application/json");

        var http = httpFactory.CreateClient();
        http.Timeout = TimeSpan.FromSeconds(20);
        HttpResponseMessage res;
        try
        {
            res = await http.GetAsync($"https://www.googleapis.com/youtube/v3/{endpoint}?{query}&key={Uri.EscapeDataString(apiKey)}", HttpContext.RequestAborted);
        }
        catch (Exception) when (!HttpContext.RequestAborted.IsCancellationRequested)
        {
            return StatusCode(502, new { message = "Couldn't reach YouTube." });
        }

        using (res)
        {
            var json = await res.Content.ReadAsStringAsync(HttpContext.RequestAborted);
            if (res.IsSuccessStatusCode)
                cache.Set(cacheKey, json, new MemoryCacheEntryOptions { AbsoluteExpirationRelativeToNow = cacheFor });
            // Errors (like quotaExceeded) are passed through so the app can explain them
            return new ContentResult { Content = json, ContentType = "application/json", StatusCode = (int)res.StatusCode };
        }
    }
}
