namespace ArabicSlangAtlas.Backend.Models;

// 1. Returned by GET /api/dialects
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

// 2. Returned by GET /api/entries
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
    string? ExamplesJson = null,
    string? CreatedBy = null
);

// 3. Sent by POST /api/entries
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

// 4. Sent by PUT /api/mod/entries/{id}
public record UpdateEntryRequest(
    string Headword,
    string DefinitionAr,
    string? GlossEn,
    string? Tone,
    string? ExampleText,
    string? MsaTranslation,
    List<string>? DialectCodes = null
);

// 5. Returned by GET /api/entries/mine
public record MySubmissionDto(
    int EntryId,
    string Headword,
    string Status,
    string? Tone,
    string? DefinitionAr,
    string? CreatedBy
);

// 6. Returned by GET /api/leaderboard
public record LeaderboardEntryDto(
    int UserId,
    string Username,
    string Role,
    int Points
);
public record AddExampleRequest(
    string DialectCode,
    string ExampleText,
    string? MsaTranslation
);
public record AddSenseRequest(
    string DefinitionAr,
    string? GlossEn,
    string? DialectCode = null,
    string? ExampleText = null,
    string? MsaTranslation = null
);

public record VoteRequest(int Vote);
public record ReportRequest(string Reason);
public record AiWordRequest(string Word);
public record AiReviewRequest(string Headword, string? DefinitionAr, string? ExampleText, string? Reason = null);
public record AiCompareRequest(string Word, string? MeaningAr = null);

public record VerifyEmailRequest(string Email, string Code);
public record ResendCodeRequest(string Email);
public record UpdateProfileRequest(string Username);
public record RequestEmailChangeRequest(string NewEmail);
public record ConfirmEmailChangeRequest(string Code);
public record RequestPasswordCodeRequest(string CurrentPassword);
public record ConfirmPasswordChangeRequest(string Code, string NewPassword);