namespace ArabicSlangAtlas.Backend.Models;

public record RegisterRequest(string Username, string Email, string Password);

public record LoginRequest(string Email, string Password);

public record ThemePrefRequest(string ThemePref);

public record UserDto(
    int UserId,
    string Username,
    string Email,
    string Role,
    int Points,
    string ThemePref
);

public record AuthResponse(string Token, UserDto User);
public record RoleUpdateRequest(string Role);
public record BanUpdateRequest(bool IsBanned);