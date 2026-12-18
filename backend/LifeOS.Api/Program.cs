using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using LifeOS.Api.Data;
using LifeOS.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;

var builder = WebApplication.CreateBuilder(args);

// ── Database ─────────────────────────────────────────────────────────────────
builder.Services.AddDbContext<AppDbContext>(opt =>
    opt.UseNpgsql(builder.Configuration.GetConnectionString("DefaultConnection")));

// ── Services ──────────────────────────────────────────────────────────────────
builder.Services.AddHttpClient();
// Shared cache: YouTube results are reused across users to save the daily quota
builder.Services.AddMemoryCache();
// Compress API responses (book texts shrink to about a third)
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);
builder.Services.AddScoped<TokenService>();
builder.Services.AddScoped<GoogleAuthService>();
builder.Services.AddScoped<EmailService>();
builder.Services.AddScoped<AiUsageService>();
builder.Services.AddHostedService<AutoBackupService>();

// ── Controllers + JSON ────────────────────────────────────────────────────────
builder.Services.AddControllers()
    .AddJsonOptions(opt =>
    {
        opt.JsonSerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.SnakeCaseLower;
        opt.JsonSerializerOptions.DefaultIgnoreCondition =
            System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull;
    });

// ── JWT Authentication ────────────────────────────────────────────────────────
var jwtKey = builder.Configuration["Jwt:Key"]
    ?? throw new InvalidOperationException("Jwt:Key is not configured.");

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(opt =>
    {
        opt.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = builder.Configuration["Jwt:Issuer"] ?? "LifeOS",
            ValidAudience = builder.Configuration["Jwt:Audience"] ?? "LifeOS",
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
            ClockSkew = TimeSpan.Zero,
        };
    });

builder.Services.AddAuthorization();

// ── CORS ──────────────────────────────────────────────────────────────────────
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
    ?? ["http://localhost:5173", "http://localhost:8080"];

// Only these sites may call the API from a browser. In production set them on Render:
//   Cors__AllowedOrigins__0 = https://your-app.vercel.app   (add __1, __2 ... for more)
var originSet = new HashSet<string>(
    allowedOrigins.Select(o => o.Trim().TrimEnd('/')).Where(o => o.Length > 0),
    StringComparer.OrdinalIgnoreCase);
// Optional: also allow Vercel preview links of THIS project only, e.g. "-samrawit04s-projects.vercel.app"
var previewSuffix = builder.Configuration["Cors:VercelPreviewSuffix"];

builder.Services.AddCors(opt =>
    opt.AddDefaultPolicy(policy =>
        policy.SetIsOriginAllowed(origin =>
                  originSet.Contains(origin.TrimEnd('/')) ||
                  (!string.IsNullOrWhiteSpace(previewSuffix) &&
                   origin.StartsWith("https://", StringComparison.OrdinalIgnoreCase) &&
                   origin.EndsWith(previewSuffix, StringComparison.OrdinalIgnoreCase)))
              .AllowAnyHeader()
              .AllowAnyMethod()));

// ── Real client IP behind Render's proxy (used by the rate limits) ───────────
builder.Services.Configure<ForwardedHeadersOptions>(opt =>
{
    opt.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    opt.KnownIPNetworks.Clear();
    opt.KnownProxies.Clear();
});

// ── Rate limits ───────────────────────────────────────────────────────────────
// Signed-in users are counted by account, everyone else by IP address.
static string ClientKey(HttpContext ctx) =>
    ctx.User.FindFirstValue("sub") ?? ctx.User.FindFirstValue(ClaimTypes.NameIdentifier)
    ?? "ip:" + (ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown");

static RateLimitPartition<string> PerMinute(string key, int permits) =>
    RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
    {
        PermitLimit = permits,
        Window = TimeSpan.FromMinutes(1),
        QueueLimit = 0,
    });

builder.Services.AddRateLimiter(opt =>
{
    opt.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    opt.OnRejected = async (ctx, token) =>
    {
        ctx.HttpContext.Response.Headers.RetryAfter = "60";
        await ctx.HttpContext.Response.WriteAsJsonAsync(
            new { message = "Too many requests. Please wait a minute and try again." }, token);
    };

    // Every request: generous, just stops floods
    opt.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx => PerMinute(ClientKey(ctx), 300));

    // Sign-up / login / Google sign-in: strict, per IP (stops password guessing and spam accounts)
    opt.AddPolicy("auth", ctx => PerMinute("ip:" + (ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown"), 10));
    // AI assistant: per account (there is also a daily cap in AiController)
    opt.AddPolicy("ai", ctx => PerMinute(ClientKey(ctx), 10));
    // YouTube search: per account
    opt.AddPolicy("youtube", ctx => PerMinute(ClientKey(ctx), 30));
    // Upload signatures: per account
    opt.AddPolicy("uploads", ctx => PerMinute(ClientKey(ctx), 30));
});

// ── Swagger ───────────────────────────────────────────────────────────────────
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(opt =>
{
    opt.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "LifeOS API",
        Version = "v1"
    });
    opt.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Description = "JWT Authorization. Enter: Bearer {token}",
        Name = "Authorization",
        In = ParameterLocation.Header,
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
    });
    opt.AddSecurityRequirement(_ => new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecuritySchemeReference("Bearer"),
            []
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────────
var app = builder.Build();

// ── Auto-run EF migrations on startup ────────────────────────────────────────
using (var scope = app.Services.CreateScope())
{
    var dbCtx = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await dbCtx.Database.MigrateAsync();
}

// ── Middleware ────────────────────────────────────────────────────────────────
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseForwardedHeaders();
app.UseResponseCompression();
app.UseCors();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();
app.MapControllers();

app.Run();
