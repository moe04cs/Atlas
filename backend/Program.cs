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

// 2. Configure JWT Authentication (refuse to start in Production without JWT_SECRET env var)
var envJwtSecret = Environment.GetEnvironmentVariable("JWT_SECRET");
var jwtSecret = !string.IsNullOrWhiteSpace(envJwtSecret)
    ? envJwtSecret
    : (builder.Environment.IsDevelopment()
        ? builder.Configuration["Jwt:Secret"]
        : null);

if (string.IsNullOrWhiteSpace(jwtSecret))
    throw new InvalidOperationException("JWT_SECRET environment variable must be configured outside Development.");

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
var allowedOriginsEnv = Environment.GetEnvironmentVariable("ALLOWED_ORIGINS");
var allowedOrigins = !string.IsNullOrWhiteSpace(allowedOriginsEnv)
    ? allowedOriginsEnv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    : new[]
    {
        "https://moe04cs.github.io"
    };

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
        policy.WithOrigins(allowedOrigins)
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

async Task<IResult> CallGeminiJsonAsync(string prompt, IConfiguration cfg, string fallbackJson = "{}")
{
    var apiKey = (cfg["GEMINI_API_KEY"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY"))?.Trim();
    if (string.IsNullOrWhiteSpace(apiKey))
        return Results.Problem("GEMINI_API_KEY is not configured.", statusCode: 500);

    var model = (cfg["GEMINI_MODEL"] ?? Environment.GetEnvironmentVariable("GEMINI_MODEL"))?.Trim();
    if (string.IsNullOrWhiteSpace(model))
        model = "gemini-3.5-flash-lite";

    using var http = new HttpClient();
    http.DefaultRequestHeaders.Add("x-goog-api-key", apiKey);

    var url = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent";
    var body = new
    {
        contents = new[] { new { parts = new[] { new { text = prompt } } } },
        generationConfig = new { responseMimeType = "application/json" }
    };

    var res = await http.PostAsJsonAsync(url, body);
    if (!res.IsSuccessStatusCode)
    {
        var errBody = await res.Content.ReadAsStringAsync();
        Console.WriteLine($"[Gemini Error {(int)res.StatusCode}]: {errBody}");
        return Results.Json(
            new { error = "Gemini API error", upstreamStatus = (int)res.StatusCode, details = errBody },
            statusCode: 502
        );
    }

    var json = await res.Content.ReadFromJsonAsync<JsonElement>();
    if (!json.TryGetProperty("candidates", out var candidates) || candidates.GetArrayLength() == 0)
        return Results.Content(fallbackJson, "application/json");

    var text = candidates[0]
        .GetProperty("content")
        .GetProperty("parts")[0]
        .GetProperty("text").GetString();

    return Results.Content(text ?? fallbackJson, "application/json");
}
async Task<bool> SendVerificationEmailAsync(
    string toEmail,
    string username,
    string code,
    IConfiguration cfg,
    string subject = "رمز التحقق",
    string actionLabel = "رمز التحقق الخاص بحسابك في <strong>لَهَجاتُنا</strong> هو:")
{
    var apiKey = (cfg["BREVO_API_KEY"] ?? Environment.GetEnvironmentVariable("BREVO_API_KEY"))?.Trim();
    var senderEmail = (cfg["BREVO_SENDER_EMAIL"] ?? Environment.GetEnvironmentVariable("BREVO_SENDER_EMAIL"))?.Trim();
    if (string.IsNullOrWhiteSpace(apiKey) || string.IsNullOrWhiteSpace(senderEmail))
    {
        Console.WriteLine("[Email] BREVO_API_KEY or BREVO_SENDER_EMAIL is missing.");
        return false;
    }

    using var http = new HttpClient();
    http.DefaultRequestHeaders.Add("api-key", apiKey);

    var payload = new
    {
        sender = new { name = "لَهَجاتُنا", email = senderEmail },
        to = new[] { new { email = toEmail, name = username } },
        subject = $"{subject}: {code}",
        htmlContent = $"""
            <div dir="rtl" style="font-family:Arial,sans-serif;line-height:1.7">
              <h2>أهلاً {System.Net.WebUtility.HtmlEncode(username)}</h2>
              <p>{actionLabel}</p>
              <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{code}</p>
              <p>ينتهي هذا الرمز خلال 15 دقيقة.</p>
            </div>
            """
    };

    var res = await http.PostAsJsonAsync("https://api.brevo.com/v3/smtp/email", payload);
    if (!res.IsSuccessStatusCode)
    {
        Console.WriteLine($"[Brevo Error {(int)res.StatusCode}]: {await res.Content.ReadAsStringAsync()}");
        return false;
    }
    return true;
}
// 4. Auth Routes
app.MapPost("/api/auth/register", async (RegisterRequest req, AuthQueries auth, IConfiguration cfg) =>
{
    if (string.IsNullOrWhiteSpace(req.Username) || req.Username.Trim().Length < 3)
        return Results.BadRequest(new { error = "اسم المستخدم يجب أن يكون 3 أحرف على الأقل." });
    if (string.IsNullOrWhiteSpace(req.Email) || !req.Email.Contains('@'))
        return Results.BadRequest(new { error = "يرجى إدخال بريد إلكتروني صحيح." });
    if (string.IsNullOrWhiteSpace(req.Password) || req.Password.Length < 6)
        return Results.BadRequest(new { error = "كلمة المرور يجب أن تكون 6 أحرف على الأقل." });

    var (user, code, error) = await auth.RegisterAsync(req);
    if (user is null)
        return Results.Conflict(new { error });

    if (code is not null)
        await SendVerificationEmailAsync(user.Email, user.Username, code, cfg);

    return Results.Ok(new { requiresVerification = true, email = user.Email });
});

app.MapPost("/api/auth/verify-email", async (VerifyEmailRequest req, AuthQueries auth) =>
{
    if (string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrWhiteSpace(req.Code))
        return Results.BadRequest(new { error = "يرجى إدخال البريد الإلكتروني ورمز التحقق." });

    var user = await auth.VerifyEmailAsync(req.Email, req.Code);
    if (user is null)
        return Results.BadRequest(new { error = "رمز التحقق غير صحيح أو منتهي الصلاحية." });

    return Results.Ok(new AuthResponse(CreateToken(user), user));
});

app.MapPost("/api/auth/resend-code", async (ResendCodeRequest req, AuthQueries auth, IConfiguration cfg) =>
{
    if (string.IsNullOrWhiteSpace(req.Email))
        return Results.BadRequest(new { error = "يرجى إدخال البريد الإلكتروني." });

    var code = await auth.RegenerateVerificationCodeAsync(req.Email);
    if (code is not null)
        await SendVerificationEmailAsync(req.Email.Trim(), "مستخدم", code, cfg);

    return Results.Ok(new { sent = true });
});



app.MapPost("/api/auth/login", async (LoginRequest req, AuthQueries auth) =>
{
    if (string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrWhiteSpace(req.Password))
        return Results.BadRequest(new { error = "يرجى إدخال البريد الإلكتروني وكلمة المرور." });

    var (user, requiresVerification) = await auth.LoginAsync(req);
    if (requiresVerification)
        return Results.Json(
            new { error = "يرجى تأكيد بريدك الإلكتروني أولاً.", requiresVerification = true, email = req.Email.Trim().ToLowerInvariant() },
            statusCode: 403
        );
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
app.MapPut("/api/auth/profile", async (UpdateProfileRequest req, ClaimsPrincipal principal, AuthQueries auth) =>
{
    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId)) return Results.Unauthorized();

    if (string.IsNullOrWhiteSpace(req.Username) || req.Username.Trim().Length < 3)
        return Results.BadRequest(new { error = "اسم المستخدم يجب أن يكون 3 أحرف على الأقل." });

    var (user, error) = await auth.UpdateUsernameAsync(userId, req.Username);
    if (user is null) return Results.Conflict(new { error });

    return Results.Ok(new AuthResponse(CreateToken(user), user));
}).RequireAuthorization();

app.MapPost("/api/auth/email/request-change", async (RequestEmailChangeRequest req, ClaimsPrincipal principal, AuthQueries auth, IConfiguration cfg) =>
{
    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId)) return Results.Unauthorized();

    if (string.IsNullOrWhiteSpace(req.NewEmail) || !req.NewEmail.Contains('@'))
        return Results.BadRequest(new { error = "يرجى إدخال بريد إلكتروني صحيح." });

    var (code, username, error) = await auth.RequestEmailChangeAsync(userId, req.NewEmail);
    if (code is null) return Results.Conflict(new { error });

    await SendVerificationEmailAsync(
        req.NewEmail.Trim().ToLowerInvariant(),
        username ?? "مستخدم",
        code,
        cfg,
        "تأكيد تغيير البريد الإلكتروني",
        "لتأكيد تغيير بريدك الإلكتروني في <strong>لَهَجاتُنا</strong>، أدخل الرمز التالي:"
    );

    return Results.Ok(new { sent = true, pendingEmail = req.NewEmail.Trim().ToLowerInvariant() });
}).RequireAuthorization();

