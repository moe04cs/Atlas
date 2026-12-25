using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using ArabicSlangAtlas.Backend.Data;
using ArabicSlangAtlas.Backend.Models;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

// 1. Register database services
builder.Services.AddSingleton<DbConnectionFactory>();
builder.Services.AddScoped<AtlasQueries>();
builder.Services.AddScoped<AuthQueries>();

// 2. Configure JWT Authentication (reads Render's JWT_SECRET, falls back to appsettings.json)
var jwtSecret = Environment.GetEnvironmentVariable("JWT_SECRET")
    ?? builder.Configuration["Jwt:Secret"]
    ?? throw new InvalidOperationException("JWT_SECRET is not configured.");

var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret));

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = false,
            ValidateAudience = false,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = signingKey
        };
    });

builder.Services.AddAuthorization();

// 3. Allow frontend requests (CORS)
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
        policy.AllowAnyOrigin()
              .AllowAnyMethod()
              .AllowAnyHeader());
});

var app = builder.Build();
app.UseCors("AllowFrontend");
app.UseAuthentication();
app.UseAuthorization();

string CreateToken(UserDto user)
{
    var claims = new[]
    {
        new Claim(ClaimTypes.NameIdentifier, user.UserId.ToString()),
        new Claim(ClaimTypes.Name, user.Username),
        new Claim(ClaimTypes.Email, user.Email),
        new Claim(ClaimTypes.Role, user.Role)
    };

    var creds = new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256);
    var token = new JwtSecurityToken(
        claims: claims,
        expires: DateTime.UtcNow.AddDays(14),
        signingCredentials: creds
    );
    return new JwtSecurityTokenHandler().WriteToken(token);
}

// 4. Auth Routes
app.MapPost("/api/auth/register", async (RegisterRequest req, AuthQueries auth) =>
{
    if (string.IsNullOrWhiteSpace(req.Username) || req.Username.Trim().Length < 3)
        return Results.BadRequest(new { error = "اسم المستخدم يجب أن يكون 3 أحرف على الأقل." });
    if (string.IsNullOrWhiteSpace(req.Email) || !req.Email.Contains('@'))
        return Results.BadRequest(new { error = "يرجى إدخال بريد إلكتروني صحيح." });
    if (string.IsNullOrWhiteSpace(req.Password) || req.Password.Length < 6)
        return Results.BadRequest(new { error = "كلمة المرور يجب أن تكون 6 أحرف على الأقل." });

    var (user, error) = await auth.RegisterAsync(req);
    if (user is null)
        return Results.Conflict(new { error });

    return Results.Ok(new AuthResponse(CreateToken(user), user));
});

app.MapPost("/api/auth/login", async (LoginRequest req, AuthQueries auth) =>
{
    if (string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrWhiteSpace(req.Password))
        return Results.BadRequest(new { error = "يرجى إدخال البريد الإلكتروني وكلمة المرور." });

    var user = await auth.LoginAsync(req);
    if (user is null)
        return Results.Unauthorized();

    return Results.Ok(new AuthResponse(CreateToken(user), user));
});

app.MapGet("/api/auth/me", async (ClaimsPrincipal principal, AuthQueries auth) =>
{
    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId))
        return Results.Unauthorized();

    var user = await auth.GetByIdAsync(userId);
    return user is null ? Results.Unauthorized() : Results.Ok(user);
}).RequireAuthorization();

app.MapPut("/api/auth/theme", async (ThemePrefRequest req, ClaimsPrincipal principal, AuthQueries auth) =>
{
    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId))
        return Results.Unauthorized();

    if (req.ThemePref is not ("system" or "light" or "dark"))
        return Results.BadRequest(new { error = "Invalid theme preference." });

    await auth.UpdateThemeAsync(userId, req.ThemePref);
    return Results.Ok(new { themePref = req.ThemePref });
}).RequireAuthorization();

// 5. Atlas Routes
app.MapGet("/api/dialects", async (AtlasQueries db) =>
    Results.Ok(await db.GetDialectsAsync()));

