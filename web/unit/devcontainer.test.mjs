import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { parseDevContainer } from "../src/devcontainer.mjs";

const image = "mcr.microsoft.com/devcontainers/javascript-node:1-22-bookworm";
const from = (overrides) =>
  parseDevContainer(JSON.stringify({ image, ...overrides }));

test("loads an image-only VS Code JSONC manifest into a plain plan", () => {
  const text =
    "\ufeff{/* shipped preset */\r\n" +
    '  "name": "React/Vite: /* ordinary text */ // demo", // JSONC comment\r\n' +
    '  "image": "' +
    image +
    '",\r\n' +
    '  "workspaceFolder": "/workspaces/react-vite",\r\n' +
    '  "forwardPorts": [5173, /* trailing comma */],\r\n' +
    "} // end";
  assert.deepEqual(parseDevContainer(text), {
    image,
    workspaceFolder: "/workspaces/react-vite",
    forwardPorts: [5173],
  });
});

test("defaults only absent keys and supports an empty forwarding list", () => {
  assert.deepEqual(from({}), {
    image,
    workspaceFolder: "/work",
    forwardPorts: [],
  });
  assert.deepEqual(from({ forwardPorts: [] }).forwardPorts, []);
  for (const property of ["image", "workspaceFolder", "forwardPorts", "name"])
    assert.throws(() => from({ [property]: null }), new RegExp(property));
});

test("accepts digest references and registries with ports, without normalization", () => {
  for (const ref of [
    "debian",
    "docker.io/library/debian:13",
    "localhost:5000/team/container_image:Build-12",
    "ghcr.io/example/base:tag@sha256:" + "a0".repeat(32),
    "registry.internal/team/base@sha256:" + "ab".repeat(32),
  ])
    assert.equal(from({ image: ref }).image, ref);
});

test("rejects bad references, URL schemes, interpolation and leading flag syntax", () => {
  for (const ref of [
    "",
    "--privileged",
    "-base",
    "library/-base",
    "example/base:--name",
    "https://example.com/base",
    "example.com/base?platform=arm64",
    "user:secret@example.com/team/base",
    "example.com//base",
    "team/../base",
    "example.com:0/base",
    "localhost:65536/base",
    "a/B",
    "base:tag extra",
    "base:tag\n",
    "base:\u0000",
    "base; id",
    "base\\image",
    "\u0024{localEnv:IMAGE}",
    "base@sha256:" + "z".repeat(64),
    "base@sha256:" + "A".repeat(64),
    "base@sha256:deadbeef",
  ])
    assert.throws(
      () => from({ image: ref }),
      /image must be one OCI image reference/,
      ref,
    );
});

test("requires a non-root, absolute, canonical POSIX workspace path", () => {
  assert.equal(
    from({ workspaceFolder: "/workspaces/.editing/demo_v1.2" }).workspaceFolder,
    "/workspaces/.editing/demo_v1.2",
  );
  for (const folder of [
    "relative",
    "relative/subdir",
    "-argument",
    "--workdir",
    "C:\\Users\\me",
    "\\\\host\\share",
    "//etc",
    "/",
    "/work/",
    "/work//react",
    "/work/../etc",
    "/work/./react",
    "/../../etc",
    "/work/%2e%2e/etc",
    "/work/has space",
    "/work/react\n",
    "/work/a\0b",
    "/work/react\u000b",
    "/work/a\tb",
    "/work/\u00a0demo",
    "/work/-option",
    "/work/a:b",
    "/work/$HOME",
    "/work/${localWorkspaceFolder}",
    "/work/&evil",
  ])
    assert.throws(
      () => from({ workspaceFolder: folder }),
      /workspaceFolder/,
      folder,
    );
});

test("accepts one numeric guest port only; host mappings and range strings are rejected", () => {
  for (const port of [1, 5173, 65535])
    assert.deepEqual(from({ forwardPorts: [port] }).forwardPorts, [port]);
  for (const ports of [
    5173,
    "5173",
    ["5173"],
    ["localhost:5173"],
    ["5173:5173"],
    ["5000-5002"],
    [0],
    [65536],
    [-1],
    [12.5],
    [true],
    [{}],
    [5173, 5174],
  ])
    assert.throws(() => from({ forwardPorts: ports }), /forwardPorts/);
});

test("fails closed on runtime-affecting or unknown fields", () => {
  for (const key of [
    "privileged",
    "capAdd",
    "securityOpt",
    "mounts",
    "runArgs",
    "workspaceMount",
    "build",
    "dockerFile",
    "dockerComposeFile",
    "service",
    "features",
    "overrideCommand",
    "initializeCommand",
    "onCreateCommand",
    "updateContentCommand",
    "postCreateCommand",
    "postStartCommand",
    "postAttachCommand",
    "containerEnv",
    "remoteEnv",
    "portsAttributes",
    "customizations",
    "futureSetting",
    "constructor",
    "prototype",
    "__proto__",
  ])
    assert.throws(
      () => from({ [key]: "never acted upon" }),
      /unsupported property/,
    );
  assert.throws(() => from({ name: ["arbitrary"] }), /name/);
  assert.throws(() => from({ name: "readable\nbut control" }), /name/);
});

