using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using LifeOS.Api.Data;
using LifeOS.Api.Dtos.Auth;
using LifeOS.Api.Models;
using LifeOS.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace LifeOS.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(
    AppDbContext db,
    TokenService tokenService,
    GoogleAuthService googleAuth,
    IConfiguration config,
    EmailService email,
    IHttpClientFactory httpFactory,
    ILogger<AuthController> log) : ControllerBase
{
    private const int MinPasswordLength = 8;
    private const int MaxPasswordLength = 72; // BCrypt only uses the first 72 bytes
    private const string ResetSettingKey = "sys-password-reset";
    private static readonly TimeSpan ResetLinkLifetime = TimeSpan.FromMinutes(30);

    private static string? PasswordProblem(string? password) =>
        string.IsNullOrEmpty(password) || password.Length < MinPasswordLength
            ? $"Password must be at least {MinPasswordLength} characters."
            : Encoding.UTF8.GetByteCount(password) > MaxPasswordLength
                ? "Password is too long."
                : null;

    private static string Sha256(string value) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    // ── POST /api/auth/register ─────────────────────────────────────────────
    [EnableRateLimiting("auth")]
    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register([FromBody] RegisterRequest req)
    {
        var emailAddress = req.Email?.Trim() ?? "";
        if (emailAddress.Length > 254 || !emailAddress.Contains('@') || emailAddress.StartsWith('@') || emailAddress.EndsWith('@'))
            return BadRequest(new { message = "Please enter a valid email address." });
        if (PasswordProblem(req.Password) is { } problem)
            return BadRequest(new { message = problem });
        req = req with { Email = emailAddress };

        if (await db.Users.AnyAsync(u => u.Email == req.Email.ToLower()))
            return Conflict(new { message = "Email already registered." });

        var user = new User
        {
            Email = req.Email.ToLower(),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password),
        };
        db.Users.Add(user);
        await db.SaveChangesAsync();

        return Ok(new AuthResponse(
            tokenService.GenerateToken(user),
            new UserDto(user.Id, user.Email)
        ));
    }

    // ── POST /api/auth/login ────────────────────────────────────────────────
    [EnableRateLimiting("auth")]
    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login([FromBody] LoginRequest req)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == req.Email.ToLower());
        if (user is null || user.PasswordHash is null)
            return Unauthorized(new { message = "Invalid email or password." });

        if (!BCrypt.Net.BCrypt.Verify(req.Password, user.PasswordHash))
            return Unauthorized(new { message = "Invalid email or password." });

        return Ok(new AuthResponse(
            tokenService.GenerateToken(user),
            new UserDto(user.Id, user.Email)
        ));
    }

    // ── GET /api/auth/me ────────────────────────────────────────────────────
    [Authorize]
    [HttpGet("me")]
    public async Task<ActionResult<UserProfileDto>> Me()
    {
        var userId = TokenService.GetUserId(User);
        var user = await db.Users.FindAsync(userId);
        if (user is null) return NotFound();

        string[]? hiddenItems = null;
        if (!string.IsNullOrEmpty(user.HiddenSidebarItems))
        {
            try { hiddenItems = System.Text.Json.JsonSerializer.Deserialize<string[]>(user.HiddenSidebarItems); }
            catch { /* ignore bad JSON */ }
        }

        return Ok(new UserProfileDto(
            user.Id,
            user.Email,
            user.DisplayName,
            user.AvatarUrl,
            user.StatusMessage,
            user.Theme,
            hiddenItems,
            user.PasswordHash is not null
        ));
    }

    // ── PATCH /api/auth/profile ──────────────────────────────────────────────
    [Authorize]
    [HttpPatch("profile")]
    public async Task<ActionResult<UserProfileDto>> UpdateProfile([FromBody] UpdateProfileRequest req)
    {
        var userId = TokenService.GetUserId(User);
        var user = await db.Users.FindAsync(userId);
        if (user is null) return NotFound();

        if (req.DisplayName is not null) user.DisplayName = req.DisplayName.Trim().Length == 0 ? null : req.DisplayName.Trim();
        if (req.AvatarUrl is not null) user.AvatarUrl = req.AvatarUrl.Trim().Length == 0 ? null : req.AvatarUrl.Trim();
        if (req.StatusMessage is not null) user.StatusMessage = req.StatusMessage.Trim().Length == 0 ? null : req.StatusMessage.Trim();
        if (req.Theme is not null) user.Theme = req.Theme;
        if (req.HiddenSidebarItems is not null)
            user.HiddenSidebarItems = System.Text.Json.JsonSerializer.Serialize(req.HiddenSidebarItems);

        await db.SaveChangesAsync();

        string[]? hiddenItems = null;
        if (!string.IsNullOrEmpty(user.HiddenSidebarItems))
        {
            try { hiddenItems = System.Text.Json.JsonSerializer.Deserialize<string[]>(user.HiddenSidebarItems); }
            catch { /* ignore bad JSON */ }
        }

        return Ok(new UserProfileDto(
            user.Id,
            user.Email,
            user.DisplayName,
            user.AvatarUrl,
            user.StatusMessage,
            user.Theme,
            hiddenItems,
            user.PasswordHash is not null
        ));
    }

    // ── POST /api/auth/forgot-password ──────────────────────────────────────
    // Emails a reset link. Always answers the same way, so nobody can test which emails have accounts.
    [EnableRateLimiting("auth")]
    [HttpPost("forgot-password")]
    public async Task<IActionResult> ForgotPassword([FromBody] ForgotPasswordRequest req)
    {
        if (!email.IsConfigured)
            return StatusCode(503, new { message = "Password reset by email isn't available yet. Please contact support." });

        const string answer = "If an account exists for that email, we've sent a link to reset the password. Check your inbox and spam folder.";
        var address = (req.Email ?? "").Trim().ToLower();
        var user = address.Length == 0 ? null : await db.Users.FirstOrDefaultAsync(u => u.Email == address);
        if (user is null) return Ok(new { message = answer });

        var row = await db.UserSettings.FirstOrDefaultAsync(s => s.UserId == user.Id && s.Key == ResetSettingKey);
        // One email every 2 minutes per account at most
        if (row is not null && row.UpdatedAt > DateTime.UtcNow.AddMinutes(-2)) return Ok(new { message = answer });

        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
        var value = JsonSerializer.Serialize(new { hash = Sha256(token), expires = DateTime.UtcNow.Add(ResetLinkLifetime) });
        if (row is null)
            db.UserSettings.Add(new UserSetting { UserId = user.Id, Key = ResetSettingKey, Value = value });
        else
        {
            row.Value = value;
            row.UpdatedAt = DateTime.UtcNow;
        }
        await db.SaveChangesAsync();

        var frontendUrl = (config["Frontend:BaseUrl"] ?? "http://localhost:5173").TrimEnd('/');
        var link = $"{frontendUrl}/reset-password?uid={user.Id}&token={token}";
        var html = $"""
            <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1a1a1a">
              <h2 style="color:#15803d">Reset your LifePulse password</h2>
              <p>Someone (hopefully you) asked to reset the password for {WebUtility.HtmlEncode(user.Email)}.</p>
              <p><a href="{link}" style="display:inline-block;background:#16a34a;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">Choose a new password</a></p>
              <p style="color:#666;font-size:13px">This link works for 30 minutes. If you didn't ask for this, you can ignore this email; your password stays the same.</p>
            </div>
            """;
        var text = $"Reset your LifePulse password: {link}\n\nThis link works for 30 minutes. If you didn't ask for this, ignore this email.";
        await email.SendAsync(user.Email, "Reset your LifePulse password", html, text);

        return Ok(new { message = answer });
    }

    // ── POST /api/auth/reset-password ───────────────────────────────────────
    [EnableRateLimiting("auth")]
    [HttpPost("reset-password")]
    public async Task<ActionResult<AuthResponse>> ResetPassword([FromBody] ResetPasswordRequest req)
    {
        const string invalid = "This reset link is invalid or has expired. Please ask for a new one.";
        if (PasswordProblem(req.Password) is { } problem) return BadRequest(new { message = problem });

        var row = await db.UserSettings.FirstOrDefaultAsync(s => s.UserId == req.UserId && s.Key == ResetSettingKey);
        if (row is null || string.IsNullOrEmpty(req.Token)) return BadRequest(new { message = invalid });

        string? hash = null;
        DateTime expires = DateTime.MinValue;
        try
        {
            using var doc = JsonDocument.Parse(row.Value);
            hash = doc.RootElement.GetProperty("hash").GetString();
            expires = doc.RootElement.GetProperty("expires").GetDateTime();
        }
        catch (Exception) { /* treated as invalid below */ }

        var given = Encoding.UTF8.GetBytes(Sha256(req.Token));
        if (hash is null || expires < DateTime.UtcNow ||
            !CryptographicOperations.FixedTimeEquals(given, Encoding.UTF8.GetBytes(hash)))
            return BadRequest(new { message = invalid });

        var user = await db.Users.FindAsync(req.UserId);
        if (user is null) return BadRequest(new { message = invalid });

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password);
        db.UserSettings.Remove(row); // each link works once
        await db.SaveChangesAsync();

        return Ok(new AuthResponse(tokenService.GenerateToken(user), new UserDto(user.Id, user.Email)));
    }

    // ── DELETE /api/auth/account ────────────────────────────────────────────
    // Deletes the account and everything in it (notes, tasks, money, chats, settings, uploads).
    [Authorize]
    [EnableRateLimiting("auth")]
    [HttpDelete("account")]
    public async Task<IActionResult> DeleteAccount([FromBody] DeleteAccountRequest req)
    {
        var userId = TokenService.GetUserId(User);
        var user = await db.Users.FindAsync(userId);
        if (user is null) return NoContent();

        if (user.PasswordHash is not null)
        {
            if (string.IsNullOrEmpty(req.Password) || !BCrypt.Net.BCrypt.Verify(req.Password, user.PasswordHash))
                return BadRequest(new { message = "That password isn't right." });
        }
        else if (!string.Equals(req.Confirm?.Trim(), "DELETE", StringComparison.Ordinal))
        {
            return BadRequest(new { message = "Type DELETE to confirm." });
        }

        await DeleteUploadsAsync(userId);

        // Everything else is removed with the user (cascade delete in the database)
        db.Users.Remove(user);
        await db.SaveChangesAsync();
        log.LogInformation("Account {UserId} deleted by its owner", userId);
        return NoContent();
    }

    /// <summary>Best effort: removes the user's Cloudinary folders (photos, selfies, voice notes).</summary>
    private async Task DeleteUploadsAsync(Guid userId)
    {
        var cloud = config["Cloudinary:CloudName"];
        var key = config["Cloudinary:ApiKey"];
        var secret = config["Cloudinary:ApiSecret"];
        if (string.IsNullOrWhiteSpace(cloud) || string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(secret)) return;

        var http = httpFactory.CreateClient();
        http.Timeout = TimeSpan.FromSeconds(15);
        var auth = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{key}:{secret}"));
        string[] folders = ["lifepulse_notes", "lifepulse_avatars", "lifepulse_reflections"];
        string[] types = ["image", "video", "raw"];
        foreach (var folder in folders)
            foreach (var type in types)
            {
                try
                {
                    var prefix = Uri.EscapeDataString($"{folder}/{userId}/");
                    using var req = new HttpRequestMessage(HttpMethod.Delete,
                        $"https://api.cloudinary.com/v1_1/{cloud}/resources/{type}/upload?prefix={prefix}");
                    req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Basic", auth);
                    using var res = await http.SendAsync(req);
                }
                catch (Exception ex)
                {
                    log.LogWarning(ex, "Couldn't delete Cloudinary files in {Folder} for {UserId}", folder, userId);
                }
            }
    }

    // ── GET /api/auth/google ─────────────────────────────────────────────────
    [EnableRateLimiting("auth")]
    [HttpGet("google")]
    public IActionResult GoogleLogin()
    {
        var callbackUrl = config["Google:CallbackUrl"]
            ?? $"{Request.Scheme}://{Request.Host}/api/auth/google/callback";
        var url = googleAuth.BuildAuthorizationUrl(callbackUrl);
        return Redirect(url);
    }

    // ── GET /api/auth/google/callback ────────────────────────────────────────
    [EnableRateLimiting("auth")]
    [HttpGet("google/callback")]
    public async Task<IActionResult> GoogleCallback([FromQuery] string code, [FromQuery] string? state)
    {
        try
        {
            var callbackUrl = config["Google:CallbackUrl"]
                ?? $"{Request.Scheme}://{Request.Host}/api/auth/google/callback";

            var (googleId, email) = await googleAuth.ExchangeCodeAsync(code, callbackUrl);

            // Find existing user by GoogleId or Email
            var user = await db.Users.FirstOrDefaultAsync(u => u.GoogleId == googleId)
                    ?? await db.Users.FirstOrDefaultAsync(u => u.Email == email.ToLower());

            if (user is null)
            {
                // New user via Google OAuth
                user = new User { Email = email.ToLower(), GoogleId = googleId };
                db.Users.Add(user);
            }
            else if (user.GoogleId is null)
            {
                // Existing email user — link Google account
                user.GoogleId = googleId;
            }

            await db.SaveChangesAsync();

            var token = tokenService.GenerateToken(user);
            var frontendUrl = config["Frontend:BaseUrl"] ?? "http://localhost:5173";

            // Redirect back to frontend with token in URL param
            return Redirect($"{frontendUrl}/auth/callback?token={token}");
        }
        catch (Exception ex)
        {
            var frontendUrl = config["Frontend:BaseUrl"] ?? "http://localhost:5173";
            return Redirect($"{frontendUrl}/auth?error={Uri.EscapeDataString(ex.Message)}");
        }
    }
}
