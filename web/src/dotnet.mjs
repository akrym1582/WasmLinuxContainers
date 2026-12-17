import { resolveProject } from "./roslyn-project.mjs";
import { loadSdk, WORKSPACE } from "./linux.mjs";
import { bounded } from "./development.mjs";
import { files, validatePath } from "./workspace.mjs";
import { openPipe, terminate } from "./tool-pipe.mjs";

const root = "/home/user/.wlc-dotnet",
  sdk = root + "/10.0.405",
  feed = root + "/feed";
export const dotnetEnv = {
  PATH: "/usr/local/bin:/usr/bin:/bin:" + sdk + ":" + root + "/ls",
  DOTNET_ROOT: sdk,
  LD_LIBRARY_PATH: root + "/icu/usr/lib/aarch64-linux-gnu",
  DOTNET_CLI_TELEMETRY_OPTOUT: "1",
  DOTNET_NOLOGO: "1",
  DOTNET_PROCESSOR_COUNT: "1",
  NUGET_PACKAGES: root + "/packages",
  DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: "1",
};
const sdkURL =
  "https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-linux-arm64.tar.gz";
const nuget = "https://api.nuget.org/v3";
export const tools = {
  sdk: [
    235455556,
    "edd11c67120c01ca567547f5eaf018fbff6dad7f3bf09b2528b81f4e52c99aec931be3a486552578b988937ef3fabf7a097e9d9fdc91473c79503ae3cee8d7bb",
    "10.0.405",
  ],
  icu: [
    9523672,
    "62eb15577c881b7d02aa861e3eb860902335630cc8174daf525b48c2fa39298f",
    "icu",
  ],
  ls: [
    21642106,
    "UyLch6bAFkHcHcmT+KeXsOezAbpEczimiUxpsGXvYoU0dWhpX+gNNKlqNNVXnUK8OZ+VHiYdPPxw7UvgQHsJAw==",
    "ls",
  ],
  dbg: [
    3424271,
    "065ff49badec8a695dbea2de6ab6a330c774a191e426a217ab8cc05250627ccb",
    "dbg",
  ],
};
export function packageName(id, version) {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(id) ||
    !/^\d+\.\d+\.\d+(?:\.\d+)?(?:-[a-zA-Z0-9.-]+)?$/.test(version) ||
    version.length > 80
  )
    throw Error("Use package ID and normalized version");
  return (id + "." + version + ".nupkg").toLowerCase();
}
export async function verifyAsset(kind, bytes, expected) {
  const pin = Object.hasOwn(tools, kind) ? tools[kind] : undefined;
  const hash = pin?.[1] ?? expected;
  if (
    !pin &&
    (kind !== "nuget" || !/^([a-f0-9]{128}|[a-zA-Z0-9+/]{86}==)$/.test(hash))
  )
    throw Error("Expected a trusted NuGet SHA-512");
  if (
    !bytes.length ||
    bytes.length > 268435456 ||
    (pin && bytes.length !== pin[0])
  )
    throw Error("Unexpected archive size");
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      hash.length === 64 ? "SHA-256" : "SHA-512",
      bytes,
    ),
  );
  if ((hash.endsWith("==") ? digest.toBase64() : digest.toHex()) !== hash)
    throw Error("Archive hash mismatch");
}
async function fetchPublic(url, signal) {
  const r = await fetch(url, {
    signal,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (r.status !== 200) throw Error("Download failed: HTTP " + r.status);
  return r;
}
async function json(url, signal) {
  return JSON.parse(
    new TextDecoder().decode(
      await bounded(await fetchPublic(url, signal), 8 * 1024 * 1024),
    ),
  );
}
export async function download(data, signal) {
  if (data.kindOfFile === "sdk") {
    const metadata = await json(
      "https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json",
      signal,
    );
    if (
      !metadata.releases.some((r) =>
        r.sdk?.files.some(
          (f) =>
            f.url === sdkURL &&
            f.hash === tools.sdk[1] &&
            f.rid === "linux-arm64",
        ),
      )
    )
      throw Error("Unrecognized Microsoft SDK release");
    const bytes = new Uint8Array(tools.sdk[0]);
    let n = 0;
    for await (const chunk of (await fetchPublic(sdkURL, signal)).body) {
      bytes.set(chunk, n);
      n += chunk.length;
    }
    if (n !== bytes.length) throw Error("Incomplete SDK");
    return bytes;
  }
  if (data.kindOfFile !== "nuget") throw Error("Unsupported download");
  const id = data.packageId.toLowerCase(),
    version = data.version.toLowerCase(),
    name = packageName(id, version);
  const entry = await json(
    nuget + "/registration5-semver1/" + id + "/" + version + ".json",
    signal,
  );
  if (
    !/^https:\/\/api\.nuget\.org\/v3\/catalog0\/data\/[\w.\/-]+\.json$/.test(
      entry.catalogEntry,
    ) ||
    entry.catalogEntry.includes("..")
  )
    throw Error("Invalid NuGet catalog");
  const record = await json(entry.catalogEntry, signal);
  if (
    record.id.toLowerCase() !== id ||
    record.version.toLowerCase() !== version ||
    record.packageHashAlgorithm !== "SHA512"
  )
    throw Error("Unexpected NuGet identity");
  data.expected = record.packageHash;
  data.filename = name;
  return bounded(
    await fetchPublic(
      nuget + "-flatcontainer/" + id + "/" + version + "/" + name,
      signal,
    ),
    128 * 1024 * 1024,
  );
}
export function checkSpace(kind, length, available) {
  const need = kind === "sdk" ? 950 * 1024 * 1024 : length * 5 + 33554432;
  if (!Number.isFinite(available) || available < need)
    throw Error(
      "Insufficient space for " + kind + " (need " + need + " bytes)",
    );
}
// Extraction is restricted to immutable upstream releases. Never unpack
// arbitrary tar files. Untrusted package payloads remain opaque to this step.
const installScript = `set -eu
umask 077
cd "$1"
stage=$(mktemp -d .stage.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/out"
case "$2" in
 sdk|dbg) tar --no-same-owner --no-same-permissions -xzf /wlc-tools/asset -C "$stage/out";;
 icu) dpkg-deb -x /wlc-tools/asset "$stage/out"
 dir="$stage/out/usr/lib/aarch64-linux-gnu"
 for lib in data i18n io test tu uc; do
   name="libicu$lib.so.76"
   test "$(readlink "$dir/$name")" = "$name.1"
   test -f "$dir/$name.1" && test ! -L "$dir/$name.1" || exit 1
   ln -fT "$dir/$name.1" "$dir/$name"
 done;;
 ls) cp /wlc-tools/asset "$stage/csharp-ls.0.27.0.nupkg"
 printf '<configuration><packageSources><clear/><add key="local" value="%s"/></packageSources></configuration>' "$PWD/$stage" > "$stage/local.config"
 dotnet tool install csharp-ls --version 0.27.0 --tool-path "$stage/out" --configfile "$stage/local.config" --no-http-cache;;
 nuget) cp /wlc-tools/asset "$stage/pkg"; ln "$stage/pkg" "feed/$3"; exit;;
esac
test -z "$(find "$stage/out" -type l -print -quit)"
test ! -e "$3"
mv -T "$stage/out" "$3"`;
export async function installAsset(vm, data, bytes, signal) {
  const kind = data.kindOfFile;
  await verifyAsset(kind, bytes, data.expected);
  signal.throwIfAborted();
  const quota = await navigator.storage.estimate();
  checkSpace(kind, bytes.length, quota.quota - quota.usage);
  const free = await vm.exec(
    "sh",
    ["-ec", 'mkdir -p "$1/feed"; df -Pk "$1" | tail -1', "_", root],
    { signal },
  );
  checkSpace(
    kind,
    bytes.length,
    Number(free.stdout.trim().split(/\s+/)[3]) * 1024,
  );
  const target = kind === "nuget" ? data.filename : tools[kind][2];
  if (kind === "nuget" && !/^[a-z0-9][a-z0-9_.-]{0,190}\.nupkg$/i.test(target))
    throw Error("Invalid NuGet filename");
  const { MemoryFs } = await loadSdk();
  const mounted = await vm.mount("/wlc-tools", new MemoryFs({ asset: bytes }), {
    readOnly: true,
    timeout: 15000,
  });
  try {
    const result = await vm.exec(
      "sh",
      ["-c", installScript, "_", root, kind, target],
      { signal, env: dotnetEnv },
    );
    if (result.exitCode !== 0)
      throw Error(
        "Install failed. Check dependencies, disk and existing " +
          target +
          " before retrying.",
      );
    if (!(await vm.sync({ timeout: 10000 })))
      throw Error("Install completed but disk flush was not confirmed");
    return { content: "Installed " + target };
  } finally {
    await mounted.unmount();
  }
}

export function targetPath(path) {
  validatePath(path);
  if (!/\.(csproj|slnx?)$/i.test(path) || /[\r\n]/.test(path))
    throw Error("Choose a C# project or solution");
  return WORKSPACE + path;
}
const localConfig =
  '<configuration><packageSources><clear/><add key="guest" value="' +
  feed +
  '"/></packageSources><auditSources><clear/></auditSources></configuration>';
export function buildArgs(action, path, locked = false, framework) {
  const target = targetPath(path);
  if (action === "restore")
    return [
      "restore",
      target,
      "--disable-parallel",
      "--configfile",
      root + "/Local.Config",
      ...(locked ? ["--locked-mode"] : []),
    ];
  if (!["build", "test"].includes(action)) throw Error("Unknown .NET command");
  return [
    action,
    target,
    "-c",
    "Debug",
    "--no-restore",
    ...(action === "build"
      ? ["-m:1", "--disable-build-servers"]
      : ["--no-build"]),
    ...(framework ? ["-f", framework] : []),
  ];
}
export async function inspectProjects(vm, signal) {
  const r = await vm.exec(
    "find",
    [
      ".",
      "-maxdepth",
      "9",
      "(",
      "-name",
      "node_modules",
      "-o",
      "-name",
      ".git",
      "-o",
      "-name",
      "bin",
      "-o",
      "-name",
      "obj",
      ")",
      "-prune",
      "-o",
      "-type",
      "f",
      "(",
      "-name",
      "*.csproj",
      "-o",
      "-name",
      "*.sln",
      "-o",
      "-name",
      "*.slnx",
      "-o",
      "-name",
      "global.json",
      "-o",
      "-name",
      "packages.lock.json",
      ")",
      "-print0",
    ],
    { cwd: WORKSPACE, signal, maxBuffer: 131072 },
  );
  if (r.exitCode !== 0) throw Error("Could not list projects");
  return {
    paths: r.stdout
      .split("\0")
      .filter(Boolean)
      .map((x) => x.slice(1)),
  };
}
const read = async (vm, path, signal) =>
  new TextDecoder().decode(
    Uint8Array.fromBase64(
      (await files(vm, { op: "read", path }, new Uint8Array(), signal)).data,
    ),
  );
// Ask the build itself for TargetPath. A private, single-use result keeps
// project log output separate from the path and never spans two launches.
export async function buildForLaunch(vm, args, options) {
  const temp = await vm.exec("mktemp", ["/tmp/wlc-target.XXXXXXXXXX"], {
    signal: options.signal,
  });
  const file = temp.stdout.trim();
  if (temp.exitCode !== 0 || !/^\/tmp\/wlc-target\.[a-zA-Z0-9]{10}$/.test(file))
    throw Error("Cannot allocate TargetPath result");
  try {
    const result = await vm.exec(
      "dotnet",
      [
        ...args,
        "-target:Build",
        "-getProperty:TargetPath",
        "-getResultOutputFile:" + file,
      ],
      options,
    );
    const output = {
      code: result.exitCode,
      content: result.stdout + result.stderr,
    };
    if (result.exitCode !== 0) return output;
    const path = await vm.exec("head", ["-c", "4097", file], {
      signal: options.signal,
    });
    if (path.exitCode !== 0 || path.stdout.length > 4096)
      throw Error("Cannot read Debug TargetPath");
    return { ...output, dll: checkedTarget(path.stdout) };
  } finally {
    await vm.exec("rm", ["-f", "--", file], { timeout: 5000 }).catch(() => {});
  }
}
function checkedTarget(value) {
  const dll = value.replace(/\r?\n$/, "");
  if (
    !dll.startsWith(WORKSPACE + "/") ||
    !dll.endsWith(".dll") ||
    /[\n\r]/.test(dll)
  )
    throw Error("Could not resolve Debug TargetPath");
  validatePath(dll.slice(WORKSPACE.length));
  return dll;
}
export async function dotnet(vm, data, signal, hosts, api) {
  const { action, path, framework } = data;
  if (action === "scan") return inspectProjects(vm, signal);
  if (action === "info") {
    const r = await vm.exec(
      "sh",
      [
        "-ec",
        `command -v dotnet || { echo 'Install the SDK'; exit 1; }
 /sbin/ldconfig -p | grep -q libssl.so || echo 'Check libssl3t64'
 if ! /sbin/ldconfig -p | grep -q libicuuc && ! test -f "$LD_LIBRARY_PATH/libicuuc.so.76"; then echo 'Missing ICU. Use Import ICU for Debian ARM64.'; exit 1; fi
 dotnet --info && dotnet --list-sdks && dotnet --list-runtimes`,
      ],
      { env: dotnetEnv, signal },
    );
    return { code: r.exitCode, content: r.stdout + r.stderr };
  }
  const target = targetPath(path),
    cwd = target.slice(0, target.lastIndexOf("/"));
  const source = await read(vm, path, signal);
  if (action === "inspect") {
    const frameworks =
      source.match(/<TargetFrameworks?>\s*([\w.;-]+)\s*<\//)?.[1].split(";") ??
      [];
    return { frameworks };
  }
  if (framework && !/^[\w.-]+$/.test(framework))
    throw Error("Invalid target framework");
  const options = { cwd, env: dotnetEnv, signal, maxBuffer: 2 * 1024 * 1024 };
  if (action === "members") {
    if (framework !== "net10.0" || !path.endsWith(".csproj"))
      throw Error("Select a net10.0 .csproj");
    return resolveProject(vm, target, options);
  }
  if (action === "restore") {
    const config = await vm.exec(
      "sh",
      [
        "-ec",
        'umask 077; mkdir -p "$1/feed"; t=$(mktemp "$1/cfg.XXXXXX"); cat >"$t"; mv -T "$t" "$1/Local.Config"',
        "_",
        root,
      ],
      { input: localConfig, signal },
    );
    if (config.exitCode !== 0)
      throw Error("Cannot prepare local NuGet configuration");
  }
  if (action === "build" && data.forLaunch && path.endsWith(".csproj"))
    return buildForLaunch(
      vm,
      buildArgs("build", path, false, framework),
      options,
    );
  if (["restore", "build", "test"].includes(action)) {
    const result = await vm.exec(
      "dotnet",
      buildArgs(action, path, data.locked, framework),
      options,
    );
    return { code: result.exitCode, content: result.stdout + result.stderr };
  }
  if (!path.endsWith(".csproj")) throw Error("Choose a .csproj");
  if (!["run", "target"].includes(action)) throw Error("Unknown action");
  let dll;
  if (data.builtTarget !== undefined) dll = checkedTarget(data.builtTarget);
  else {
    const result = await vm.exec(
      "dotnet",
      [
        "msbuild",
        target,
        "-getProperty:TargetPath",
        "-property:Configuration=Debug",
        ...(framework ? ["-property:TargetFramework=" + framework] : []),
      ],
      options,
    );
    if (result.exitCode !== 0)
      throw Error("Could not resolve Debug TargetPath");
    dll = checkedTarget(result.stdout);
  }
  for (const file of [dll, dll.slice(0, -4) + ".pdb"]) {
    const stat = await files(
      vm,
      { op: "stat", path: file.slice(WORKSPACE.length) },
      new Uint8Array(),
      signal,
    );
    if (stat.type !== 1) throw Error("Build Debug with a portable PDB first");
    if (file.endsWith(".pdb")) {
      const magic = await vm.exec("head", ["-c", "4", file], { signal });
      if (magic.exitCode !== 0 || magic.stdout !== "BSJB")
        throw Error("Expected a Portable PDB next to TargetPath");
    }
  }
  const port = data.port;
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("Invalid port");
  const env = {
    ...dotnetEnv,
    ASPNETCORE_URLS: "http://127.0.0.1:" + port,
    WLC_COMPOSE_HOSTS: JSON.stringify(hosts),
  };
  if (data.service) {
    env.PGHOST = await postgresAddress(vm, hosts, data.service, signal);
  }
  if (action === "target") return { dll, environment: env };
  await api.stop();
  const proc = await vm.spawn("dotnet", [dll], { cwd, env, pty: false });
  api.proc = proc;
  for (const stream of [proc.stdout, proc.stderr])
    void stream.pipeTo(new WritableStream({ write() {} })).catch(() => {});
  void proc.ended.then(
    (status) => {
      if (api.proc === proc) {
        api.proc = undefined;
        postMessage({
          stage: "Guest API exited: " + (status.code ?? status.type),
        });
      }
    },
    () => {
      if (api.proc === proc) api.proc = undefined;
    },
  );
  return { content: "Launched " + dll + " on guest loopback " + port };
}
// Avoid expensive re-JIT of moderately hot paths under ARM64 emulation.
// Keep these CoreCLR knobs local to the language server and its build host.
export function languageOptions(target) {
  return {
    args: /\.slnx?$/.test(target) ? ["--solution", target] : [],
    env: {
      ...dotnetEnv,
      DOTNET_TieredPGO: "0",
      DOTNET_TC_CallCountThreshold: "ffff",
    },
  };
}

export function createTools(notify) {
  const pipes = new Map();
  const api = {
    async stop() {
      const p = this.proc;
      this.proc = undefined;
      if (p) {
        await terminate(p);
      }
    },
  };
  return {
    api,
    async close() {
      await Promise.all(Array.from(pipes.values(), (p) => p.close()));
      pipes.clear();
      await api.stop();
    },
    async request(vm, data) {
      const { processId, action, tool, path } = data;
      if (action === "close") {
        await pipes.get(processId)?.close();
        return {};
      }
      if (action === "write") {
        const p = pipes.get(processId);
        if (!p) throw Error("Tool session ended");
        await p.send(data.packet);
        return {};
      }
      if (
        action !== "open" ||
        !["lsp", "dap"].includes(tool) ||
        pipes.has(processId)
      )
        throw Error("Invalid tool session");
      const target = targetPath(path),
        cwd = target.slice(0, target.lastIndexOf("/"));
      const debug = tool === "dap";
      const { args, env } = debug
        ? { args: ["--interpreter=vscode"], env: dotnetEnv }
        : languageOptions(target);
      const pipe = await openPipe(
        vm,
        debug ? root + "/dbg/netcoredbg/netcoredbg" : root + "/ls/csharp-ls",
        args,
        { env, cwd },
        (packet) => notify({ processId, packet }),
        (reason) => {
          pipes.delete(processId);
          notify({ processId, reason });
        },
      );
      pipes.set(processId, pipe);
      return {};
    },
  };
}

// Check the PostgreSQL SSLRequest response without transmitting credentials.
// No connection is reused. Authentication and SQL remain application concerns.
export async function postgresAddress(vm, hosts, service, signal) {
  const ip = hosts[service];
  if (!Object.hasOwn(hosts, service) || !/^\d+\.\d+\.\d+\.\d+$/.test(ip))
    throw Error("Run Compose up for this project first");
  const ready = await vm.exec(
    "perl",
    [
      "-MIO::Socket::INET",
      "-e",
      `alarm 180;
 for(1..90){
  my $socket=IO::Socket::INET->new(PeerAddr=>$ARGV[0],PeerPort=>5432,Proto=>"tcp",Timeout=>1);
  if ($socket) {
    $socket->send(pack("NN",8,80877103));
    my $answer;
    exit 0 if $socket->read($answer,1) && $answer =~ /^[SN]$/;
  }
  sleep 1;
 }
 exit 1`,
      ip,
    ],
    { signal },
  );
  if (ready.exitCode !== 0)
    throw Error("PostgreSQL did not respond. Check service health and retry.");
  return ip;
}