app.MapPost("/api/auth/email/confirm", async (ConfirmEmailChangeRequest req, ClaimsPrincipal principal, AuthQueries auth) =>
{
    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId)) return Results.Unauthorized();

    if (string.IsNullOrWhiteSpace(req.Code))
        return Results.BadRequest(new { error = "يرجى إدخال رمز التحقق." });

    var user = await auth.ConfirmEmailChangeAsync(userId, req.Code);
    if (user is null)
        return Results.BadRequest(new { error = "رمز التحقق غير صحيح أو منتهي الصلاحية." });

    return Results.Ok(new AuthResponse(CreateToken(user), user));
}).RequireAuthorization();

app.MapPost("/api/auth/password/request-code", async (RequestPasswordCodeRequest req, ClaimsPrincipal principal, AuthQueries auth, IConfiguration cfg) =>
{
    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId)) return Results.Unauthorized();

    if (string.IsNullOrWhiteSpace(req.CurrentPassword))
        return Results.BadRequest(new { error = "يرجى إدخال كلمة المرور الحالية." });

    var (code, email, username, error) = await auth.RequestPasswordChangeCodeAsync(userId, req.CurrentPassword);
    if (code is null || email is null)
        return Results.BadRequest(new { error = error ?? "تعذّر إرسال الرمز." });

    await SendVerificationEmailAsync(
        email,
        username ?? "مستخدم",
        code,
        cfg,
        "رمز تغيير كلمة المرور",
        "لتأكيد تغيير كلمة المرور لحسابك في <strong>لَهَجاتُنا</strong>، أدخل الرمز التالي:"
    );

    return Results.Ok(new { sent = true });
}).RequireAuthorization();

