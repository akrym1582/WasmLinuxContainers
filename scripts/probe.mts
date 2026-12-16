import { spawn } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  statSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
assert(
  "Suspending" in WebAssembly && "promising" in WebAssembly,
  "JSPI required",
);
const [major, minor] = process.versions.node.split(".").map(Number);
assert(major > 24 || (major === 24 && minor >= 20), "Node >=24.20 required");
const dir = mkdtempSync(join(tmpdir(), "WLC 日本語 "));
const share = join(dir, "shared");
mkdirSync(share);
writeFileSync(join(dir, "private"), "private");
writeFileSync(join(share, "input"), "ok\r\n");
writeFileSync(
  join(share, "check.sh"),
  readFileSync("fixtures/check.sh", "utf8").replaceAll("\r", ""),
);
const manual = process.argv.includes("--manual");
for (const stage of ["first", "restart"]) {
  const start = Date.now();
  const args = [
    resolve("node_modules/unkernel/dist/cli.mjs"),
    "--cpus",
    "1",
    "--mem",
    "2048",
    "--distro",
    "debian",
    "--data",
    "data.img",
    "--mount",
    share + ":/work" + (stage === "first" ? "" : ":ro"),
    "--forward",
    "18081:8080",
  ];
  if (!manual)
    args.push(
      "--input-delay",
      "10",
      "--input",
      "sh /work/check.sh " + stage + "; sudo poweroff\n",
    );
  else console.log("sh /work/check.sh " + stage + "  # then sudo poweroff");
  const child = spawn(process.execPath, args, {
    cwd: dir,
    stdio: manual ? "inherit" : ["ignore", "pipe", "pipe"],
  });
  let log = "";
  for (const stream of [child.stdout, child.stderr])
    stream?.on("data", (b) => {
      log = (log + b).slice(-8192);
    });
  const timer = manual ? undefined : setTimeout(() => child.kill(), 180000);
  const code = await new Promise((ok, fail) =>
    child.once("error", fail).once("exit", ok),
  );
  clearTimeout(timer);
  console.log(stage, code, (Date.now() - start) / 1000, "s");
  if (child.killed) throw Error("timeout: inconclusive");
  if (!manual) {
    if (log.includes("cannot read https://"))
      console.error("image download failed");
    if (log.includes("EADDRINUSE")) console.error("port in use");
    console.log(
      log.match(/^(?:aarch64|VERSION_ID="\d+"|PASS-\w+|\d+ \d+ \d+)\r?$/gm),
    );
  }
  assert.equal(code, 0);
  if (!manual) assert(log.includes("PASS-" + stage));
  assert.equal(readFileSync(join(share, "result"), "utf8"), "guest-ok\n");
  for (const name of ["temp", "delete-me", "readonly-test"])
    assert(!existsSync(join(share, name)));
  console.log(statSync(join(dir, "data.img")).blocks * 512, "allocated bytes");
}
