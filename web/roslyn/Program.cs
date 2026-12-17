using System.Runtime.InteropServices.JavaScript;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
[assembly: System.Runtime.Versioning.SupportedOSPlatform("browser")]

public static partial class Members
{
    public static void Main() { }

    sealed record Project(CSharpCompilation Original, int[] Dependencies);
    static readonly List<Project> projects = new();
    static readonly UTF8Encoding utf8 = new(false, true);

    static SyntaxTree Parse(string text, string path, CSharpParseOptions options) =>
        CSharpSyntaxTree.ParseText(text.TrimStart('\uFEFF'), options, path);

    [JSExport]
    public static void Start(string manifest, byte[] bytes)
    {
        using var json = JsonDocument.Parse(manifest);
        using var reader = new BinaryReader(new MemoryStream(bytes));
        byte[] Next(int limit)
        {
            int n = reader.ReadInt32();
            if (n < 0 || n > limit || reader.BaseStream.Length - reader.BaseStream.Position < n)
                throw new InvalidDataException();
            return reader.ReadBytes(n);
        }
        int count = json.RootElement.GetProperty("count").GetInt32();
        if (count is < 1 or > 512 || projects.Count != 0) throw new InvalidDataException();
        var refs = Enumerable.Range(0, count)
            .Select(_ => MetadataReference.CreateFromImage(Next(8388608))).ToArray();
        foreach (var p in json.RootElement.GetProperty("projects").EnumerateArray())
        {
            var options = new CSharpParseOptions(LanguageVersion.CSharp14,
                preprocessorSymbols: p.GetProperty("defines").GetString()!.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
            var files = p.GetProperty("sources").EnumerateArray().Select(s =>
                Parse(utf8.GetString(Next(1048576)), s.GetString()!, options)).ToArray();
            int[] Indices(string key) => p.GetProperty(key).EnumerateArray().Select(i => i.GetInt32()).ToArray();
            var compilation = CSharpCompilation.Create(p.GetProperty("name").GetString(), files,
                Indices("references").Select(i => refs[i]),
                new CSharpCompilationOptions(p.GetProperty("library").GetBoolean()
                    ? OutputKind.DynamicallyLinkedLibrary : OutputKind.ConsoleApplication, concurrentBuild: false));
            if (compilation.GetSpecialType(SpecialType.System_Object).TypeKind == TypeKind.Error ||
                compilation.References.Any(r => compilation.GetAssemblyOrModuleSymbol(r) is not IAssemblySymbol))
                throw new InvalidDataException();
            projects.Add(new Project(compilation, Indices("dependencies")));
        }
        if (reader.BaseStream.Position != bytes.Length) throw new InvalidDataException();
    }

    [JSExport]
    public static string Complete(string path, int offset, string buffers)
    {
        using var json = JsonDocument.Parse(buffers);
        var built = new List<CSharpCompilation>();
        foreach (var project in projects)
        {
            var compilation = project.Original;
            foreach (var tree in project.Original.SyntaxTrees)
                if (json.RootElement.TryGetProperty(tree.FilePath, out var source))
                    compilation = compilation.ReplaceSyntaxTree(tree,
                        Parse(source.GetString()!, tree.FilePath, (CSharpParseOptions)tree.Options));
            compilation = compilation.AddReferences(project.Dependencies.Select(i => built[i].ToMetadataReference()));
            built.Add(compilation);
            var active = compilation.SyntaxTrees.FirstOrDefault(t => t.FilePath == path);
            if (active == null) continue;
            if (offset < 1 || offset > active.Length) return "[]";
            var token = active.GetRoot().FindToken(offset - 1);
            if (token.Parent?.FirstAncestorOrSelf<MemberAccessExpressionSyntax>() is not { } access
                || offset < access.OperatorToken.Span.End || offset > access.Span.End) return "[]";
            var prefix = active.GetText().ToString()[access.OperatorToken.Span.End..offset];
            var model = compilation.GetSemanticModel(active);
            var symbol = model.GetSymbolInfo(access.Expression).Symbol;
            bool isStatic = symbol is INamedTypeSymbol;
            var type = isStatic ? (INamedTypeSymbol)symbol! : model.GetTypeInfo(access.Expression).Type;
            if (type == null || type.TypeKind == TypeKind.Error) return "[]";
            var names = model.LookupSymbols(offset, type, includeReducedExtensionMethods: !isStatic)
                .Where(s => s.IsStatic == isStatic && s.CanBeReferencedByName
                    && s.Name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
                    && s.Kind is SymbolKind.Property or SymbolKind.Field or SymbolKind.Method or SymbolKind.Event)
                .Select(s => s.Name).Distinct().OrderBy(s => s, StringComparer.Ordinal).Take(200).ToArray();
            return JsonSerializer.Serialize(names);
        }
        return "[]";
    }
}
