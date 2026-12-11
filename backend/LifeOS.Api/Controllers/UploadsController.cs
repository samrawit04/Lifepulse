using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using LifeOS.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace LifeOS.Api.Controllers;

/// <summary>
/// Signed Cloudinary uploads. Only signed-in users get a signature, so strangers can't
/// upload to your Cloudinary account. Set Cloudinary__CloudName, Cloudinary__ApiKey and
/// Cloudinary__ApiSecret on Render (the secret never leaves the server).
/// </summary>
[ApiController]
[Authorize]
[Route("api/uploads")]
[EnableRateLimiting("uploads")]
public partial class UploadsController(IConfiguration config) : ControllerBase
{
    [GeneratedRegex("^[a-z0-9_\\-]{1,40}$")]
    private static partial Regex FolderPattern();

    public record SignatureRequest(string? Folder);

    // ── POST /api/uploads/signature ─────────────────────────────────────────
    [HttpPost("signature")]
    public IActionResult Signature([FromBody] SignatureRequest req)
    {
        var cloudName = config["Cloudinary:CloudName"];
        var apiKey = config["Cloudinary:ApiKey"];
        var apiSecret = config["Cloudinary:ApiSecret"];
        if (string.IsNullOrWhiteSpace(cloudName) || string.IsNullOrWhiteSpace(apiKey) || string.IsNullOrWhiteSpace(apiSecret))
            return StatusCode(503, new { message = "Uploads aren't set up on the server yet." });

        var folderName = string.IsNullOrWhiteSpace(req.Folder) ? "lifepulse_notes" : req.Folder.Trim().ToLowerInvariant();
        if (!FolderPattern().IsMatch(folderName)) return BadRequest(new { message = "Invalid folder." });

        // Each user's files go in their own folder
        var folder = $"{folderName}/{TokenService.GetUserId(User)}";
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString();

        // Cloudinary signature: SHA-1 of the sorted parameters followed by the API secret
        var toSign = $"folder={folder}&timestamp={timestamp}{apiSecret}";
        var signature = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(toSign))).ToLowerInvariant();

        return Ok(new { cloudName, apiKey, timestamp, signature, folder });
    }
}
