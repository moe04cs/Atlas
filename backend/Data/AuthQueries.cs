using ArabicSlangAtlas.Backend.Models;
using Npgsql;

namespace ArabicSlangAtlas.Backend.Data;

public class AuthQueries
{
    private readonly DbConnectionFactory _dbFactory;

    public AuthQueries(DbConnectionFactory dbFactory)
    {
        _dbFactory = dbFactory;
    }

    public async Task<(UserDto? User, string? Code, string? Error)> RegisterAsync(RegisterRequest req)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        var username = req.Username.Trim();
        var email = req.Email.Trim().ToLowerInvariant();
        var passwordHash = BCrypt.Net.BCrypt.HashPassword(req.Password);
        var code = Random.Shared.Next(100000, 999999).ToString();

        const string sql = """
            INSERT INTO users (username, email, password_hash, is_verified, verification_code, verification_expires_at)
            VALUES (@username, @email, @passwordHash, FALSE, @code, NOW() + INTERVAL '15 minutes')
            RETURNING user_id, username, email, role, points, theme_pref;
            """;

        try
        {
            await using var cmd = new NpgsqlCommand(sql, conn);
            cmd.Parameters.AddWithValue("username", username);
            cmd.Parameters.AddWithValue("email", email);
            cmd.Parameters.AddWithValue("passwordHash", passwordHash);
            cmd.Parameters.AddWithValue("code", code);

            await using var reader = await cmd.ExecuteReaderAsync();
            if (await reader.ReadAsync())
            {
                return (new UserDto(
                    UserId: reader.GetInt32(0),
                    Username: reader.GetString(1),
                    Email: reader.GetString(2),
                    Role: reader.GetString(3),
                    Points: reader.GetInt32(4),
                    ThemePref: reader.GetString(5)
                ), code, null);
            }
            return (null, null, "Could not create user.");
        }
        catch (PostgresException ex) when (ex.SqlState == "23505")
        {
            return (null, null, "اسم المستخدم أو البريد الإلكتروني مسجّل مسبقاً.");
        }
    }

    public async Task<UserDto?> VerifyEmailAsync(string email, string code)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();
        const string sql = """
            UPDATE users
            SET is_verified = TRUE,
                verification_code = NULL,
                verification_expires_at = NULL
            WHERE LOWER(email) = @email
              AND verification_code = @code
              AND verification_expires_at > NOW()
            RETURNING user_id, username, email, role, points, theme_pref;
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("email", email.Trim().ToLowerInvariant());
        cmd.Parameters.AddWithValue("code", code.Trim());

        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;

        return new UserDto(
            UserId: reader.GetInt32(0),
            Username: reader.GetString(1),
            Email: reader.GetString(2),
            Role: reader.GetString(3),
            Points: reader.GetInt32(4),
            ThemePref: reader.GetString(5)
        );
    }

    public async Task<string?> RegenerateVerificationCodeAsync(string email)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();
        var code = Random.Shared.Next(100000, 999999).ToString();
        const string sql = """
            UPDATE users
            SET verification_code = @code,
                verification_expires_at = NOW() + INTERVAL '15 minutes'
            WHERE LOWER(email) = @email
              AND is_verified = FALSE
            RETURNING user_id;
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("email", email.Trim().ToLowerInvariant());
        cmd.Parameters.AddWithValue("code", code);

        var updated = await cmd.ExecuteScalarAsync();
        return updated is null ? null : code;
    }

    public async Task<(UserDto? User, bool RequiresVerification)> LoginAsync(LoginRequest req)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        var email = req.Email.Trim().ToLowerInvariant();
        const string sql = """
            SELECT user_id, username, email, password_hash, role, points, theme_pref, is_banned, is_verified
            FROM users
            WHERE LOWER(email) = @email;
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("email", email);

        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return (null, false);

        if (reader.GetBoolean(7)) return (null, false);

        var hash = reader.GetString(3);
        if (!BCrypt.Net.BCrypt.Verify(req.Password, hash)) return (null, false);

        if (!reader.GetBoolean(8))
            return (null, true);

        return (new UserDto(
            UserId: reader.GetInt32(0),
            Username: reader.GetString(1),
            Email: reader.GetString(2),
            Role: reader.GetString(4),
            Points: reader.GetInt32(5),
            ThemePref: reader.GetString(6)
        ), false);
    }

    public async Task<UserDto?> GetByIdAsync(int userId)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        const string sql = """
            SELECT user_id, username, email, role, points, theme_pref
            FROM users
            WHERE user_id = @userId;
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("userId", userId);

        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;

        return new UserDto(
            UserId: reader.GetInt32(0),
            Username: reader.GetString(1),
            Email: reader.GetString(2),
            Role: reader.GetString(3),
            Points: reader.GetInt32(4),
            ThemePref: reader.GetString(5)
        );
    }

    public async Task<bool> UpdateThemeAsync(int userId, string themePref)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        const string sql = """
            UPDATE users
            SET theme_pref = @themePref
            WHERE user_id = @userId;
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("themePref", themePref);
        cmd.Parameters.AddWithValue("userId", userId);

        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    public async Task<int> AwardPointsAsync(int userId, int delta = 10)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        const string sql = """
        UPDATE users
        SET
            points = points + @delta,
            role = CASE
                WHEN role = 'USER' AND (points + @delta) >= 50 THEN 'MODERATOR'
                ELSE role
            END
        WHERE user_id = @userId
        RETURNING points;
        """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("userId", userId);
        cmd.Parameters.AddWithValue("delta", delta);

        var result = await cmd.ExecuteScalarAsync();
        return result is int pts ? pts : 0;
    }

    public async Task<List<LeaderboardEntryDto>> GetLeaderboardAsync(int limit = 10)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        const string sql = """
            SELECT user_id, username, role, points
            FROM users
            WHERE is_banned = FALSE AND points > 0
            ORDER BY points DESC, user_id ASC
            LIMIT @limit;
            """;

        var list = new List<LeaderboardEntryDto>();
        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("limit", Math.Clamp(limit, 1, 50));

        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            list.Add(new LeaderboardEntryDto(
                UserId: reader.GetInt32(0),
                Username: reader.GetString(1),
                Role: reader.GetString(2),
                Points: reader.GetInt32(3)
            ));
        }
        return list;
    }

    public async Task<List<object>> GetAllUsersAsync()
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        const string sql = """
        SELECT user_id, username, email, role, points, is_banned
        FROM users
        ORDER BY
            CASE role WHEN 'ADMIN' THEN 1 WHEN 'MODERATOR' THEN 2 ELSE 3 END,
            points DESC,
            user_id ASC;
        """;

        var list = new List<object>();
        await using var cmd = new NpgsqlCommand(sql, conn);
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            list.Add(new
            {
                userId = reader.GetInt32(0),
                username = reader.GetString(1),
                email = reader.GetString(2),
                role = reader.GetString(3),
                points = reader.GetInt32(4),
                isBanned = reader.GetBoolean(5)
            });
        }
        return list;
    }

    public async Task<bool> SetUserRoleAsync(int userId, string newRole)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        const string sql = "UPDATE users SET role = @role WHERE user_id = @userId;";
        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("userId", userId);
        cmd.Parameters.AddWithValue("role", newRole);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    public async Task<bool> SetUserBannedAsync(int userId, bool isBanned)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        const string sql = "UPDATE users SET is_banned = @isBanned WHERE user_id = @userId;";
        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("userId", userId);
        cmd.Parameters.AddWithValue("isBanned", isBanned);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }
}