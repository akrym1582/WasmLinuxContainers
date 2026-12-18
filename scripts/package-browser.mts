import { stageRoslyn } from "./stage-roslyn.mts";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  cp,
  mkdir,
  lstat,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = resolve(root, "web/dist");
async function digest(path: string, base: string) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(resolve(base, path))) {
    hash.update(part);
  }
  return hash.digest("hex");
}

async function inventory(path: string, base = root): Promise<string[]> {
  const entries = await readdir(resolve(base, path), { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const child = `${path}/${entry.name}`;
        if (entry.isDirectory()) return inventory(child, base);
        if (!entry.isFile()) {
          throw new Error(`Unexpected non-file in browser staging: ${child}`);
        }
        return [child];
      }),
    )
  ).flat();
}

async function hashes(paths: string[], base = root) {
  return Object.fromEntries(
    await Promise.all(
      paths.sort().map(async (path) => [path, await digest(path, base)]),
    ),
  );
}

for (const file of [
  "index.html",
  "debian.erofs",
  "runtime/web.mjs",
  "devcontainer/engine.tgz",
  "devcontainer/runtime.json",
  "devcontainer/notices/packages.tsv",
  "git-runtime/packages.tgz",
  "git-runtime/runtime.json",
  "git-runtime/notices/packages.tsv",
]) {
  if (!(await stat(resolve(dist, file)).catch(() => null))?.isFile())
    throw new Error(
      "Incomplete web/dist. Prepare Debian, Git and Dev Container assets on Linux, then run the web build.",
    );
}
// Vite clears dist on build, but don't ship a starter from a stale dist or
// an earlier public asset generation.
const starterFile =
  /(?:^|[/])(?:react-starter(?:[./]|$)|starter-notices\.json$|base-encode\.txt$|seahash\.txt$|serde-detach-mpl\.txt$|rust-linked-notices\.md$)/u;
const starterCode =
  /react-starter\.tgz|wlc-react-devcontainer|wlc-preview\.pl|\.wlc-devcontainer-v1|Start sample server|Set up React\/Vite|Start React Dev Container|\/workspaces\/react-vite/u;
