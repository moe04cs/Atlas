using System.Text;
using System.Text.RegularExpressions;
using ArabicSlangAtlas.Backend.Models;
using Npgsql;

namespace ArabicSlangAtlas.Backend.Data;

public class AtlasQueries
{
  private readonly DbConnectionFactory _dbFactory;

  public AtlasQueries(DbConnectionFactory dbFactory)
  {
    _dbFactory = dbFactory;
  }

  // 1. Fetch all active dialects (MACRO -> REGIONAL -> LOCAL) with map coordinates
  public async Task<List<DialectDto>> GetDialectsAsync()
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    const string sql = """
            SELECT dialect_id, parent_dialect_id, code, name_ar, name_en, dialect_level, lat, lng
            FROM dialects
            WHERE is_active = TRUE
            ORDER BY
                CASE dialect_level WHEN 'MACRO' THEN 1 WHEN 'REGIONAL' THEN 2 ELSE 3 END,
                dialect_id ASC;
            """;

    await using var cmd = new NpgsqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();

    var results = new List<DialectDto>();
    while (await reader.ReadAsync())
    {
      results.Add(new DialectDto(
          DialectId: reader.GetInt32(0),
          ParentDialectId: reader.IsDBNull(1) ? null : reader.GetInt32(1),
          Code: reader.GetString(2),
          NameAr: reader.GetString(3),
          NameEn: reader.GetString(4),
          DialectLevel: reader.GetString(5),
          Lat: reader.IsDBNull(6) ? null : reader.GetDouble(6),
          Lng: reader.IsDBNull(7) ? null : reader.GetDouble(7)
      ));
    }

