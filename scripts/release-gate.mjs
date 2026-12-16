import process from "node:process";
import { error as reportError } from "node:console";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const sha = (value) => createHash("sha256").update(value).digest("hex");

try {
  const approval = JSON.parse(
    readFileSync("release/redistribution.json", "utf8"),
  );
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  // Exclude the root package's version bump and dev-only packages.
  const runtime = Object.entries(lock.packages)
    .filter(([path, entry]) => path && !entry.dev)
    .sort(([a], [b]) => a.localeCompare(b, "en"));
  if (approval.runtimeLockSha256 !== sha(JSON.stringify(runtime))) {
    throw new Error("Runtime dependencies differ from the distribution record");
  }
  for (const path of [
    "LICENSE",
    "THIRD-PARTY-NOTICES.md",
    "release/CORRESPONDING-SOURCE.md",
  ]) {
    const file = readFileSync(path);
    if (file.length === 0 || approval.files?.[path] !== sha(file)) {
      throw new Error(`${path} is missing or has not been reviewed`);
    }
  }
} catch (error) {
  reportError("Public distribution is blocked. See the release checklist.");
  reportError(error.message);
  process.exitCode = 1;
}
