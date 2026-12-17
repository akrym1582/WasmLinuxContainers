import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  copyFile,
  cp,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const version = "0.3.0-261211-8c60aa6";
const size = 77_791_232;
const digest =
  "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78";
const release = `https://github.com/pithings/unkernel/releases/download/v${version}/debian.erofs`;
const publicDir = fileURLToPath(new URL("../public/", import.meta.url));
const packageDir = dirname(
  fileURLToPath(import.meta.resolve("unkernel/package.json")),
);
const image = join(publicDir, "debian.erofs");
const candidate = `${image}.${randomUUID()}.part`;

async function verified(path) {
  if ((await stat(path).catch(() => null))?.size !== size) return false;
  const hash = createHash("sha256");
  for await (const part of createReadStream(path)) hash.update(part);
  return hash.digest("hex") === digest;
}

await mkdir(publicDir, { recursive: true });
try {
  if (!(await verified(image))) {
    if (process.env.WLC_DEBIAN_IMAGE) {
      await copyFile(process.env.WLC_DEBIAN_IMAGE, candidate);
    } else {
      const response = await fetch(release, {
        signal: AbortSignal.timeout(240_000),
      });
      if (!response.ok || !response.body)
        throw new Error(`Debian download returned HTTP ${response.status}`);
      await pipeline(
        Readable.fromWeb(response.body),
        createWriteStream(candidate, { flags: "wx" }),
      );
    }
    if (!(await verified(candidate)))
      throw new Error(
        "Debian image size or SHA-256 does not match the pinned release",
      );
    await rename(candidate, image);
  }
} finally {
  await rm(candidate, { force: true });
}

const runtime = join(publicDir, "runtime");
await mkdir(runtime, { recursive: true });
await cp(join(packageDir, "dist"), runtime, {
  recursive: true,
  filter: (source) => !/^(?:node|cli)\.mjs$|\.d\.mts$/u.test(basename(source)),
});
for (const file of ["LICENSE", "LICENSE-MIT", "THIRD-PARTY.md"]) {
  await copyFile(join(packageDir, file), join(runtime, file));
}
// Remove the generated demo archive from an older workspace build. The legacy
// engineering probe, if requested, prepares its own archive after this step.
await rm(join(publicDir, "react-starter.tgz"), { force: true });
const npmNotices = join(publicDir, "licenses");
await mkdir(npmNotices, { recursive: true });
for (const [name, upstream, file] of [
  ["@xterm/xterm", "LICENSE", "xterm.txt"],
  ["@xterm/addon-fit", "LICENSE", "xterm-addon-fit.txt"],
  ["vite", "LICENSE.md", "vite.txt"],
]) {
  const license = fileURLToPath(
    new URL(`../node_modules/${name}/${upstream}`, import.meta.url),
  );
  await copyFile(license, join(npmNotices, file));
}
const runtimeNotices = join(npmNotices, "runtime");
await rm(runtimeNotices, { recursive: true, force: true });
const runtimeNoticesSource = fileURLToPath(
  new URL("../licenses/", import.meta.url),
);
const manifest = "runtime-notices.json";
const notices = JSON.parse(
  await readFile(join(runtimeNoticesSource, manifest), "utf8"),
);
await mkdir(runtimeNotices, { recursive: true });
for (const name of [manifest, ...notices.map(({ filename }) => filename)]) {
  if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(name))
    throw new Error("Invalid runtime notice filename");
  await copyFile(join(runtimeNoticesSource, name), join(runtimeNotices, name));
}
console.log(
  `Prepared unkernel ${version} and verified Debian image in web/public/.`,
);
