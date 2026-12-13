using ArabicSlangAtlas.Backend.Data;
using ArabicSlangAtlas.Backend.Models;

var builder = WebApplication.CreateBuilder(args);

// 1. Register database services
builder.Services.AddSingleton<DbConnectionFactory>();
builder.Services.AddScoped<AtlasQueries>();

// 2. Allow local frontend requests (CORS)
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
        policy.AllowAnyOrigin()
              .AllowAnyMethod()
              .AllowAnyHeader());
});

var app = builder.Build();
app.UseCors("AllowFrontend");

// 3. Minimal API Routes
app.MapGet("/api/dialects", async (AtlasQueries db) =>
    Results.Ok(await db.GetDialectsAsync()));

app.MapGet("/api/entries", async (string? q, string? dialect, string? tone, string? status, int? limit, AtlasQueries db) =>
    Results.Ok(await db.SearchEntriesAsync(q, dialect, tone, status, limit)));

app.MapPost("/api/entries", async (CreateEntryRequest req, AtlasQueries db) =>
{
    if (string.IsNullOrWhiteSpace(req.Headword) || string.IsNullOrWhiteSpace(req.DefinitionAr))
        return Results.BadRequest(new { error = "Headword and DefinitionAr are required." });

    var (entryId, senseId) = await db.CreateEntryAsync(req);
    return Results.Created($"/api/entries/{entryId}", new { entryId, senseId, status = "PENDING" });
});

app.Run();