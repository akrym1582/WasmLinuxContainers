using Microsoft.EntityFrameworkCore;
public class Store(DbContextOptions<Store> options) : DbContext(options)
{
    public DbSet<Entry> Rows => Set<Entry>();
}
public class Entry
{
    public int Id { get; set; }
    public string Value { get; set; }
}