app.MapGet("/api/entries", async (string? q, string? dialect, string? tone, string? status, int? limit, AtlasQueries db) =>
    Results.Ok(await db.SearchEntriesAsync(q, dialect, tone, status, limit)));

// Protected: only logged-in users can submit new entries
app.MapPost("/api/entries", async (CreateEntryRequest req, ClaimsPrincipal principal, AtlasQueries db) =>
{
    if (string.IsNullOrWhiteSpace(req.Headword) || string.IsNullOrWhiteSpace(req.DefinitionAr))
        return Results.BadRequest(new { error = "Headword and DefinitionAr are required." });

    if (req.DialectId <= 0)
        return Results.BadRequest(new { error = "Invalid dialectId." });

    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId))
        return Results.Unauthorized();

    var (entryId, senseId) = await db.CreateEntryAsync(req, userId);
    return Results.Created($"/api/entries/{entryId}", new { entryId, senseId, status = "PENDING", submittedBy = userId });
}).RequireAuthorization();

// Moderation routes (MODERATOR or ADMIN only)
app.MapGet("/api/mod/pending", async (ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    return Results.Ok(await db.GetPendingEntriesAsync());
}).RequireAuthorization();

app.MapPost("/api/mod/entries/{id:int}/approve", async (int id, ClaimsPrincipal principal, AtlasQueries db, AuthQueries auth) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    var submittedById = await db.UpdateEntryStatusAsync(id, "APPROVED");
    if (submittedById.HasValue)
        await auth.AwardPointsAsync(submittedById.Value, 10);

    return Results.Ok(new { entryId = id, status = "APPROVED" });
}).RequireAuthorization();

app.MapPost("/api/mod/entries/{id:int}/reject", async (int id, ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    await db.UpdateEntryStatusAsync(id, "REJECTED");
    return Results.Ok(new { entryId = id, status = "REJECTED" });
}).RequireAuthorization();
app.MapPut("/api/mod/entries/{id:int}", async (int id, UpdateEntryRequest req, ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    if (string.IsNullOrWhiteSpace(req.Headword) || string.IsNullOrWhiteSpace(req.DefinitionAr))
        return Results.BadRequest(new { error = "Headword and DefinitionAr are required." });

    var ok = await db.UpdateEntryAsync(id, req);
    return ok ? Results.Ok(new { entryId = id, updated = true }) : Results.NotFound();
}).RequireAuthorization();
app.MapDelete("/api/mod/entries/{id:int}", async (int id, ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("ADMIN"))
        return Results.Forbid();

    var ok = await db.DeleteEntryAsync(id);
    return ok ? Results.Ok(new { entryId = id, deleted = true }) : Results.NotFound();
}).RequireAuthorization();

// ============ ADMIN-ONLY USER MANAGEMENT ============
app.MapGet("/api/admin/users", async (ClaimsPrincipal principal, AuthQueries auth) =>
{
    if (principal.FindFirstValue(ClaimTypes.Role) != "ADMIN")
        return Results.Forbid();

    return Results.Ok(await auth.GetAllUsersAsync());
}).RequireAuthorization();

app.MapPut("/api/admin/users/{id:int}/role", async (int id, RoleUpdateRequest req, ClaimsPrincipal principal, AuthQueries auth) =>
{
    if (principal.FindFirstValue(ClaimTypes.Role) != "ADMIN")
        return Results.Forbid();

    var allowed = new[] { "USER", "MODERATOR", "ADMIN" };
    var nextRole = (req.Role ?? "").Trim().ToUpperInvariant();
    if (!allowed.Contains(nextRole))
        return Results.BadRequest(new { error = "Invalid role. Use USER, MODERATOR, or ADMIN." });

    var ok = await auth.SetUserRoleAsync(id, nextRole);
    return ok ? Results.Ok(new { userId = id, role = nextRole }) : Results.NotFound();
}).RequireAuthorization();

