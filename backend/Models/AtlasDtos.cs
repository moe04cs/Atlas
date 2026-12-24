namespace ArabicSlangAtlas.Backend.Models;

// 1. Returned by GET /api/dialects (matches 'dialects' table)
public record DialectDto(
    int DialectId,
    int? ParentDialectId,
    string Code,
    string NameAr,
    string NameEn,
    string DialectLevel,
    double? Lat,
    double? Lng
);

// 2. Returned by GET /api/entries (matches 'entries' + 'senses' + 'dialects' + 'examples')
public record EntryDto(
    int EntryId,
    int SenseId,
    string Headword,
    string NormalizedText,
    string? DefinitionAr,
    string? GlossEn,
    string? Tone,
    string Status,
    string[] DialectCodes,
    string[] DialectNamesAr,
    string? ExampleText,
    string? MsaTranslation,
    string? ExamplesJson = null
);

// 3. Sent by POST /api/entries (from your "Add Slang" modal)
public record CreateEntryRequest(
    string Headword,
    string DefinitionAr,
    string? GlossEn,
    string? Tone,
    int DialectId,
    string? ExampleText,
    string? MsaTranslation,
    string? CreatedBy,
    List<int>? DialectIds = null
);

public record VoteRequest(int Vote); // 1 = upvote, -1 = downvote, 0 = remove vote
public record ReportRequest(string Reason);