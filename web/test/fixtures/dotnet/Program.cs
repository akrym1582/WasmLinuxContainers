using Microsoft.EntityFrameworkCore;
using Npgsql;

// Only for the disposable internal test cluster.
var host = Environment.GetEnvironmentVariable("PGHOST") ?? throw new Exception("Missing test host");
var connection = new NpgsqlConnectionStringBuilder { Host = host, Database = "postgres", Username = "postgres", Pooling = false, SslMode = SslMode.Disable };
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddDbContext<Store>(o => o.UseNpgsql(connection.ConnectionString));
var app = builder.Build();
app.MapGet("/api/sql", async () => {
    await using var db = new NpgsqlConnection(connection.ConnectionString);
    await db.OpenAsync();
    return await new NpgsqlCommand("SELECT 1", db).ExecuteScalarAsync();
});
app.MapPost("/api", async (Store store, HttpRequest request) => {
    var value = await new StreamReader(request.Body).ReadToEndAsync();
    await store.Database.ExecuteSqlRawAsync("CREATE TABLE IF NOT EXISTS \"Rows\" (\"Id\" serial PRIMARY KEY, \"Value\" text)");
    var row = new Entry { Value = value };
    store.Rows.Add(row);
    await store.SaveChangesAsync();
    return row;
});
app.MapPut("/api/{id:int}", async (int id, Store store, HttpRequest request) => {
    var row = await store.Rows.FindAsync(id);
    row.Value = await new StreamReader(request.Body).ReadToEndAsync();
    await store.SaveChangesAsync();
    return row;
});
app.MapGet("/api", (Store store) => store.Rows.OrderByDescending(r => r.Id).FirstAsync());
app.Run();
