import { loadSdk } from "./linux.mjs";
import {
  DOCKER,
  env,
  startEngine,
  stopDevContainer,
} from "./devcontainer-runtime.mjs";
import { files } from "./workspace.mjs";
import { projectPath } from "./development.mjs";

const pluginSHA =
  "49082844b87f03cdcd5f5bbef1ba8c9c897b7a2dfb80cea18d61ec8ca6117e0c";
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;
export function validateConfig(config, name) {
  const only = (o, allowed) => {
    for (const k of Object.keys(o))
      if (!allowed.split(" ").includes(k))
        throw Error("Unsupported Compose option: " + k);
  };
  only(config, "name services networks volumes");
  if (config.name !== name || !Object.keys(config.services).length)
    throw Error("Invalid Compose project");
  const networks = config.networks ?? {};
  only(networks, "default");
  const network = networks.default ?? {};
  only(network, "name internal ipam");
  only(network.ipam ?? {}, "");
  if (network.name && network.name !== name + "_default")
    throw Error("Shared networks are unsupported");
  if (!network.internal) throw Error("Require networks.default.internal: true");
  for (const [key, v] of Object.entries(config.volumes ?? {})) {
    only(v, "name");
    if (!identifier.test(key) || v.name !== name + "_" + key)
      throw Error("Only project volumes are supported");
  }
  for (const [key, s] of Object.entries(config.services)) {
    only(
      s,
      "image command entrypoint environment healthcheck depends_on networks volumes working_dir user platform expose read_only init stop_grace_period",
    );
    if (
      !identifier.test(key) ||
      !s.image ||
      s.image.startsWith("-") ||
      (s.platform && s.platform !== "linux/arm64")
    )
      throw Error("Expected a Linux ARM64 image service");
    // DNS is installed in running containers only after detached startup.
    for (const dependency of Object.values(s.depends_on ?? {})) {
      if (dependency.condition !== "service_started")
        throw Error(
          "Only depends_on condition service_started is supported. Guest DNS starts after Compose up.",
        );
    }
    only(s.networks ?? {}, "default");
    if (s.networks?.default) only(s.networks.default, "");
    for (const v of s.volumes ?? []) {
      only(v, "type source target read_only volume");
      if (
        v.type !== "volume" ||
        !Object.hasOwn(config.volumes ?? {}, v.source) ||
        v.target.includes("docker.sock")
      )
        throw Error("Host paths, sockets and anonymous mounts are unsupported");
      if (v.volume) only(v.volume, "nocopy");
    }
  }
  return config;
}
export async function projectName(folder) {
  projectPath(folder);
  return (
    "wlc-" +
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(folder)),
    )
      .toHex()
      .slice(0, 20)
  );
}

async function run(vm, args, signal, input, cmd = DOCKER) {
  const result = await vm.exec(cmd, args, {
    env,
    user: "root",
    signal,
    input,
    maxBuffer: 5 * 1024 * 1024,
  });
  if (result.exitCode !== 0)
    throw Error(
      "Guest Docker command failed (" +
        result.exitCode +
        "). Check plugin, config, image architecture, available space and service health.",
    );
  return result.stdout;
}

export async function install(
  vm,
  session,
  kind,
  bytes,
  expected,
  signal,
  status,
) {
  if (!["plugin", "image"].includes(kind)) throw Error("Invalid archive");
  const hash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes),
  ).toHex();
  if (hash !== (kind === "plugin" ? pluginSHA : expected))
    throw Error("Archive SHA-256 mismatch");
  if (!session.daemon) {
    try {
      await startEngine(vm, session, status, signal);
    } catch {
      await stopDevContainer(vm, session);
      throw Error("Guest Docker failed to start");
    }
  }
  const { MemoryFs } = await loadSdk();
  const mount = await vm.mount(
    "/wlc-import",
    new MemoryFs({ archive: bytes }),
    { readOnly: true, timeout: 10000 },
  );
  try {
    if (kind === "plugin") {
      await run(
        vm,
        [
          "-D",
          "-m",
          "755",
          "/wlc-import/archive",
          env.DOCKER_CONFIG + "/cli-plugins/docker-compose",
        ],
        signal,
        undefined,
        "install",
      );
      return await run(vm, ["compose", "version"], signal);
    }
    return await run(vm, ["load", "-i", "/wlc-import/archive"], signal);
  } finally {
    await mount.unmount();
  }
}