app.MapPut("/api/admin/users/{id:int}/ban", async (int id, BanUpdateRequest req, ClaimsPrincipal principal, AuthQueries auth) =>
{
    if (principal.FindFirstValue(ClaimTypes.Role) != "ADMIN")
        return Results.Forbid();

    // Prevent admin from accidentally banning themselves
    var currentId = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (int.TryParse(currentId, out var adminId) && adminId == id)
        return Results.BadRequest(new { error = "لا يمكنك حظر حسابك الخاص." });

    var ok = await auth.SetUserBannedAsync(id, req.IsBanned);
    return ok ? Results.Ok(new { userId = id, isBanned = req.IsBanned }) : Results.NotFound();
}).RequireAuthorization();
// ============ VOTES & REPORTS ============
app.MapPost("/api/entries/{id:int}/vote", async (int id, VoteRequest req, ClaimsPrincipal principal, AtlasQueries db) =>
{
    if (req.Vote is not (-1 or 0 or 1))
        return Results.BadRequest(new { error = "Vote must be -1, 0, or 1." });

    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId))
        return Results.Unauthorized();

    var (upvotes, downvotes, myVote) = await db.VoteEntryAsync(id, userId, req.Vote);
    return Results.Ok(new { entryId = id, upvotes, downvotes, myVote });
}).RequireAuthorization();

app.MapPost("/api/entries/{id:int}/report", async (int id, ReportRequest req, ClaimsPrincipal principal, AtlasQueries db) =>
{
    if (string.IsNullOrWhiteSpace(req.Reason) || req.Reason.Trim().Length < 3)
        return Results.BadRequest(new { error = "يرجى كتابة سبب البلاغ." });

    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId))
        return Results.Unauthorized();

    var reportId = await db.CreateReportAsync(id, userId, req.Reason);
    return Results.Created($"/api/mod/reports/{reportId}", new { reportId, entryId = id, status = "OPEN" });
}).RequireAuthorization();

app.MapGet("/api/mod/reports", async (ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    return Results.Ok(await db.GetOpenReportsAsync());
}).RequireAuthorization();

