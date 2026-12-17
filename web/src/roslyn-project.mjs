import { WORKSPACE } from "./linux.mjs";
import { validatePath } from "./workspace.mjs";

const SDK = "/home/user/.wlc-dotnet/10.0.405/packs/",
  packages = "/home/user/.wlc-dotnet/packages/";
const bad = () => {
  throw Error(
    "Unsupported project inputs. Use a restored net10.0 SDK project with ordinary C# sources and SDK or NuGet references.",
  );
};
function checked(path) {
  validatePath(path);
  if (/[\\\r\n]/.test(path) || path.length > 2048) bad();
  return path;
}
function local(path, suffix) {
  if (
    typeof path !== "string" ||
    !path.startsWith(WORKSPACE + "/") ||
    !path.endsWith(suffix)
  )
    bad();
  return checked(path).slice(WORKSPACE.length);
}

// Keep the project output and build logs out of the extension. Pass only
// validated workspace names, compiler settings and integer file indices.
export function projectInputs(path, { Properties: p, Items: i }) {
  local(path, ".csproj");
  if (
    p?.TargetFramework !== "net10.0" ||
    !["14", "14.0", "default"].includes(p.LangVersion) ||
    !["Exe", "Library", "WinExe"].includes(p.OutputType) ||
    !p.AssemblyName ||
    p.AssemblyName.length > 200 ||
    p.DefineConstants.length > 4096 ||
    !i?.Compile?.length ||
    !i.ReferencePathWithRefAssemblies?.length
  )
    bad();
  const sources = i.Compile.map((x) => local(x.FullPath, ".cs"));
  const dependencies = [],
    references = [];
  for (const r of i.ReferencePathWithRefAssemblies) {
    if (r.Aliases && r.Aliases !== "global") bad();
    if (r.ReferenceSourceTarget === "ProjectReference") {
      if (r.NearestTargetFramework !== "net10.0") bad();
      dependencies.push(local(r.MSBuildSourceProjectFile, ".csproj"));
      continue;
    }
    const file = checked(r.FullPath);
    if (
      !(file.startsWith(SDK) || file.startsWith(packages)) ||
      !file.endsWith(".dll")
    )
      bad();
    references.push(file);
  }
  if (
    i.ProjectReference.length !== dependencies.length ||
    i.ProjectReference.some(
      (r) => !dependencies.includes(local(r.FullPath, ".csproj")),
    ) ||
    !references.some((r) => r.endsWith("/System.Runtime.dll")) ||
    new Set(sources).size !== sources.length
  )
    bad();
  return {
    name: p.AssemblyName,
    library: p.OutputType === "Library",
    defines: p.DefineConstants,
    sources,
    dependencies,
    references,
  };
}

// Pin every directory during traversal, reject links, devices and short reads.
// The frame is [little-endian u32 length, bytes] per file, in manifest order.
export const collect = String.raw`
use strict;use Fcntl qw(:DEFAULT :mode O_DIRECTORY O_NOFOLLOW);use MIME::Base64;
my $all='';
while (<STDIN>){
 chomp; my @parts=split '/',$_;shift @parts;
 my $leaf=pop @parts;my $parent='';
 my @held;
 for my $part (@parts) {
  sysopen(my $d,"$parent/$part",O_RDONLY|O_DIRECTORY|O_NOFOLLOW) or exit 2;
  push @held,$d;
  $parent='/proc/self/fd/'.fileno($d);
 }
 sysopen(my $f,"$parent/$leaf",O_RDONLY|O_NONBLOCK|O_NOFOLLOW) or exit 2;
 my @s=stat($f);exit 2 unless @s && S_ISREG($s[2]);
 my $n=$s[7];exit 3 if $n>(/\.dll$/?8388608:1048576)||length($all)+$n+4>33554432;
 $all.=pack('V',$n);
 while($n){my $r=read($f,my $part,$n);exit 2 unless $r;$all.=$part;$n-=$r}
 exit 2 unless eof($f);
}
print encode_base64($all,'');
`;
export async function resolveProject(vm, target, options) {
  const projects = [],
    refs = new Map(),
    paths = new Set(),
    seen = new Map();
  async function visit(file) {
    const path = local(file, ".csproj");
    if (seen.has(path)) {
      if (seen.get(path) < 0) bad();
      return seen.get(path);
    }
    if (seen.size >= 4) bad();
    seen.set(path, -1);
    const tmp = await vm.exec("mktemp", ["/tmp/wlc-model.XXXXXXXXXX"], {
      signal: options.signal,
    });
    const result = tmp.stdout.trim();
    if (tmp.exitCode || !/^\/tmp\/wlc-model\.[a-zA-Z0-9]{10}$/.test(result))
      throw Error("Cannot allocate project result");
    let inputs;
    try {
      const run = await vm.exec(
        "dotnet",
        [
          "msbuild",
          file,
          "-t:Compile",
          "-p:Configuration=Debug",
          "-p:TargetFramework=net10.0",
          "-p:DesignTimeBuild=true",
          "-p:SkipCompilerExecution=true",
          "-p:ProvideCommandLineArgs=true",
          "-p:BuildProjectReferences=false",
          "-m:1",
          "-nr:false",
          "-warnaserror:MSB3245;MSB3243;MSB3277",
          "-getItem:Compile,ReferencePathWithRefAssemblies,ProjectReference",
          "-getProperty:TargetFramework,DefineConstants,LangVersion,OutputType,AssemblyName",
          "-getResultOutputFile:" + result,
        ],
        { ...options, cwd: file.slice(0, file.lastIndexOf("/")) },
      );
      if (run.exitCode !== 0)
        throw Error(
          "Design-time build failed. Restore and build the selected net10.0 project in Guest .NET first.",
        );
      const read = await vm.exec("head", ["-c", "4194305", result], {
        signal: options.signal,
        maxBuffer: 4194310,
      });
      if (read.exitCode || read.stdout.length > 4194304) bad();
      let parsed;
      try {
        parsed = JSON.parse(read.stdout);
      } catch {
        bad();
      }
      inputs = projectInputs(file, parsed);
    } finally {
      await vm
        .exec("rm", ["-f", "--", result], { timeout: 5000 })
        .catch(() => {});
    }
    const deps = [];
    for (const dep of inputs.dependencies)
      deps.push(await visit(WORKSPACE + dep));
    const references = inputs.references.map((r) => {
      if (!refs.has(r)) refs.set(r, refs.size);
      return refs.get(r);
    });
    for (const s of inputs.sources) {
      if (paths.has(s)) bad();
      paths.add(s);
    }
    if (refs.size > 512 || paths.size > 256) bad();
    const index =
      projects.push({ ...inputs, path, dependencies: deps, references }) - 1;
    seen.set(path, index);
    return index;
  }
  await visit(target);
  const names = [...refs.keys(), ...[...paths].map((x) => WORKSPACE + x)];
  const r = await vm.exec("perl", ["-e", collect], {
    input: names.join("\n") + "\n",
    signal: options.signal,
    maxBuffer: 45 * 1024 * 1024,
  });
  if (r.exitCode !== 0 || !r.stdout || r.stdout.length > 44739244)
    throw Error(
      "Cannot read inputs. Check references, symlinks and limits (32 MiB total, 1 MiB per source, 8 MiB per DLL).",
    );
  return { graph: { projects, count: refs.size }, data: r.stdout };
}
