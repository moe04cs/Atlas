using Npgsql;

namespace ArabicSlangAtlas.Backend.Data;

public class DbConnectionFactory
{
  private readonly string _connectionString;

  public DbConnectionFactory(IConfiguration configuration)
  {
    _connectionString = configuration.GetConnectionString("DefaultConnection")
        ?? throw new InvalidOperationException("Connection string 'DefaultConnection' is missing in appsettings.json.");
  }

  public async Task<NpgsqlConnection> CreateOpenConnectionAsync()
  {
    var connection = new NpgsqlConnection(_connectionString);
    await connection.OpenAsync();
    return connection;
  }
}