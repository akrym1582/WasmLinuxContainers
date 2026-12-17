"""Reconstruct the browser Roslyn payload from signed inputs. See docs/audit/roslyn.md."""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
archives, payload, app = (Path(p).resolve() for p in sys.argv[1:])
packages = {}
files = {}
pins = {
    "microsoft.codeanalysis.analyzers.3.11.0": "850da5e84e8f3b89bb8be66c7c5944c7ef7752c2cfa38218df00e4346d75fd2c",
    "microsoft.codeanalysis.common.5.0.0": "83800bbc148dc8712649bd65e5316d596ef31248919a1a8bc785d666ef6caf65",
    "microsoft.codeanalysis.csharp.5.0.0": "72d042910185a47ff14f9ad1137c626eef58c4f0f5d3c46e0b86b8676e64a06f",
    "microsoft.net.sdk.webassembly.pack.10.0.16": "3c57c6ca4ae8008c4febc1d3e838668f7019b74437c1aecf8365492811818114",
    "microsoft.netcore.app.runtime.mono.browser-wasm.10.0.16": "9415136ca53af191126c92b09cff3be8bd4085c83126305fa35bd8b4dd2af852",
}
analyzers, common, csharp, pack, runtime = pins
zips = {}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def dotnet(*args):
    return subprocess.check_output(["dotnet", *args], text=True,
                                   env={**os.environ, "DOTNET_CLI_UI_LANGUAGE": "en"})


if dotnet("--version").strip() != "10.0.405":
    sys.exit("Expected 10.0.405")
for key, digest in pins.items():
    path = archives / (key + ".nupkg")
    if sha(path.read_bytes()) != digest:
        sys.exit("Unexpected package " + key)
    report = dotnet("nuget", "verify", "--all", path)
    signatures = re.findall(r"SHA256 hash: ([A-F0-9]{64})", report)
    if len(signatures) != 2:
        sys.exit("Check author and repository signatures for " + key)
    z = zips[key] = ZipFile(path)
    meta = ET.fromstring(z.read(next(n for n in z.namelist() if n.endswith(".nuspec"))))
    repo = meta.find(".//{*}repository")
    ident = meta.findtext(".//{*}id").lower()
    version = meta.findtext(".//{*}version")
    packages[key] = dict(url=f"https://api.nuget.org/v3-flatcontainer/{ident}/{version}/{path.name}",
                         sha256=digest, signatures=signatures,
                         license=meta.findtext(".//{*}license"), repository=repo.attrib,
                         buildOnly=key in (pack, analyzers))

native = "runtimes/browser-wasm/native/"
managed = "runtimes/browser-wasm/lib/net10.0/"
notices = {"common-notices.rtf": (common, "ThirdPartyNotices.rtf"),
           "csharp-notices.rtf": (csharp, "ThirdPartyNotices.rtf"),
           "SDK-NOTICES.TXT": (pack, "THIRD-PARTY-NOTICES.TXT")}
converter = "tools/net10.0/Microsoft.NET.WebAssembly.Webcil.dll"
with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    tool = Path(zips[pack].extract(converter, work))
    for path in sorted(payload.rglob("*")):
        if not path.is_file():
            continue
        name = path.relative_to(payload).as_posix()
        data = path.read_bytes()
        kind = "copy"
        if name.startswith("notices/"):
            key, origin = "repository", "web/roslyn/" + name
            source = (root / origin).read_bytes()
        elif name.endswith(".wasm") and name != "dotnet.native.wasm":
            kind = "Webcil"
            dll = name[:-5] + ".dll"
            if dll == "BrowserMembers.dll":
                key, origin, source = "application", dll, app.read_bytes()
            else:
                if "Microsoft.CodeAnalysis" in dll:
                    key = csharp if "CSharp" in dll else common
                    origin = "lib/net9.0/" + dll
                else:
                    key = runtime
                    origin = (native if dll == "System.Private.CoreLib.dll" else managed) + dll
                source = zips[key].read(origin)
            target = work / "pe" / dll
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(source)
        else:
            key, origin = notices.get(name, (runtime, name if name.endswith(".TXT") else native + name))
            source = zips[key].read(origin)
        expected = source
        if name == "dotnet.js":
            kind = "boot configuration"
            config = data.split(b"/*json-start*/")[1].split(b"/*json-end*/")[0]
            json.loads(config)
            expected = source.replace(b"/*! bundlerFriendlyImports */", b"").replace(
                b"/*! dotnetBootConfig */{}", b"/*json-start*/" + config + b"/*json-end*/")
        if kind != "Webcil" and data != expected:
            sys.exit("Byte mismatch " + name)
        files[name] = dict(bytes=len(data), sha256=sha(data), package=key, input=origin,
                           inputSha256=sha(source), transform=kind)
    (work / "Convert.csproj").write_text('<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>'
        '<TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType></PropertyGroup></Project>')
    (work / "Program.cs").write_text("""
using System.IO;
using System.Reflection;
var t = Assembly.LoadFrom(args[0]).GetType("Microsoft.NET.WebAssembly.Webcil.WebcilConverter");
foreach (var f in Directory.GetFiles(args[1], "*.dll", SearchOption.AllDirectories)) {
    var c = t.GetMethod("FromPortableExecutable").Invoke(null, new object[]{f,Path.ChangeExtension(f,"wasm")});
    t.GetMethod("ConvertToWebcil").Invoke(c,null);
}
""")
    dotnet("run", "--project", work / "Convert.csproj", "--", tool, work / "pe")
    for name, row in files.items():
        if row["transform"] == "Webcil" and (work / "pe" / name).read_bytes() != (payload / name).read_bytes():
            sys.exit("Webcil mismatch " + name)
    lines = (payload / "THIRD-PARTY-NOTICES.TXT").read_text().splitlines()
    sections = {i: line for i, line in enumerate(lines, 1)
                if re.match(r"^(License (notice )?for|Third party notice for) ", line, re.I)}
    print(json.dumps(dict(packages=packages, converterSha256=sha(tool.read_bytes()),
                          runtimeNoticeLines=sections, files=files), indent=2, sort_keys=True))
