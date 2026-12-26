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
    public async Task<(UserDto? User, string? Error)> UpdateUsernameAsync(int userId, string username)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();
        const string sql = """
            UPDATE users
            SET username = @username
            WHERE user_id = @userId
            RETURNING user_id, username, email, role, points, theme_pref;
            """;
        try
        {
            await using var cmd = new NpgsqlCommand(sql, conn);
            cmd.Parameters.AddWithValue("username", username.Trim());
            cmd.Parameters.AddWithValue("userId", userId);

            await using var reader = await cmd.ExecuteReaderAsync();
            if (!await reader.ReadAsync()) return (null, "المستخدم غير موجود.");

            return (new UserDto(
                UserId: reader.GetInt32(0),
                Username: reader.GetString(1),
                Email: reader.GetString(2),
                Role: reader.GetString(3),
                Points: reader.GetInt32(4),
                ThemePref: reader.GetString(5)
            ), null);
        }
        catch (PostgresException ex) when (ex.SqlState == "23505")
        {
            return (null, "اسم المستخدم مستخدم مسبقاً.");
        }
    }

    public async Task<(string? Code, string? Username, string? Error)> RequestEmailChangeAsync(int userId, string newEmail)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();
        var cleanEmail = newEmail.Trim().ToLowerInvariant();

        const string checkSql = "SELECT 1 FROM users WHERE LOWER(email) = @email AND user_id <> @userId;";
        await using (var checkCmd = new NpgsqlCommand(checkSql, conn))
        {
            checkCmd.Parameters.AddWithValue("email", cleanEmail);
            checkCmd.Parameters.AddWithValue("userId", userId);
            if (await checkCmd.ExecuteScalarAsync() is not null)
                return (null, null, "هذا البريد الإلكتروني مرتبط بحساب آخر.");
        }

        var code = Random.Shared.Next(100000, 999999).ToString();
        const string sql = """
            UPDATE users
            SET pending_email = @newEmail,
                verification_code = @code,
                verification_purpose = 'email_change',
                verification_expires_at = NOW() + INTERVAL '15 minutes'
            WHERE user_id = @userId
            RETURNING username;
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("newEmail", cleanEmail);
        cmd.Parameters.AddWithValue("code", code);
        cmd.Parameters.AddWithValue("userId", userId);

        var username = await cmd.ExecuteScalarAsync() as string;
        return username is null ? (null, null, "المستخدم غير موجود.") : (code, username, null);
    }

    public async Task<UserDto?> ConfirmEmailChangeAsync(int userId, string code)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();
        const string sql = """
            UPDATE users
            SET email = pending_email,
                pending_email = NULL,
                is_verified = TRUE,
                verification_code = NULL,
                verification_purpose = NULL,
                verification_expires_at = NULL
            WHERE user_id = @userId
              AND pending_email IS NOT NULL
              AND verification_purpose = 'email_change'
              AND verification_code = @code
              AND verification_expires_at > NOW()
            RETURNING user_id, username, email, role, points, theme_pref;
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("userId", userId);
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

    public async Task<(string? Code, string? Email, string? Username, string? Error)> RequestPasswordChangeCodeAsync(int userId, string currentPassword)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();
        const string readSql = "SELECT email, username, password_hash FROM users WHERE user_id = @userId;";

        string email, username, hash;
        await using (var readCmd = new NpgsqlCommand(readSql, conn))
        {
            readCmd.Parameters.AddWithValue("userId", userId);
            await using var reader = await readCmd.ExecuteReaderAsync();
            if (!await reader.ReadAsync()) return (null, null, null, "المستخدم غير موجود.");
            email = reader.GetString(0);
            username = reader.GetString(1);
            hash = reader.GetString(2);
        }

        if (!BCrypt.Net.BCrypt.Verify(currentPassword, hash))
            return (null, null, null, "كلمة المرور الحالية غير صحيحة.");

        var code = Random.Shared.Next(100000, 999999).ToString();
        const string updateSql = """
            UPDATE users
            SET verification_code = @code,
                verification_purpose = 'password_change',
                verification_expires_at = NOW() + INTERVAL '15 minutes'
            WHERE user_id = @userId;
            """;

        await using var cmd = new NpgsqlCommand(updateSql, conn);
        cmd.Parameters.AddWithValue("code", code);
        cmd.Parameters.AddWithValue("userId", userId);
        await cmd.ExecuteNonQueryAsync();

        return (code, email, username, null);
    }

    public async Task<bool> ConfirmPasswordChangeAsync(int userId, string code, string newPassword)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();
        var newHash = BCrypt.Net.BCrypt.HashPassword(newPassword);

        const string sql = """
            UPDATE users
            SET password_hash = @newHash,
                verification_code = NULL,
                verification_purpose = NULL,
                verification_expires_at = NULL
            WHERE user_id = @userId
              AND verification_purpose = 'password_change'
              AND verification_code = @code
              AND verification_expires_at > NOW();
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("newHash", newHash);
        cmd.Parameters.AddWithValue("userId", userId);
        cmd.Parameters.AddWithValue("code", code.Trim());

        return await cmd.ExecuteNonQueryAsync() > 0;
    }
    public async Task<int> CleanupUnverifiedUsersAsync(int daysOld = 2)
    {
        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        // Only delete unverified accounts older than N days that have no authored atlas rows
        const string sql = """
            DELETE FROM users u
            WHERE u.is_verified = FALSE
              AND u.role = 'USER'
              AND u.created_at < NOW() - (@days * INTERVAL '1 day')
              AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.submitted_by = u.user_id)
              AND NOT EXISTS (SELECT 1 FROM senses s WHERE s.created_by_user_id = u.user_id)
              AND NOT EXISTS (SELECT 1 FROM entry_reports r WHERE r.user_id = u.user_id)
              AND NOT EXISTS (SELECT 1 FROM entry_votes v WHERE v.user_id = u.user_id);
            """;

        await using var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("days", Math.Max(1, daysOld));
        return await cmd.ExecuteNonQueryAsync();
    }

    public async Task<List<object>> GetAllUsersAsync()
    {
        await CleanupUnverifiedUsersAsync(2);

        await using var conn = await _dbFactory.CreateOpenConnectionAsync();

        const string sql = """
        SELECT user_id, username, email, role, points, is_banned
        FROM users
        WHERE is_verified = TRUE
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
}