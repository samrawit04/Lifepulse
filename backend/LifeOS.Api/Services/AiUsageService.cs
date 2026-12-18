using System.Text.Json;
using System.Text.Json.Serialization;
using LifeOS.Api.Data;
using LifeOS.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace LifeOS.Api.Services;

/// <summary>
/// Counts AI messages per account per day, saved in the database so the count
/// survives server restarts. Stored as a protected "sys-" setting the app can't change.
/// </summary>
public class AiUsageService(AppDbContext db)
{
    public const string SettingKey = "sys-ai-usage";

    private sealed record Usage(
        [property: JsonPropertyName("day")] string Day,
        [property: JsonPropertyName("count")] int Count);

    private static string Today => DateTime.UtcNow.ToString("yyyy-MM-dd");

    /// <summary>Counts one message. Returns false when today's limit is already used up.</summary>
    public async Task<bool> TryUseAsync(Guid userId, int dailyLimit, CancellationToken ct)
    {
        var (row, usage) = await LoadAsync(userId, ct);
        if (usage.Count >= dailyLimit) return false;
        await SaveAsync(userId, row, usage with { Count = usage.Count + 1 }, ct);
        return true;
    }

    /// <summary>Gives back one message, e.g. when Gemini failed to answer.</summary>
    public async Task RefundAsync(Guid userId, CancellationToken ct)
    {
        var (row, usage) = await LoadAsync(userId, ct);
        if (usage.Count > 0) await SaveAsync(userId, row, usage with { Count = usage.Count - 1 }, ct);
    }

    private async Task<(UserSetting? Row, Usage Usage)> LoadAsync(Guid userId, CancellationToken ct)
    {
        var row = await db.UserSettings.FirstOrDefaultAsync(s => s.UserId == userId && s.Key == SettingKey, ct);
        Usage? usage = null;
        if (row is not null)
        {
            try { usage = JsonSerializer.Deserialize<Usage>(row.Value); }
            catch (JsonException) { /* start over */ }
        }
        if (usage is null || usage.Day != Today) usage = new Usage(Today, 0);
        return (row, usage);
    }

    private async Task SaveAsync(Guid userId, UserSetting? row, Usage usage, CancellationToken ct)
    {
        var json = JsonSerializer.Serialize(usage);
        if (row is null)
            db.UserSettings.Add(new UserSetting { UserId = userId, Key = SettingKey, Value = json });
        else
        {
            row.Value = json;
            row.UpdatedAt = DateTime.UtcNow;
        }
        await db.SaveChangesAsync(CancellationToken.None);
    }
}