app.MapPost("/api/auth/password/confirm", async (ConfirmPasswordChangeRequest req, ClaimsPrincipal principal, AuthQueries auth) =>
{
    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId)) return Results.Unauthorized();

    if (string.IsNullOrWhiteSpace(req.Code))
        return Results.BadRequest(new { error = "يرجى إدخال رمز التحقق." });
    if (string.IsNullOrWhiteSpace(req.NewPassword) || req.NewPassword.Length < 6)
        return Results.BadRequest(new { error = "كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل." });

    var ok = await auth.ConfirmPasswordChangeAsync(userId, req.Code, req.NewPassword);
    if (!ok)
        return Results.BadRequest(new { error = "رمز التحقق غير صحيح أو منتهي الصلاحية." });

    return Results.Ok(new { updated = true });
}).RequireAuthorization();
// 5. Public Leaderboard
app.MapGet("/api/leaderboard", async (AuthQueries auth) =>
    Results.Ok(await auth.GetLeaderboardAsync(10)));

// 6. Atlas Routes
app.MapGet("/api/dialects", async (AtlasQueries db) =>
    Results.Ok(await db.GetDialectsAsync()));

app.MapGet("/api/entries", async (string? q, string? dialect, string? tone, string? status, int? limit, ClaimsPrincipal principal, AtlasQueries db) =>
{
    var requestedStatus = string.IsNullOrWhiteSpace(status) ? "APPROVED" : status.Trim().ToUpperInvariant();
    if (requestedStatus != "APPROVED")
    {
        var role = principal.FindFirstValue(ClaimTypes.Role);
        if (role is not ("MODERATOR" or "ADMIN"))
            requestedStatus = "APPROVED";
    }
    return Results.Ok(await db.SearchEntriesAsync(q, dialect, tone, requestedStatus, limit));
});

// Logged-in user's own submissions (pending, approved, rejected)
app.MapGet("/api/entries/mine", async (ClaimsPrincipal principal, AtlasQueries db) =>
{
    var idClaim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
    if (!int.TryParse(idClaim, out var userId))
        return Results.Unauthorized();

    return Results.Ok(await db.GetMySubmissionsAsync(userId));
}).RequireAuthorization();

app.MapGet("/api/entries/{id:int}", async (int id, AtlasQueries db) =>
{
    var senses = await db.GetEntrySensesAsync(id);
    return Results.Ok(new { entryId = id, senses });
});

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
app.MapDelete("/api/mod/senses/{senseId:int}", async (int senseId, ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    var ok = await db.DeleteSenseAsync(senseId);
    return ok ? Results.Ok(new { senseId, deleted = true }) : Results.NotFound();
}).RequireAuthorization();

app.MapPost("/api/mod/entries/{sourceId:int}/merge/{targetId:int}", async (int sourceId, int targetId, ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("ADMIN"))
        return Results.Forbid();

    if (sourceId == targetId)
        return Results.BadRequest(new { error = "لا يمكن دمج الكلمة مع نفسها." });

    var ok = await db.MergeEntriesAsync(sourceId, targetId);
    return ok ? Results.Ok(new { mergedFrom = sourceId, mergedInto = targetId }) : Results.NotFound();
}).RequireAuthorization();
app.MapPost("/api/mod/entries/{id:int}/examples", async (int id, AddExampleRequest req, ClaimsPrincipal principal, AtlasQueries atlas) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    if (string.IsNullOrWhiteSpace(req.DialectCode) || string.IsNullOrWhiteSpace(req.ExampleText))
        return Results.BadRequest(new { error = "الدولة والمثال مطلوبان." });

    var ok = await atlas.AddExampleAsync(id, req);
    return ok ? Results.Ok(new { added = true }) : Results.NotFound();
}).RequireAuthorization();

