/* global require, process */
/* eslint @typescript-eslint/no-require-imports: "off" */
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const root = process.env.WLC_RUN,
  id = "ymknr1582.wasm-linux-containers";
const key = crypto
  .createHash("sha256")
  .update(fs.realpathSync.native(path.join(root, "work")).toLowerCase())
  .digest("hex");
const dir = path.join(root, "profile/User/globalStorage", id, key);
fs.mkdirSync(dir, { recursive: true });
const child = require("node:child_process").spawn(
  process.execPath,
  [
    path.join(
      root,
      "extensions",
      id + "-0.0.5/node_modules/unkernel/dist/cli.mjs",
    ),
    "--distro",
    "debian",
    "--data",
    path.join(dir, "data.img"),
    "--mem",
    "2048",
    "--size",
    "96x30",
  ],
  { cwd: dir },
);
child.stderr.pipe(process.stderr);
let text = "",
  sent = false;
child.stdout.on("data", (d) => {
  text += d;
  if (!sent && text.includes("Welcome to Debian")) {
    sent = true;
    child.stdin.write(
      "echo old > ~/upgrade-marker && echo seeded-$(uname -m) && sudo poweroff\r",
    );
  }
});
child.on("close", (code) => {
  process.stderr.write(text.slice(-500));
  process.exit(code || !text.includes("seeded-aarch64") ? 1 : 0);
});
require("node:timers")
  .setTimeout(() => child.kill(), 60000)
  .unref();