    return results;
  }

  // 2. Search & filter entries using PostgreSQL pg_trgm fuzzy matching + hierarchy roll-up
  public async Task<List<EntryDto>> SearchEntriesAsync(
      string? query, string? dialect, string? tone, string? status, int? limit)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();

    string normalizedQuery = NormalizeArabic(query);
    bool hasQuery = !string.IsNullOrWhiteSpace(normalizedQuery);
    bool hasDialect = !string.IsNullOrWhiteSpace(dialect) && !dialect.Equals("ALL", StringComparison.OrdinalIgnoreCase);
    bool hasTone = !string.IsNullOrWhiteSpace(tone) && !tone.Equals("ALL", StringComparison.OrdinalIgnoreCase);
    string targetStatus = string.IsNullOrWhiteSpace(status) ? "APPROVED" : status.Trim().ToUpperInvariant();
    int safeLimit = Math.Clamp(limit ?? 50000, 1, 50000);

    var sql = new StringBuilder();

    if (hasDialect)
    {
      sql.AppendLine("""
                WITH RECURSIVE target_dialects AS (
                    SELECT dialect_id FROM dialects WHERE UPPER(code) = UPPER(@dialect)
                    UNION ALL
                    SELECT d.dialect_id FROM dialects d
                    INNER JOIN target_dialects td ON d.parent_dialect_id = td.dialect_id
                )
                """);
    }

    sql.AppendLine("""
            SELECT
                e.entry_id,
                s.sense_id,
                e.headword,
                e.normalized_text,
                s.definition_ar,
                s.gloss_en,
                e.tone,
                s.status,
                COALESCE(ARRAY_AGG(DISTINCT d.code ORDER BY d.code) FILTER (WHERE d.code IS NOT NULL), '{}') AS dialect_codes,
                COALESCE(ARRAY_AGG(DISTINCT d.name_ar ORDER BY d.name_ar) FILTER (WHERE d.name_ar IS NOT NULL), '{}') AS dialect_names_ar,
                MAX(ex.example_text) AS example_text,
                MAX(ex.msa_translation) AS msa_translation,
                COALESCE(
                    JSON_AGG(
                        DISTINCT JSONB_BUILD_OBJECT(
                            'dialectCode', d.code,
                            'exampleText', ex.example_text,
                            'msaTranslation', ex.msa_translation
                        )
                    ) FILTER (WHERE ex.example_text IS NOT NULL AND ex.example_text <> ''),
                    '[]'::json
                ) AS examples_json,
                e.created_by
            """);

    sql.AppendLine(hasQuery
        ? "    , similarity(e.normalized_text, @q) AS sim_score"
        : "    , 1.0::real AS sim_score");

    sql.AppendLine("""
            FROM entries e
            INNER JOIN senses s ON s.entry_id = e.entry_id
            LEFT JOIN sense_dialects sd ON sd.sense_id = s.sense_id
            LEFT JOIN dialects d ON d.dialect_id = sd.dialect_id
            LEFT JOIN examples ex ON ex.sense_dialect_id = sd.sense_dialect_id
            WHERE 1 = 1
            """);

    if (targetStatus != "ALL") sql.AppendLine("  AND s.status = @status");
    if (hasDialect) sql.AppendLine("  AND d.dialect_id IN (SELECT dialect_id FROM target_dialects)");
    if (hasTone) sql.AppendLine("  AND e.tone = @tone");
    if (hasQuery)
    {
      sql.AppendLine("  AND (e.normalized_text % @q OR e.normalized_text ILIKE @qLike OR s.definition_ar ILIKE @qLike)");
    }

    sql.AppendLine("""
            GROUP BY e.entry_id, s.sense_id, e.headword, e.normalized_text, s.definition_ar, s.gloss_en, e.tone, s.status, e.created_by
            ORDER BY sim_score DESC, e.entry_id DESC
            LIMIT @limit;
            """);

    await using var cmd = new NpgsqlCommand(sql.ToString(), conn);
    cmd.Parameters.AddWithValue("@status", targetStatus);
    cmd.Parameters.AddWithValue("@limit", safeLimit);

    if (hasDialect) cmd.Parameters.AddWithValue("@dialect", dialect!.Trim());
    if (hasTone) cmd.Parameters.AddWithValue("@tone", tone!.Trim());
    if (hasQuery)
    {
      cmd.Parameters.AddWithValue("@q", normalizedQuery);
      cmd.Parameters.AddWithValue("@qLike", $"%{normalizedQuery}%");
    }

    await using var reader = await cmd.ExecuteReaderAsync();
    var results = new List<EntryDto>();

    while (await reader.ReadAsync())
    {
      results.Add(new EntryDto(
          EntryId: reader.GetInt32(0),
          SenseId: reader.GetInt32(1),
          Headword: reader.GetString(2),
          NormalizedText: reader.GetString(3),
          DefinitionAr: reader.IsDBNull(4) ? null : reader.GetString(4),
          GlossEn: reader.IsDBNull(5) ? null : reader.GetString(5),
          Tone: reader.IsDBNull(6) ? null : reader.GetString(6),
          Status: reader.GetString(7),
          DialectCodes: reader.GetFieldValue<string[]>(8),
          DialectNamesAr: reader.GetFieldValue<string[]>(9),
          ExampleText: reader.IsDBNull(10) ? null : reader.GetString(10),
          MsaTranslation: reader.IsDBNull(11) ? null : reader.GetString(11),
          ExamplesJson: reader.IsDBNull(12) ? "[]" : reader.GetString(12),
          CreatedBy: reader.IsDBNull(13) ? null : reader.GetString(13)
      ));
    }

    return results;
  }

  // 2b. Fetch submissions belonging to a specific user (for "My Submissions")
  public async Task<List<MySubmissionDto>> GetMySubmissionsAsync(int userId)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();

    const string sql = """
        SELECT
            e.entry_id,
            e.headword,
            e.status,
            e.tone,
            MAX(s.definition_ar) AS definition_ar,
            e.created_by
        FROM entries e
        LEFT JOIN senses s ON s.entry_id = e.entry_id
        WHERE e.submitted_by = @userId
        GROUP BY e.entry_id, e.headword, e.status, e.tone, e.created_by
        ORDER BY e.entry_id DESC;
        """;

    var list = new List<MySubmissionDto>();
    await using var cmd = new NpgsqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("userId", userId);

    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      list.Add(new MySubmissionDto(
          EntryId: reader.GetInt32(0),
          Headword: reader.GetString(1),
          Status: reader.GetString(2),
          Tone: reader.IsDBNull(3) ? null : reader.GetString(3),
          DefinitionAr: reader.IsDBNull(4) ? null : reader.GetString(4),
          CreatedBy: reader.IsDBNull(5) ? null : reader.GetString(5)
      ));
    }
    return list;
  }

  public async Task<List<object>> GetEntrySensesAsync(int entryId)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    const string sql = """
        SELECT sense_id, sense_number, definition_ar, gloss_en, status
        FROM senses
        WHERE entry_id = @entryId
        ORDER BY sense_number ASC, sense_id ASC;
        """;
    var list = new List<object>();
    await using var cmd = new NpgsqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("entryId", entryId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      list.Add(new
      {
        senseId = reader.GetInt32(0),
        senseNumber = reader.GetInt32(1),
        definitionAr = reader.IsDBNull(2) ? null : reader.GetString(2),
        glossEn = reader.IsDBNull(3) ? null : reader.GetString(3),
        status = reader.GetString(4)
      });
    }
    return list;
  }

  // 3. Insert a new community slang submission across 3-4 tables in one transaction
  public async Task<(int EntryId, int SenseId)> CreateEntryAsync(CreateEntryRequest req, int? submittedBy = null)
  {
    string headword = req.Headword.Trim();
    string normalized = NormalizeArabic(headword);
    string slug = $"{normalized.Replace(' ', '-')}-{Guid.NewGuid().ToString("N")[..6]}";
    string createdByLabel = string.IsNullOrWhiteSpace(req.CreatedBy) ? "community_user" : req.CreatedBy.Trim();

    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    await using var tx = await conn.BeginTransactionAsync();

    try
    {
      const string entrySql = """
                WITH existing AS (
                    SELECT entry_id FROM entries WHERE normalized_text = @normalized LIMIT 1
                ),
                inserted AS (
                    INSERT INTO entries (slug, headword, normalized_text, entry_type, tone, status, created_by, submitted_by)
                    SELECT @slug, @headword, @normalized, 'WORD', @tone, 'PENDING', @createdBy, @submittedBy
                    WHERE NOT EXISTS (SELECT 1 FROM existing)
                    RETURNING entry_id
                )
                SELECT entry_id FROM inserted
                UNION ALL
                SELECT entry_id FROM existing
                LIMIT 1;
                """;
      await using var entryCmd = new NpgsqlCommand(entrySql, conn, tx);
      entryCmd.Parameters.AddWithValue("@slug", slug);
      entryCmd.Parameters.AddWithValue("@headword", headword);
      entryCmd.Parameters.AddWithValue("@normalized", normalized);
      entryCmd.Parameters.AddWithValue("@tone", (object?)req.Tone?.Trim() ?? DBNull.Value);
      entryCmd.Parameters.AddWithValue("@createdBy", createdByLabel);
      entryCmd.Parameters.AddWithValue("@submittedBy", submittedBy.HasValue ? submittedBy.Value : DBNull.Value);
      int entryId = Convert.ToInt32(await entryCmd.ExecuteScalarAsync());

      if (submittedBy.HasValue)
      {
        const string setSubmitterSql = """
            UPDATE entries
            SET submitted_by = @submittedBy
            WHERE entry_id = @entryId
              AND submitted_by IS NULL;
            """;
        await using var subCmd = new NpgsqlCommand(setSubmitterSql, conn, tx);
        subCmd.Parameters.AddWithValue("@submittedBy", submittedBy.Value);
        subCmd.Parameters.AddWithValue("@entryId", entryId);
        await subCmd.ExecuteNonQueryAsync();
      }

      string normalizedDef = NormalizeArabic(req.DefinitionAr);
      string normalizedGlossEn = (req.GlossEn ?? string.Empty).Trim().ToLowerInvariant();

      const string findSenseSql = """
          SELECT sense_id
          FROM senses
          WHERE entry_id = @entryId
            AND (
                translate(
                    regexp_replace(lower(trim(regexp_replace(COALESCE(definition_ar, ''), '[ً-ٰٟـ]', '', 'g'))), '\s+', ' ', 'g'),
                    'أإآىة',
                    'ااايه'
                ) = @normDef
                OR (
                    @normEn <> ''
                    AND lower(trim(COALESCE(gloss_en, ''))) = @normEn
                )
            )
          ORDER BY sense_number ASC, sense_id ASC
          LIMIT 1;
          """;

      int senseId;
      await using (var findSenseCmd = new NpgsqlCommand(findSenseSql, conn, tx))
      {
        findSenseCmd.Parameters.AddWithValue("@entryId", entryId);
        findSenseCmd.Parameters.AddWithValue("@normDef", normalizedDef);
        findSenseCmd.Parameters.AddWithValue("@normEn", normalizedGlossEn);
        var existingSense = await findSenseCmd.ExecuteScalarAsync();

        if (existingSense is int existingId)
        {
          senseId = existingId;
        }
        else
        {
          const string senseSql = """
              INSERT INTO senses (entry_id, sense_number, definition_ar, gloss_en, status, created_by)
              VALUES (
                  @entryId,
                  COALESCE((SELECT MAX(sense_number) + 1 FROM senses WHERE entry_id = @entryId), 1),
                  @definitionAr,
                  @glossEn,
                  'PENDING',
                  @createdBy
              )
              RETURNING sense_id;
              """;
          await using var senseCmd = new NpgsqlCommand(senseSql, conn, tx);
          senseCmd.Parameters.AddWithValue("@entryId", entryId);
          senseCmd.Parameters.AddWithValue("@definitionAr", req.DefinitionAr.Trim());
          senseCmd.Parameters.AddWithValue("@glossEn", (object?)req.GlossEn?.Trim() ?? DBNull.Value);
          senseCmd.Parameters.AddWithValue("@createdBy", createdByLabel);
          senseId = Convert.ToInt32(await senseCmd.ExecuteScalarAsync());
        }
      }

      var targetDialectIds = (req.DialectIds != null && req.DialectIds.Count > 0)
          ? req.DialectIds.Distinct().ToList()
          : new List<int> { req.DialectId };

      int primarySdId = 0;
      for (int i = 0; i < targetDialectIds.Count; i++)
      {
        const string findSdSql = """
            SELECT sense_dialect_id
            FROM sense_dialects
            WHERE sense_id = @senseId AND dialect_id = @dialectId
            ORDER BY sense_dialect_id ASC
            LIMIT 1;
            """;
        int sdId;
        await using (var findSdCmd = new NpgsqlCommand(findSdSql, conn, tx))
        {
          findSdCmd.Parameters.AddWithValue("@senseId", senseId);
          findSdCmd.Parameters.AddWithValue("@dialectId", targetDialectIds[i]);
          var existingSd = await findSdCmd.ExecuteScalarAsync();

          if (existingSd is int existingSdId)
          {
            sdId = existingSdId;
          }
          else
          {
            const string sdSql = """
                INSERT INTO sense_dialects (sense_id, dialect_id, is_primary, status, created_by)
                VALUES (@senseId, @dialectId, @isPrimary, 'PENDING', @createdBy)
                RETURNING sense_dialect_id;
                """;
            await using var sdCmd = new NpgsqlCommand(sdSql, conn, tx);
            sdCmd.Parameters.AddWithValue("@senseId", senseId);
            sdCmd.Parameters.AddWithValue("@dialectId", targetDialectIds[i]);
            sdCmd.Parameters.AddWithValue("@isPrimary", i == 0);
            sdCmd.Parameters.AddWithValue("@createdBy", createdByLabel);
            sdId = Convert.ToInt32(await sdCmd.ExecuteScalarAsync());
          }
        }

        if (i == 0) primarySdId = sdId;
      }

      if (primarySdId > 0 && !string.IsNullOrWhiteSpace(req.ExampleText))
      {
        const string exSql = """
            INSERT INTO examples (sense_dialect_id, example_text, msa_translation, status, created_by)
            SELECT @sdId, @exText, @msa, 'PENDING', @createdBy
            WHERE NOT EXISTS (
                SELECT 1
                FROM examples ex
                INNER JOIN sense_dialects sd ON sd.sense_dialect_id = ex.sense_dialect_id
                WHERE sd.sense_id = @senseId
                  AND trim(ex.example_text) = trim(@exText)
            );
            """;
        await using var exCmd = new NpgsqlCommand(exSql, conn, tx);
        exCmd.Parameters.AddWithValue("@sdId", primarySdId);
        exCmd.Parameters.AddWithValue("@senseId", senseId);
        exCmd.Parameters.AddWithValue("@exText", req.ExampleText.Trim());
        exCmd.Parameters.AddWithValue("@msa", (object?)req.MsaTranslation?.Trim() ?? DBNull.Value);
        exCmd.Parameters.AddWithValue("@createdBy", createdByLabel);
        await exCmd.ExecuteNonQueryAsync();
      }

      await tx.CommitAsync();
      return (entryId, senseId);
    }
    catch
    {
      await tx.RollbackAsync();
      throw;
    }
  }

  private static string NormalizeArabic(string? input)
  {
    if (string.IsNullOrWhiteSpace(input)) return string.Empty;

    string text = Regex.Replace(input.Trim(), @"[\u064B-\u065F\u0670\u0640]", "");
    text = text
        .Replace('أ', 'ا')
        .Replace('إ', 'ا')
        .Replace('آ', 'ا')
        .Replace('ى', 'ي')
        .Replace('ة', 'ه');

    return Regex.Replace(text, @"\s+", " ");
  }

  public async Task<List<object>> GetPendingEntriesAsync()
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();

    const string sql = """
        SELECT
            e.entry_id,
            e.headword,
            e.status,
            u.username,
            e.submitted_by,
            e.tone,
            COALESCE(MAX(s.definition_ar) FILTER (WHERE s.status = 'PENDING'), MAX(s.definition_ar)) AS definition_ar,
            COALESCE(MAX(s.gloss_en) FILTER (WHERE s.status = 'PENDING'), MAX(s.gloss_en)) AS gloss_en,
            MAX(d.code) AS dialect_code,
            MAX(d.name_ar) AS dialect_name_ar,
            MAX(ex.example_text) AS example_text,
            MAX(ex.msa_translation) AS msa_translation,
            e.created_by
        FROM entries e
        LEFT JOIN users u ON u.user_id = e.submitted_by
        LEFT JOIN senses s ON s.entry_id = e.entry_id
        LEFT JOIN sense_dialects sd ON sd.sense_id = s.sense_id
        LEFT JOIN dialects d ON d.dialect_id = sd.dialect_id
        LEFT JOIN examples ex ON ex.sense_dialect_id = sd.sense_dialect_id
        WHERE e.status = 'PENDING' OR s.status = 'PENDING' OR sd.status = 'PENDING' OR ex.status = 'PENDING'
        GROUP BY e.entry_id, e.headword, e.status, u.username, e.submitted_by, e.tone, e.created_by
        ORDER BY e.entry_id DESC;
        """;

    var list = new List<object>();
    await using var cmd = new NpgsqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      list.Add(new
      {
        entryId = reader.GetInt32(0),
        headword = reader.GetString(1),
        status = reader.GetString(2),
        submittedByUsername = reader.IsDBNull(3) ? null : reader.GetString(3),
        submittedById = reader.IsDBNull(4) ? (int?)null : reader.GetInt32(4),
        tone = reader.IsDBNull(5) ? null : reader.GetString(5),
        definitionAr = reader.IsDBNull(6) ? null : reader.GetString(6),
        glossEn = reader.IsDBNull(7) ? null : reader.GetString(7),
        dialectCode = reader.IsDBNull(8) ? null : reader.GetString(8),
        dialectNameAr = reader.IsDBNull(9) ? null : reader.GetString(9),
        exampleText = reader.IsDBNull(10) ? null : reader.GetString(10),
        msaTranslation = reader.IsDBNull(11) ? null : reader.GetString(11),
        createdBy = reader.IsDBNull(12) ? null : reader.GetString(12)
      });
    }
    return list;
  }

  public async Task<int?> UpdateEntryStatusAsync(int entryId, string newStatus)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    await using var tx = await conn.BeginTransactionAsync();

    try
    {
      const string entrySql = """
            UPDATE entries
            SET status = CASE
                WHEN @status = 'APPROVED' THEN 'APPROVED'
                ELSE status
            END
            WHERE entry_id = @entryId
            RETURNING submitted_by;
            """;
      await using var entryCmd = new NpgsqlCommand(entrySql, conn, tx);
      entryCmd.Parameters.AddWithValue("entryId", entryId);
      entryCmd.Parameters.AddWithValue("status", newStatus);
      var result = await entryCmd.ExecuteScalarAsync();

      const string senseSql = """
            UPDATE senses
            SET status = @status
            WHERE entry_id = @entryId
              AND status = 'PENDING';
            """;
      await using var senseCmd = new NpgsqlCommand(senseSql, conn, tx);
      senseCmd.Parameters.AddWithValue("entryId", entryId);
      senseCmd.Parameters.AddWithValue("status", newStatus);
      await senseCmd.ExecuteNonQueryAsync();

      const string sdSql = """
            UPDATE sense_dialects sd
            SET status = @status
            FROM senses s
            WHERE sd.sense_id = s.sense_id
              AND s.entry_id = @entryId
              AND sd.status = 'PENDING';
            """;
      await using var sdCmd = new NpgsqlCommand(sdSql, conn, tx);
      sdCmd.Parameters.AddWithValue("entryId", entryId);
      sdCmd.Parameters.AddWithValue("status", newStatus);
      await sdCmd.ExecuteNonQueryAsync();

      const string exSql = """
            UPDATE examples ex
            SET status = @status
            FROM sense_dialects sd
            INNER JOIN senses s ON s.sense_id = sd.sense_id
            WHERE ex.sense_dialect_id = sd.sense_dialect_id
              AND s.entry_id = @entryId
              AND ex.status = 'PENDING';
            """;
      await using var exCmd = new NpgsqlCommand(exSql, conn, tx);
      exCmd.Parameters.AddWithValue("entryId", entryId);
      exCmd.Parameters.AddWithValue("status", newStatus);
      await exCmd.ExecuteNonQueryAsync();

      if (newStatus == "REJECTED")
      {
        const string rejSql = """
            UPDATE entries SET status = 'REJECTED'
            WHERE entry_id = @entryId
              AND NOT EXISTS (SELECT 1 FROM senses WHERE entry_id = @entryId AND status = 'APPROVED');
            """;
        await using var rejCmd = new NpgsqlCommand(rejSql, conn, tx);
        rejCmd.Parameters.AddWithValue("entryId", entryId);
        await rejCmd.ExecuteNonQueryAsync();
      }

      await tx.CommitAsync();
      return result is int uid ? uid : null;
    }
    catch
    {
      await tx.RollbackAsync();
      throw;
    }
  }

  public async Task<bool> UpdateEntryAsync(int entryId, UpdateEntryRequest req)
  {
    string headword = req.Headword.Trim();
    string normalized = NormalizeArabic(headword);

    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    await using var tx = await conn.BeginTransactionAsync();

    try
    {
      const string entrySql = """
          UPDATE entries
          SET headword = @headword,
              normalized_text = @normalized,
              tone = @tone
          WHERE entry_id = @entryId;
          """;
      int updated;
      await using (var cmd = new NpgsqlCommand(entrySql, conn, tx))
      {
        cmd.Parameters.AddWithValue("entryId", entryId);
        cmd.Parameters.AddWithValue("headword", headword);
        cmd.Parameters.AddWithValue("normalized", normalized);
        cmd.Parameters.AddWithValue("tone", (object?)req.Tone?.Trim() ?? DBNull.Value);
        updated = await cmd.ExecuteNonQueryAsync();
      }

      if (updated == 0)
      {
        await tx.RollbackAsync();
        return false;
      }

      const string senseSql = """
          UPDATE senses
          SET definition_ar = @defAr,
              gloss_en = @glossEn
          WHERE sense_id = (
              SELECT sense_id FROM senses
              WHERE entry_id = @entryId
              ORDER BY
                  CASE WHEN status = 'PENDING' THEN 0 ELSE 1 END,
                  sense_number ASC,
                  sense_id ASC
              LIMIT 1
          )
          RETURNING sense_id;
          """;
      object? senseObj;
      await using (var cmd = new NpgsqlCommand(senseSql, conn, tx))
      {
        cmd.Parameters.AddWithValue("entryId", entryId);
        cmd.Parameters.AddWithValue("defAr", req.DefinitionAr.Trim());
        cmd.Parameters.AddWithValue("glossEn", (object?)req.GlossEn?.Trim() ?? DBNull.Value);
        senseObj = await cmd.ExecuteScalarAsync();
      }

      if (senseObj is int senseId && !string.IsNullOrWhiteSpace(req.ExampleText))
      {
        const string updateExSql = """
            UPDATE examples
            SET example_text = @exText,
                msa_translation = @msa
            WHERE example_id = (
                SELECT ex.example_id
                FROM examples ex
                INNER JOIN sense_dialects sd ON sd.sense_dialect_id = ex.sense_dialect_id
                WHERE sd.sense_id = @senseId
                ORDER BY ex.example_id ASC
                LIMIT 1
            );
            """;
        int exUpdated;
        await using (var cmd = new NpgsqlCommand(updateExSql, conn, tx))
        {
          cmd.Parameters.AddWithValue("senseId", senseId);
          cmd.Parameters.AddWithValue("exText", req.ExampleText.Trim());
          cmd.Parameters.AddWithValue("msa", (object?)req.MsaTranslation?.Trim() ?? DBNull.Value);
          exUpdated = await cmd.ExecuteNonQueryAsync();
        }

        if (exUpdated == 0)
        {
          const string insertExSql = """
              INSERT INTO examples (sense_dialect_id, example_text, msa_translation, status, created_by)
              SELECT sense_dialect_id, @exText, @msa, status, 'moderator_edit'
              FROM sense_dialects
              WHERE sense_id = @senseId
              ORDER BY is_primary DESC, sense_dialect_id ASC
              LIMIT 1;
              """;
          await using var cmd = new NpgsqlCommand(insertExSql, conn, tx);
          cmd.Parameters.AddWithValue("senseId", senseId);
          cmd.Parameters.AddWithValue("exText", req.ExampleText.Trim());
          cmd.Parameters.AddWithValue("msa", (object?)req.MsaTranslation?.Trim() ?? DBNull.Value);
          await cmd.ExecuteNonQueryAsync();
        }
      }

      if (senseObj is int targetSenseId && req.DialectCodes != null && req.DialectCodes.Count > 0)
      {
        var distinctCodes = req.DialectCodes
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Select(c => c.Trim().ToUpperInvariant())
            .Distinct()
            .ToArray();

        const string delSdSql = """
            DELETE FROM sense_dialects sd
            USING dialects d
            WHERE sd.sense_id = @senseId
              AND sd.dialect_id = d.dialect_id
              AND NOT (UPPER(d.code) = ANY(@codes))
              AND NOT EXISTS (
                  SELECT 1 FROM examples ex WHERE ex.sense_dialect_id = sd.sense_dialect_id
              );
            """;
        await using (var delCmd = new NpgsqlCommand(delSdSql, conn, tx))
        {
          delCmd.Parameters.AddWithValue("senseId", targetSenseId);
          delCmd.Parameters.AddWithValue("codes", distinctCodes);
          await delCmd.ExecuteNonQueryAsync();
        }

        const string insSdSql = """
            INSERT INTO sense_dialects (sense_id, dialect_id, is_primary, status, created_by)
            SELECT @senseId, d.dialect_id, @isPrimary, 'APPROVED', 'admin_edit'
            FROM dialects d
            WHERE UPPER(d.code) = UPPER(@code)
              AND NOT EXISTS (
                  SELECT 1 FROM sense_dialects sd
                  WHERE sd.sense_id = @senseId AND sd.dialect_id = d.dialect_id
              )
            LIMIT 1;
            """;

        for (int i = 0; i < distinctCodes.Length; i++)
        {
          await using var insCmd = new NpgsqlCommand(insSdSql, conn, tx);
          insCmd.Parameters.AddWithValue("senseId", targetSenseId);
          insCmd.Parameters.AddWithValue("code", distinctCodes[i]);
          insCmd.Parameters.AddWithValue("isPrimary", i == 0);
          await insCmd.ExecuteNonQueryAsync();
        }
      }

      await tx.CommitAsync();
      return true;
    }
    catch
    {
      await tx.RollbackAsync();
      throw;
    }
  }

  public async Task<(int Upvotes, int Downvotes, int MyVote)> VoteEntryAsync(int entryId, int userId, int vote)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();

    if (vote == 0)
    {
      const string delSql = "DELETE FROM entry_votes WHERE entry_id = @entryId AND user_id = @userId;";
      await using var delCmd = new NpgsqlCommand(delSql, conn);
      delCmd.Parameters.AddWithValue("entryId", entryId);
      delCmd.Parameters.AddWithValue("userId", userId);
      await delCmd.ExecuteNonQueryAsync();
    }
    else
    {
      const string upsertSql = """
            INSERT INTO entry_votes (entry_id, user_id, vote)
            VALUES (@entryId, @userId, @vote)
            ON CONFLICT (entry_id, user_id)
            DO UPDATE SET vote = EXCLUDED.vote, created_at = NOW();
            """;
      await using var upCmd = new NpgsqlCommand(upsertSql, conn);
      upCmd.Parameters.AddWithValue("entryId", entryId);
      upCmd.Parameters.AddWithValue("userId", userId);
      upCmd.Parameters.AddWithValue("vote", (short)vote);
      await upCmd.ExecuteNonQueryAsync();
    }

    const string countSql = """
        SELECT
            COALESCE(SUM(CASE WHEN vote = 1 THEN 1 ELSE 0 END), 0)::int AS upvotes,
            COALESCE(SUM(CASE WHEN vote = -1 THEN 1 ELSE 0 END), 0)::int AS downvotes,
            COALESCE(MAX(CASE WHEN user_id = @userId THEN vote ELSE NULL END), 0)::int AS my_vote
        FROM entry_votes
        WHERE entry_id = @entryId;
        """;
    await using var countCmd = new NpgsqlCommand(countSql, conn);
    countCmd.Parameters.AddWithValue("entryId", entryId);
    countCmd.Parameters.AddWithValue("userId", userId);

    await using var reader = await countCmd.ExecuteReaderAsync();
    if (await reader.ReadAsync())
    {
      return (reader.GetInt32(0), reader.GetInt32(1), reader.GetInt32(2));
    }
    return (0, 0, 0);
  }

  public async Task<int> CreateReportAsync(int entryId, int userId, string reason)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();

    const string sql = """
        INSERT INTO entry_reports (entry_id, user_id, reason)
        VALUES (@entryId, @userId, @reason)
        RETURNING report_id;
        """;
    await using var cmd = new NpgsqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("entryId", entryId);
    cmd.Parameters.AddWithValue("userId", userId);
    cmd.Parameters.AddWithValue("reason", reason.Trim());

    return Convert.ToInt32(await cmd.ExecuteScalarAsync());
  }

  public async Task<List<object>> GetOpenReportsAsync()
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();

    const string sql = """
        SELECT r.report_id, r.entry_id, e.headword, r.reason, u.username, r.status, r.created_at
        FROM entry_reports r
        INNER JOIN entries e ON e.entry_id = r.entry_id
        LEFT JOIN users u ON u.user_id = r.user_id
        WHERE r.status = 'OPEN'
        ORDER BY r.created_at DESC;
        """;

    var list = new List<object>();
    await using var cmd = new NpgsqlCommand(sql, conn);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
      list.Add(new
      {
        reportId = reader.GetInt32(0),
        entryId = reader.GetInt32(1),
        headword = reader.GetString(2),
        reason = reader.GetString(3),
        reportedBy = reader.IsDBNull(4) ? "مستخدم" : reader.GetString(4),
        status = reader.GetString(5),
        createdAt = reader.GetDateTime(6)
      });
    }
    return list;
  }

  public async Task<bool> UpdateReportStatusAsync(int reportId, string status)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();

    const string sql = "UPDATE entry_reports SET status = @status WHERE report_id = @reportId;";
    await using var cmd = new NpgsqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("reportId", reportId);
    cmd.Parameters.AddWithValue("status", status);
    return await cmd.ExecuteNonQueryAsync() > 0;
  }

  public async Task<bool> DeleteEntryAsync(int entryId)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    await using var tx = await conn.BeginTransactionAsync();

    try
    {
      const string exSql = """
          DELETE FROM examples ex
          USING sense_dialects sd, senses s
          WHERE ex.sense_dialect_id = sd.sense_dialect_id
            AND sd.sense_id = s.sense_id
            AND s.entry_id = @entryId;
          """;
      await using (var cmd = new NpgsqlCommand(exSql, conn, tx))
      {
        cmd.Parameters.AddWithValue("entryId", entryId);
        await cmd.ExecuteNonQueryAsync();
      }

      const string sdSql = """
          DELETE FROM sense_dialects sd
          USING senses s
          WHERE sd.sense_id = s.sense_id
            AND s.entry_id = @entryId;
          """;
      await using (var cmd = new NpgsqlCommand(sdSql, conn, tx))
      {
        cmd.Parameters.AddWithValue("entryId", entryId);
        await cmd.ExecuteNonQueryAsync();
      }

      foreach (var table in new[] { "senses", "entry_votes", "entry_reports" })
      {
        await using var cmd = new NpgsqlCommand($"DELETE FROM {table} WHERE entry_id = @entryId;", conn, tx);
        cmd.Parameters.AddWithValue("entryId", entryId);
        await cmd.ExecuteNonQueryAsync();
      }

      int deleted;
      await using (var cmd = new NpgsqlCommand("DELETE FROM entries WHERE entry_id = @entryId;", conn, tx))
      {
        cmd.Parameters.AddWithValue("entryId", entryId);
        deleted = await cmd.ExecuteNonQueryAsync();
      }

      await tx.CommitAsync();
      return deleted > 0;
    }
    catch
    {
      await tx.RollbackAsync();
      throw;
    }
  }

  public async Task<bool> AddExampleAsync(int entryId, AddExampleRequest req)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    await using var tx = await conn.BeginTransactionAsync();

    // 1. Get the entry's primary sense
    const string getSenseSql = """
        SELECT sense_id FROM senses
        WHERE entry_id = @entryId
        ORDER BY sense_number ASC, sense_id ASC
        LIMIT 1;
        """;
    int? senseId;
    await using (var cmd = new NpgsqlCommand(getSenseSql, conn, tx))
    {
      cmd.Parameters.AddWithValue("entryId", entryId);
      var res = await cmd.ExecuteScalarAsync();
      senseId = res is int i ? i : (int?)null;
    }
    if (senseId is null) return false;

    // 2. Resolve dialect_id from code (e.g. "JO", "LB", "EG")
    const string getDialectSql = """
        SELECT dialect_id FROM dialects
        WHERE UPPER(code) = UPPER(@code)
        LIMIT 1;
        """;
    int? dialectId;
    await using (var cmd = new NpgsqlCommand(getDialectSql, conn, tx))
    {
      cmd.Parameters.AddWithValue("code", req.DialectCode.Trim());
      var res = await cmd.ExecuteScalarAsync();
      dialectId = res is int i ? i : (int?)null;
    }
    if (dialectId is null) return false;

    // 3. Ensure sense_dialects link exists and get its ID
    const string findSdSql = """
        SELECT sense_dialect_id FROM sense_dialects
        WHERE sense_id = @senseId AND dialect_id = @dialectId
        LIMIT 1;
        """;
    int? senseDialectId;
    await using (var cmd = new NpgsqlCommand(findSdSql, conn, tx))
    {
      cmd.Parameters.AddWithValue("senseId", senseId.Value);
      cmd.Parameters.AddWithValue("dialectId", dialectId.Value);
      var res = await cmd.ExecuteScalarAsync();
      senseDialectId = res is int i ? i : (int?)null;
    }

    if (senseDialectId is null)
    {
      const string insertSdSql = """
            INSERT INTO sense_dialects (sense_id, dialect_id, status)
            VALUES (@senseId, @dialectId, 'APPROVED')
            RETURNING sense_dialect_id;
            """;
      await using var cmd = new NpgsqlCommand(insertSdSql, conn, tx);
      cmd.Parameters.AddWithValue("senseId", senseId.Value);
      cmd.Parameters.AddWithValue("dialectId", dialectId.Value);
      senseDialectId = (int)(await cmd.ExecuteScalarAsync())!;
    }

    // 4. Insert the new example row (never overwrites existing ones)
    const string insertExSql = """
        INSERT INTO examples (sense_dialect_id, example_text, msa_translation, status)
        VALUES (@sdId, @exText, @msa, 'APPROVED');
        """;
    await using (var cmd = new NpgsqlCommand(insertExSql, conn, tx))
    {
      cmd.Parameters.AddWithValue("sdId", senseDialectId.Value);
      cmd.Parameters.AddWithValue("exText", req.ExampleText.Trim());
      cmd.Parameters.AddWithValue("msa", string.IsNullOrWhiteSpace(req.MsaTranslation) ? DBNull.Value : req.MsaTranslation.Trim());
      await cmd.ExecuteNonQueryAsync();
    }

    await tx.CommitAsync();
    return true;
  }

  public async Task<int?> AddSenseAsync(int entryId, AddSenseRequest req, string createdBy = "moderator_add")
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    await using var tx = await conn.BeginTransactionAsync();

    // Verify entry exists
    const string checkEntry = "SELECT 1 FROM entries WHERE entry_id = @entryId;";
    await using (var cmd = new NpgsqlCommand(checkEntry, conn, tx))
    {
      cmd.Parameters.AddWithValue("entryId", entryId);
      if (await cmd.ExecuteScalarAsync() is null) return null;
    }

    // Next sense_number
    const string insertSense = """
        INSERT INTO senses (entry_id, sense_number, definition_ar, gloss_en, status, created_by)
        VALUES (
            @entryId,
            COALESCE((SELECT MAX(sense_number) + 1 FROM senses WHERE entry_id = @entryId), 1),
            @definitionAr,
            @glossEn,
            'APPROVED',
            @createdBy
        )
        RETURNING sense_id;
        """;

    int senseId;
    await using (var cmd = new NpgsqlCommand(insertSense, conn, tx))
    {
      cmd.Parameters.AddWithValue("entryId", entryId);
      cmd.Parameters.AddWithValue("definitionAr", req.DefinitionAr.Trim());
      cmd.Parameters.AddWithValue("glossEn", string.IsNullOrWhiteSpace(req.GlossEn) ? DBNull.Value : req.GlossEn.Trim());
      cmd.Parameters.AddWithValue("createdBy", createdBy);
      senseId = Convert.ToInt32(await cmd.ExecuteScalarAsync());
    }

    // Optional dialect + example attached to the new sense
    if (!string.IsNullOrWhiteSpace(req.DialectCode))
    {
      const string findDialect = "SELECT dialect_id FROM dialects WHERE UPPER(code) = UPPER(@code) LIMIT 1;";
      int? dialectId;
      await using (var cmd = new NpgsqlCommand(findDialect, conn, tx))
      {
        cmd.Parameters.AddWithValue("code", req.DialectCode.Trim());
        var res = await cmd.ExecuteScalarAsync();
        dialectId = res is int d ? d : null;
      }

      if (dialectId.HasValue)
      {
        const string insertSd = """
            INSERT INTO sense_dialects (sense_id, dialect_id, is_primary, status, created_by)
            VALUES (@senseId, @dialectId, TRUE, 'APPROVED', @createdBy)
            RETURNING sense_dialect_id;
            """;
        int sdId;
        await using (var cmd = new NpgsqlCommand(insertSd, conn, tx))
        {
          cmd.Parameters.AddWithValue("senseId", senseId);
          cmd.Parameters.AddWithValue("dialectId", dialectId.Value);
          cmd.Parameters.AddWithValue("createdBy", createdBy);
          sdId = Convert.ToInt32(await cmd.ExecuteScalarAsync());
        }

        if (!string.IsNullOrWhiteSpace(req.ExampleText))
        {
          const string insertEx = """
              INSERT INTO examples (sense_dialect_id, example_text, msa_translation, status, created_by)
              VALUES (@sdId, @exText, @msa, 'APPROVED', @createdBy);
              """;
          await using var cmd = new NpgsqlCommand(insertEx, conn, tx);
          cmd.Parameters.AddWithValue("sdId", sdId);
          cmd.Parameters.AddWithValue("exText", req.ExampleText.Trim());
          cmd.Parameters.AddWithValue("msa", string.IsNullOrWhiteSpace(req.MsaTranslation) ? DBNull.Value : req.MsaTranslation.Trim());
          cmd.Parameters.AddWithValue("createdBy", createdBy);
          await cmd.ExecuteNonQueryAsync();
        }
      }
    }

    await tx.CommitAsync();
    return senseId;
  }
  public async Task<bool> DeleteSenseAsync(int senseId)
  {
    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    await using var tx = await conn.BeginTransactionAsync();

    const string delExamples = """
        DELETE FROM examples
        WHERE sense_dialect_id IN (
            SELECT sense_dialect_id FROM sense_dialects WHERE sense_id = @senseId
        );
        """;
    await using (var cmd = new NpgsqlCommand(delExamples, conn, tx))
    {
      cmd.Parameters.AddWithValue("senseId", senseId);
      await cmd.ExecuteNonQueryAsync();
    }

    const string delSenseDialects = "DELETE FROM sense_dialects WHERE sense_id = @senseId;";
    await using (var cmd = new NpgsqlCommand(delSenseDialects, conn, tx))
    {
      cmd.Parameters.AddWithValue("senseId", senseId);
      await cmd.ExecuteNonQueryAsync();
    }

    const string delSense = "DELETE FROM senses WHERE sense_id = @senseId;";
    int affected;
    await using (var cmd = new NpgsqlCommand(delSense, conn, tx))
    {
      cmd.Parameters.AddWithValue("senseId", senseId);
      affected = await cmd.ExecuteNonQueryAsync();
    }

    await tx.CommitAsync();
    return affected > 0;
  }

  public async Task<bool> MergeEntriesAsync(int sourceEntryId, int targetEntryId)
  {
    if (sourceEntryId == targetEntryId) return false;

    await using var conn = await _dbFactory.CreateOpenConnectionAsync();
    await using var tx = await conn.BeginTransactionAsync();

    const string moveSenses = "UPDATE senses SET entry_id = @targetId WHERE entry_id = @sourceId;";
    await using (var cmd = new NpgsqlCommand(moveSenses, conn, tx))
    {
      cmd.Parameters.AddWithValue("sourceId", sourceEntryId);
      cmd.Parameters.AddWithValue("targetId", targetEntryId);
      await cmd.ExecuteNonQueryAsync();
    }

    const string moveReports = "UPDATE entry_reports SET entry_id = @targetId WHERE entry_id = @sourceId;";
    await using (var cmd = new NpgsqlCommand(moveReports, conn, tx))
    {
      cmd.Parameters.AddWithValue("sourceId", sourceEntryId);
      cmd.Parameters.AddWithValue("targetId", targetEntryId);
      await cmd.ExecuteNonQueryAsync();
    }

    const string moveVotes = """
        INSERT INTO entry_votes (entry_id, user_id, vote, created_at)
        SELECT @targetId, user_id, vote, created_at
        FROM entry_votes
        WHERE entry_id = @sourceId
        ON CONFLICT (entry_id, user_id) DO NOTHING;
        """;
    await using (var cmd = new NpgsqlCommand(moveVotes, conn, tx))
    {
      cmd.Parameters.AddWithValue("sourceId", sourceEntryId);
      cmd.Parameters.AddWithValue("targetId", targetEntryId);
      await cmd.ExecuteNonQueryAsync();
    }

    const string delSourceVotes = "DELETE FROM entry_votes WHERE entry_id = @sourceId;";
    await using (var cmd = new NpgsqlCommand(delSourceVotes, conn, tx))
    {
      cmd.Parameters.AddWithValue("sourceId", sourceEntryId);
      await cmd.ExecuteNonQueryAsync();
    }

    const string delEntry = "DELETE FROM entries WHERE entry_id = @sourceId;";
    int affected;
    await using (var cmd = new NpgsqlCommand(delEntry, conn, tx))
    {
      cmd.Parameters.AddWithValue("sourceId", sourceEntryId);
      affected = await cmd.ExecuteNonQueryAsync();
    }

    await tx.CommitAsync();
    return affected > 0;
  }
}