app.MapPost("/api/mod/entries/{id:int}/senses", async (int id, AddSenseRequest req, ClaimsPrincipal principal, AtlasQueries db) =>
{
    var role = principal.FindFirstValue(ClaimTypes.Role);
    if (role is not ("MODERATOR" or "ADMIN"))
        return Results.Forbid();

    if (string.IsNullOrWhiteSpace(req.DefinitionAr))
        return Results.BadRequest(new { error = "المعنى بالعربية الفصحى مطلوب." });

    var username = principal.FindFirstValue(ClaimTypes.Name) ?? "moderator";
    var senseId = await db.AddSenseAsync(id, req, $"mod:{username}");
    return senseId.HasValue
        ? Results.Ok(new { entryId = id, senseId = senseId.Value, added = true })
        : Results.NotFound();
}).RequireAuthorization();

// ============ ADMIN-ONLY USER MANAGEMENT ============
app.MapGet("/api/admin/users", async (ClaimsPrincipal principal, AuthQueries auth) =>
{
    if (principal.FindFirstValue(ClaimTypes.Role) != "ADMIN")
        return Results.Forbid();

    return Results.Ok(await auth.GetAllUsersAsync());
}).RequireAuthorization();
app.MapPost("/api/admin/users/cleanup-unverified", async (ClaimsPrincipal principal, AuthQueries auth) =>
{
    if (principal.FindFirstValue(ClaimTypes.Role) != "ADMIN")
        return Results.Forbid();

    var deleted = await auth.CleanupUnverifiedUsersAsync(2);
    return Results.Ok(new { deleted });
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

// ============ AI ENDPOINTS (ALL LOGGED-IN USERS) ============
app.MapPost("/api/ai/autofill", async (AiWordRequest req, IConfiguration cfg) =>
{
    var prompt = $$"""
        You are an expert Arabic dialects lexicographer.
        For the Arabic slang word "{{req.Word}}", return ONLY valid JSON with:
        {
          "gloss_ar": "Arabic MSA meaning",
          "gloss_en": "Short English meaning",
          "countries": ["JO","EG","SA"],
          "tone": "محايد" or "ودّي" or "مدح ومجاملة" or "ساخر أو انتقادي",
          "example": "A natural sentence in that dialect using the word",
          "msa": "Modern Standard Arabic translation of the example"
        }
        """;
    return await CallGeminiJsonAsync(prompt, cfg, "{}");
}).RequireAuthorization();

app.MapPost("/api/ai/review", async (AiReviewRequest req, IConfiguration cfg) =>
{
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
    return await CallGeminiJsonAsync(prompt, cfg, "{}");
}).RequireAuthorization();

app.MapPost("/api/ai/compare", async (AiCompareRequest req, IConfiguration cfg) =>
{
    var prompt = $$"""
        You are an expert Arabic dialects lexicographer.
        The user wants to know how the meaning "{{req.MeaningAr ?? req.Word}}" (original slang word: "{{req.Word}}") is said across different Arab countries/regions.
        Return ONLY valid JSON as an array of objects:
        [
          { "country": "مصر", "countryCode": "EG", "word": "...", "meaning_ar": "المعنى بالعربية الفصحى", "meaning_en": "short English meaning", "example": "short dialect sentence", "msa": "MSA translation of the example" },
          { "country": "بلاد الشام", "countryCode": "JO", "word": "...", "meaning_ar": "المعنى بالعربية الفصحى", "meaning_en": "short English meaning", "example": "short dialect sentence", "msa": "MSA translation of the example" },
          { "country": "الخليج", "countryCode": "SA", "word": "...", "meaning_ar": "المعنى بالعربية الفصحى", "meaning_en": "short English meaning", "example": "short dialect sentence", "msa": "MSA translation of the example" },
          { "country": "العراق", "countryCode": "IQ", "word": "...", "meaning_ar": "المعنى بالعربية الفصحى", "meaning_en": "short English meaning", "example": "short dialect sentence", "msa": "MSA translation of the example" },
          { "country": "المغرب العربي", "countryCode": "MA", "word": "...", "meaning_ar": "المعنى بالعربية الفصحى", "meaning_en": "short English meaning", "example": "short dialect sentence", "msa": "MSA translation of the example" }
        ]
        """;
    return await CallGeminiJsonAsync(prompt, cfg, "[]");
}).RequireAuthorization();

app.Run();