app.MapPut("/api/mod/reports/{reportId:int}", async (int reportId, string status, ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    var next = status.Trim().ToUpperInvariant();
    if (next is not ("RESOLVED" or "DISMISSED"))
        return Results.BadRequest(new { error = "Use RESOLVED or DISMISSED." });

    var ok = await db.UpdateReportStatusAsync(reportId, next);
    return ok ? Results.Ok(new { reportId, status = next }) : Results.NotFound();
}).RequireAuthorization();
// POST /api/ai/autofill  -> fills New Word form from just the word
app.MapPost("/api/ai/autofill", async (AiWordRequest req, IConfiguration cfg) =>
{
    var apiKey = cfg["GEMINI_API_KEY"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
    if (string.IsNullOrWhiteSpace(apiKey))
        return Results.Problem("GEMINI_API_KEY is not configured.", statusCode: 500);

    var prompt = $$"""
        You are an expert Arabic dialects lexicographer.
        For the Arabic slang word "{{req.Word}}", return ONLY valid JSON with:
        {
          "gloss_ar": "Arabic MSA meaning",
          "gloss_en": "Short English meaning",
          "countries": ["JO","EG","SA"], // 2-letter ISO codes where it is used (JO,PS,LB,SY,EG,SA,KW,BH,QA,AE,OM,MA,DZ,TN,LY,IQ)
          "tone": "محايد" or "ودّي" or "مدح ومجاملة" or "ساخر أو انتقادي",
          "example": "A natural sentence in that dialect using the word",
          "msa": "Modern Standard Arabic translation of the example"
        }
        """;

    using var http = new HttpClient();
    var url = $"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={apiKey}";
    var body = new
    {
        contents = new[] { new { parts = new[] { new { text = prompt } } } },
        generationConfig = new { responseMimeType = "application/json" }
    };

    var res = await http.PostAsJsonAsync(url, body);
    if (!res.IsSuccessStatusCode)
    {
        var errBody = await res.Content.ReadAsStringAsync();
        return Results.Content(errBody, "application/json", statusCode: (int)res.StatusCode);
    }

    var json = await res.Content.ReadFromJsonAsync<JsonElement>();
    var text = json.GetProperty("candidates")[0]
                   .GetProperty("content")
                   .GetProperty("parts")[0]
                   .GetProperty("text").GetString();

    return Results.Content(text ?? "{}", "application/json");
});
// POST /api/ai/review  -> AI recommendation for pending words & reports
app.MapPost("/api/ai/review", async (AiReviewRequest req, IConfiguration cfg) =>
{
    var apiKey = cfg["GEMINI_API_KEY"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
    if (string.IsNullOrWhiteSpace(apiKey))
        return Results.Problem("GEMINI_API_KEY is not configured.", statusCode: 500);

    var prompt = $$"""
        You are a strict Arabic dialects dictionary moderator.
        Review this submission or report:
        Word: {{req.Headword}}
        Meaning: {{req.DefinitionAr ?? "N/A"}}
        Example: {{req.ExampleText ?? "N/A"}}
        Report/Suggestion note: {{req.Reason ?? "N/A"}}

        Return ONLY valid JSON:
        {
          "recommendation": "APPROVE" or "REJECT",
          "reason": "One concise sentence in Arabic explaining why."
        }
        """;

    using var http = new HttpClient();
    var url = $"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={apiKey}";
    var body = new
    {
        contents = new[] { new { parts = new[] { new { text = prompt } } } },
        generationConfig = new { responseMimeType = "application/json" }
    };

    var res = await http.PostAsJsonAsync(url, body);
    if (!res.IsSuccessStatusCode)
    {
        var errBody = await res.Content.ReadAsStringAsync();
        return Results.Content(errBody, "application/json", statusCode: (int)res.StatusCode);
    }

    var json = await res.Content.ReadFromJsonAsync<JsonElement>();
    var text = json.GetProperty("candidates")[0]
                   .GetProperty("content")
                   .GetProperty("parts")[0]
                   .GetProperty("text").GetString();

    return Results.Content(text ?? "{}", "application/json");
}).RequireAuthorization();
// POST /api/ai/compare -> compares how a word/MSA meaning is said across Arab countries
app.MapPost("/api/ai/compare", async (AiCompareRequest req, IConfiguration cfg) =>
{
    var apiKey = cfg["GEMINI_API_KEY"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
    if (string.IsNullOrWhiteSpace(apiKey))
        return Results.Problem("GEMINI_API_KEY is not configured.", statusCode: 500);

    var prompt = $$"""
        You are an expert Arabic dialects lexicographer.
        The user wants to know how the meaning "{{req.MeaningAr ?? req.Word}}" (original slang word: "{{req.Word}}") is said across different Arab countries/regions.
        Return ONLY valid JSON as an array of objects:
        [
          { "country": "مصر", "word": "...", "example": "short dialect sentence" },
          { "country": "بلاد الشام (الأردن/فلسطين/سوريا/لبنان)", "word": "...", "example": "short dialect sentence" },
          { "country": "الخليج (السعودية/الكويت/الإمارات)", "word": "...", "example": "short dialect sentence" },
          { "country": "العراق", "word": "...", "example": "short dialect sentence" },
          { "country": "المغرب العربي (المغرب/الجزائر/تونس)", "word": "...", "example": "short dialect sentence" }
        ]
        """;

    using var http = new HttpClient();
    var url = $"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={apiKey}";
    var body = new
    {
        contents = new[] { new { parts = new[] { new { text = prompt } } } },
        generationConfig = new { responseMimeType = "application/json" }
    };

    var res = await http.PostAsJsonAsync(url, body);
    if (!res.IsSuccessStatusCode)
    {
        var errBody = await res.Content.ReadAsStringAsync();
        return Results.Content(errBody, "application/json", statusCode: (int)res.StatusCode);
    }

    var json = await res.Content.ReadFromJsonAsync<JsonElement>();
    var text = json.GetProperty("candidates")[0]
                   .GetProperty("content")
                   .GetProperty("parts")[0]
                   .GetProperty("text").GetString();

    return Results.Content(text ?? "[]", "application/json");
});
app.Run();