for (const file of await inventory("web/dist")) {
  if (
    starterFile.test(file) ||
    ((file === "web/dist/index.html" ||
      /^web\/dist\/assets\/.*\.m?js$/u.test(file)) &&
      starterCode.test(await readFile(resolve(root, file), "utf8")))
  ) {
    throw new Error(
      `Stale starter asset in web/dist: ${file}. Rebuild from clean assets.`,
    );
  }
}
// Build in isolation. A failed combined build must never change the manifest
// or leave browser assets behind for desktop-only packages.
const stage = await mkdtemp(resolve(tmpdir(), "wlc-combined-"));
try {
  const manifest = JSON.parse(
    await readFile(resolve(root, "package.json"), "utf8"),
  );
  manifest.browser = "./out/browser.js";
  manifest.contributes.keybindings = [
    ...(manifest.contributes.keybindings ?? []),
    {
      command: "wasmLinuxContainers.debugGuest",
      key: "f5",
      when: "isWeb && editorTextFocus && resourceScheme == wlc && resourceExtname == .cs && !inDebugMode",
    },
  ];
  manifest.contributes.breakpoints = [{ language: "csharp" }];
  manifest.contributes.debuggers = [
    {
      type: "wlc-coreclr",
      label: "Debian .NET (experimental)",
      languages: ["csharp"],
      configurationAttributes: { launch: { properties: {} } },
    },
  ];
  manifest.activationEvents = ["onFileSystem:wlc"];
  manifest.capabilities.virtualWorkspaces = {
    supported: "limited",
    description:
      "The web terminal uses browser storage. Desktop commands require a local folder.",
  };
  for (const command of manifest.contributes.commands) {
    if (
      ![
        "wasmLinuxContainers.openInDebian",
        "wasmLinuxContainers.launchOptions",
        "wasmLinuxContainers.start",
        "wasmLinuxContainers.stop",
        "wasmLinuxContainers.showLog",
      ].includes(command.command)
    )
      command.enablement = "!isWeb";
  }
  for (const [name, title] of Object.entries({
    openFiles: "Open Debian Folder",
    dotnet: "Manage Guest .NET",
    debugGuest: "Debug Guest .NET Project",
    compose: "Manage Guest Compose Project",
    npmRestore: "Restore Guest npm Dependencies",
    vite: "Run Guest Vite",
    preview: "Preview Guest Port",
    importGithub: "Import Public GitHub Snapshot",
    publishGithub: "Publish Committed Snapshot Changes",
  })) {
    manifest.contributes.commands.push({
      command: "wasmLinuxContainers." + name,
      title,
      category: "Wasm Linux Containers",
      enablement: "isWeb",
    });
  }
  const palette = manifest.contributes.menus.commandPalette;
  palette.push({ command: "wasmLinuxContainers.openFiles", when: "false" });
  for (const { command, enablement } of manifest.contributes.commands) {
    if (
      enablement &&
      !palette.some((entry: { command: string }) => entry.command === command)
    )
      palette.push({ command, when: enablement });
  }
  await writeFile(
    resolve(stage, "package.json"),
    JSON.stringify(manifest, null, 2),
  );
  for (const name of [
    ".vscodeignore",
    "package-lock.json",
    "README.md",
    "README.ja.md",
    "THIRD-PARTY-NOTICES.md",
    "LICENSE",
    "docs",
    "guest",
    "out",
    "node_modules",
  ])
    await cp(resolve(root, name), resolve(stage, name), { recursive: true });
  // Only the release workflow requests the gate-generated source notice.
  // Never copy the release directory or its review controls.
  if (process.argv.includes("--with-source-notice")) {
    const notice = "release/CORRESPONDING-SOURCE.md";
    const file = resolve(root, notice);
    if (
      !(await lstat(resolve(root, "release"))).isDirectory() ||
      !(await lstat(file)).isFile()
    )
      throw Error("Expected a regular generated source notice.");
    await cp(file, resolve(stage, notice));
  }
  const { bundleEntry } = await import("../web/scripts/bundle-entry.mjs");
  await bundleEntry(resolve(stage, "out"));
  await rm(resolve(stage, "out/github.js"));
  for (const file of [
    "guest-csharp",
    "guest-dotnet",
    "guest-members",
    "tool-path",
  ])
    await rm(resolve(stage, "out/" + file + ".js"));
  const app = resolve(stage, "out/browser-web");
  const relay = resolve(stage, "out/browser-relay");
  const provenance = resolve(stage, "out/browser-provenance.json");
  await mkdir(app);
  await mkdir(relay);
  await cp(dist, app, { recursive: true });
  // The CommonJS web entry includes Rolldown's interop helpers.
  for (const [source, target] of [
    ["LICENSE", "rolldown.txt"],
    ["THIRD-PARTY-LICENSE", "rolldown-third-party.txt"],
  ] as const) {
    await cp(
      resolve(root, "web/node_modules/rolldown", source),
      resolve(app, "licenses", target),
    );
  }
  for (const name of [
    "linux.mjs",
    "git-runtime.mjs",
    "vscode-worker.mjs",
    "workspace.mjs",
    "compose.mjs",
    "guest-queue.mjs",
    "tool-pipe.mjs",
    "dotnet.mjs",
    "roslyn-project.mjs",
    "roslyn-worker.mjs",
    "devcontainer-runtime.mjs",
    "devcontainer.mjs",
    "development.mjs",
    "preview-client.mjs",
    "vite-socket.mjs",
    "vscode-image.mjs",
  ])
    await cp(resolve(root, "web/src", name), resolve(app, name));
  for (const file of ["server.mjs", "policy.mjs", "inbound.mjs"])
    await cp(resolve(root, "web/relay", file), resolve(relay, file));
  // The desktop project launcher imports the exact same JSONC parser the
  // browser project compiles, not a separate implementation.
  await cp(
    resolve(root, "web/src/devcontainer.mjs"),
    resolve(relay, "devcontainer.mjs"),
  );
  const members = await mkdtemp(resolve(tmpdir(), "wlc-roslyn-"));
  try {
    await stageRoslyn(root, members, app);
  } finally {
    await rm(members, { recursive: true, force: true, maxRetries: 3 });
  }
  const inputs = await hashes([
    "web/roslyn/packages.lock.json",
    "web/roslyn/global.json",
    "web/roslyn/BrowserMembers.csproj",
    "web/roslyn/Program.cs",
    "package-lock.json",
    "web/package-lock.json",
    "web/probes/browser-docker/debs.lock",
    "web/git-debs.lock",
  ]);
  const files = await hashes(
    [
      ...(await inventory("out/browser-web", stage)),
      ...(await inventory("out/browser-relay", stage)),
    ],
    stage,
  );
  await writeFile(
    provenance,
    JSON.stringify(
      { format: "wlc-browser-vsix-inputs-v1", inputs, files },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  const vsce = resolve(root, "node_modules/@vscode/vsce/vsce");
  const result = spawnSync(
    process.execPath,
    [
      vsce,
      "package",
      "--skip-license",
      ...(process.argv.includes("--with-source-notice")
        ? ["--githubBranch", "v" + manifest.version]
        : []),
      "--out",
      resolve(root, "wasm-linux-containers-browser.vsix"),
    ],
    { cwd: stage, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(stage, { recursive: true, force: true, maxRetries: 3 });
}