// Docker's embedded DNS uses iptables redirects, absent in this kernel.
// Answer A queries only on the container's own loopback, with no recursion.
const dns = String.raw`
use IO::Socket::INET;
my %hosts=@ARGV;
my $s=IO::Socket::INET->new(LocalAddr=>"127.0.0.11",LocalPort=>53,Proto=>"udp") or die;
while (defined($s->recv(my $q,512))) {
 next if length($q)<17 || substr($q,4,2) ne "\0\1";
 my $i=12;my @labels;
 while($i<length($q)){
 my $n=ord substr($q,$i++,1);last unless $n;
 last if $n>63;
 push @labels,substr($q,$i,$n);$i+=$n;
 }
 next if $i+4>length($q);
 my $ip=$hosts{lc join(".",@labels)};
 my $answer=$ip && substr($q,$i,4) eq "\0\1\0\1";
 my $r=substr($q,0,2).pack("nnnnn",$ip?0x8400:0x8403,1,$answer?1:0,0,0).substr($q,12,$i-8);
 $r.=pack("nnnNnC4",0xc00c,1,1,2,4,split(/\./,$ip)) if $answer;
 $s->send($r);
}
`;
export async function stopDNS(session, name) {
  for (const proc of session.dns?.get(name) ?? [])
    await proc.close().catch(() => {});
  session.dns?.delete(name);
  session.hosts?.delete(name);
}
async function resolveServices(vm, session, name, services, compose, signal) {
  const entries = [];
  for (const key of Object.keys(services)) {
    const id = (await compose(["ps", "-q", key])).trim();
    if (!/^[a-f0-9]{12,64}$/.test(id))
      throw Error("Expected one running container per service");
    const [pid, ip] = (
      await run(
        vm,
        [
          "inspect",
          "-f",
          "{{.State.Pid}} {{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
          id,
        ],
        signal,
      )
    )
      .trim()
      .split(" ");
    if (!/^[1-9]\d*$/.test(pid) || !/^\d+\.\d+\.\d+\.\d+$/.test(ip))
      throw Error("Missing internal service address");
    entries.push({ key, pid, ip });
  }
  const processes = [];
  session.dns ??= new Map();
  session.dns.set(name, processes);
  for (const { pid } of entries) {
    const proc = await vm.spawn(
      "nsenter",
      [
        "-t",
        pid,
        "-n",
        "--",
        "/usr/bin/perl",
        "-e",
        dns,
        "--",
        ...entries.flatMap((e) => [e.key.toLowerCase(), e.ip]),
      ],
      { user: "root" },
    );
    processes.push(proc);
    void proc.output.pipeTo(new WritableStream({ write() {} })).catch(() => {});
  }
  session.hosts ??= new Map();
  session.hosts.set(
    name,
    Object.fromEntries(entries.map((e) => [e.key, e.ip])),
  );
  return entries.map((e) => e.key + " " + e.ip).join("\n");
}

export async function composeAction(
  vm,
  session,
  { folder, file, action, service, args, backup },
  signal,
) {
  const name = await projectName(folder);
  if (!identifier.test(file))
    throw Error("Select a Compose file in the project root");
  const read = async (path) =>
    Uint8Array.fromBase64(
      (await files(vm, { op: "read", path }, new Uint8Array(), signal)).data,
    );
  const source = new TextDecoder().decode(
    await read("/" + folder + "/" + file),
  );
  if (
    source.length > 131072 ||
    /\b(include|extends|env_file|label_file|provider)\s*["']?\s*:/.test(source)
  )
    throw Error("Use a self-contained Compose file");
  const prefix = ["compose", "--env-file", "/dev/null", "-p", name, "-f", "-"];
  const config = validateConfig(
    JSON.parse(
      await run(vm, [...prefix, "config", "--format", "json"], signal, source),
    ),
    name,
  );
  const normalized = JSON.stringify(config).replaceAll("$", "$$$$");
  const compose = (commands) =>
    run(vm, [...prefix, ...commands], signal, normalized);
  if (action === "config") return "Validated " + name;
  if (action === "up") {
    for (const s of Object.values(config.services)) {
      const platform = await run(
        vm,
        ["image", "inspect", "--format", "{{.Os}}/{{.Architecture}}", s.image],
        signal,
      );
      if (platform.trim() !== "linux/arm64")
        throw Error("Import a Linux ARM64 image first");
    }
    await stopDNS(session, name);
    await compose(["up", "-d", "--pull", "never", "--no-build"]);
    try {
      return await resolveServices(
        vm,
        session,
        name,
        config.services,
        compose,
        signal,
      );
    } catch (error) {
      await stopDNS(session, name);
      throw Error(
        "Check Compose ps and logs before retrying up. " + error.message,
      );
    }
  }
  if (action === "stop" || action === "down") {
    await stopDNS(session, name);
    return compose([action]);
  }
  if (action === "ps") return compose(["ps"]);
  if (action === "logs")
    return compose(["logs", "--no-color", "--tail", "100"]);
  if (!identifier.test(service) || !Object.hasOwn(config.services, service))
    throw Error("Unknown service");
  if (action === "exec") {
    if (
      !Array.isArray(args) ||
      !args.length ||
      args.some((a) => typeof a !== "string")
    )
      throw Error("Expected argument array");
    return compose(["exec", "-T", "--interactive=false", service, ...args]);
  }
  if (!identifier.test(backup)) throw Error("Invalid backup name");
  const path = "/" + folder + "/" + backup;
  if (action === "backup") {
    const sql = await compose([
      "exec",
      "-T",
      "--interactive=false",
      service,
      "pg_dump",
      "-U",
      "postgres",
      "--no-owner",
      "--no-privileges",
      "postgres",
    ]);
    if (!sql.includes("PostgreSQL database dump complete"))
      throw Error("Incomplete dump");
    await files(
      vm,
      { op: "write", path, create: true },
      new TextEncoder().encode(sql),
      signal,
    );
    if (!(await vm.sync({ timeout: 10000 })))
      throw Error("Backup flush not confirmed");
    return "Saved " + path;
  }
  if (action === "restore") {
    const id = (await compose(["ps", "-q", service])).trim();
    if (!/^[a-f0-9]{12,64}$/.test(id))
      throw Error("Select one database container");
    return run(
      vm,
      [
        "exec",
        "-i",
        id,
        "psql",
        "-X",
        "-1",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "postgres",
      ],
      signal,
      new TextDecoder().decode(await read(path)),
    );
  }
  throw Error("Unknown Compose action");
}