test("rejects duplicate decoded keys, including escaped spellings", () => {
  assert.throws(
    () => parseDevContainer('{"image":"a","image":"b"}'),
    /duplicate key/,
  );
  assert.throws(
    () => parseDevContainer('{"image":"a","im\\u0061ge":"b"}'),
    /duplicate key/,
  );
  assert.throws(
    () => parseDevContainer('{"image":"a","\\u005f_proto__":"b"}'),
    /unsupported property/,
  );
});

test("rejects malformed JSON instead of treating arbitrary JavaScript as a manifest", () => {
  for (const bad of [
    "",
    "/* comment only */",
    "/* unterminated",
    "[]",
    "null",
    '{image:"a"}',
    '{"image":"a"} {}',
    "{\"image\":'a'}",
    '{"image":"a",,}',
    '{"image":"a", "forwardPorts":[,]}',
    '{"image":"a","name":"\\x00"}',
    '{"image":"a","name":"literal\nnewline"}',
    '{"image":"a","forwardPorts":[0x100]}',
    '{"image":"a","forwardPorts":[1e999]}',
    '{"image":"a","forwardPorts":[1/**/2]}',
  ])
    assert.throws(() => parseDevContainer(bad), /devcontainer.json:/, bad);
});

test("bounds untrusted documents and recursion", () => {
  assert.throws(() => parseDevContainer(" ".repeat(65_537)), /64 KiB/);
  assert.throws(
    () =>
      parseDevContainer(
        '{"image":' + "[".repeat(25) + '"a"' + "]".repeat(25) + "}",
      ),
    /nesting/,
  );
  assert.throws(
    () => parseDevContainer(Buffer.from('{"image":"a"}')),
    /JSONC text/,
  );
});

test("the shared VS Code fixture uses a pinned Node image and Vite port", async () => {
  const url = new URL(
    "../react-starter/.devcontainer/devcontainer.json",
    import.meta.url,
  );
  const plan = parseDevContainer(await readFile(url, "utf8"));
  assert.match(
    plan.image,
    /^docker\.io\/library\/node:24-bookworm-slim@sha256:[0-9a-f]{64}$/u,
  );
  assert.equal(plan.workspaceFolder, "/workspaces/react-vite");
  assert.deepEqual(plan.forwardPorts, [5173]);
});

test("project plans accept a restricted user and refuse unsafe mount targets", () => {
  const project = (options) =>
    parseDevContainer(JSON.stringify({ image, ...options }), { project: true });
  assert.deepEqual(
    project({
      remoteUser: "node",
      workspaceFolder: "/workspaces/app",
      forwardPorts: [3000],
    }),
    {
      image,
      workspaceFolder: "/workspaces/app",
      forwardPorts: [3000],
      remoteUser: "node",
    },
  );
  assert.equal(project({}).remoteUser, "1000:1000");
  for (const remoteUser of ["root", "0", "0:1000", "1000:0", "-node", null])
    assert.throws(() => project({ remoteUser }), /remoteUser/);
  for (const workspaceFolder of ["/etc/project", "/var/run", "/root", "/proc"])
    assert.throws(() => project({ workspaceFolder }), /workspaceFolder/);
  for (const field of ["postCreateCommand", "mounts", "runArgs", "privileged"])
    assert.throws(() => project({ [field]: "never" }), /unsupported property/);
});

test(
  "startup cleanup releases only a Docker self-bind on this guest's tmpfs",
  { skip: process.platform === "win32" },
  async () => {
    const { stopDevContainer } =
      await import("../src/devcontainer-runtime.mjs");
    const { spawnSync } = await import("node:child_process");
    const lab = "/tmp/wlc-browser-devcontainer";
    for (const [parent, child, want] of [
      ["ours", "ours[/docker]", [lab + "/docker", lab]],
      ["ours", "ours", [lab + "/docker", lab]],
      ["ours", "", [lab]],
      ["ours", "foreign", []],
      ["foreign", "ours", []],
    ]) {
      let stdout;
      const vm = {
        async exec(command, args) {
          assert.equal(command, "sh");
          const script =
            `
       findmnt(){ if [ "$5" = "$LAB" ]; then echo "$PARENT"; else echo "$CHILD"; fi; }
       readlink(){ return 1; }
       rm(){ exit 99; }
       umount(){ echo "$1"; }
     ` + args[1];
          const result = spawnSync(
            "/bin/sh",
            ["-ec", script, ...args.slice(2)],
            {
              encoding: "utf8",
              env: {
                PATH: "/nonexistent",
                PARENT: parent,
                CHILD: child,
                LAB: lab,
              },
            },
          );
          stdout = result.stdout;
          return {
            exitCode: result.status,
            stdout: result.stdout,
            stderr: result.stderr,
          };
        },
      };
      await stopDevContainer(vm, { prepared: true, mountSource: "ours" });
      assert.equal(typeof stdout, "string");
      assert.deepEqual(stdout.trim().split("\n").filter(Boolean), want);
    }
  },
);
