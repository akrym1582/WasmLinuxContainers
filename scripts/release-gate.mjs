import process from "node:process";
import { error as reportError } from "node:console";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const approvalPath = "release/redistribution.json";
const requiredFiles = [
  "LICENSE",
  "THIRD-PARTY-NOTICES.md",
  "release/CORRESPONDING-SOURCE.md",
];
const sha = (value) => createHash("sha256").update(value).digest("hex");

function readRequired(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`Missing ${path} in the selected release source.`, {
        cause: error,
      });
    }
    throw error;
  }
}

function readJson(path) {
  const contents = readRequired(path);
  try {
    return JSON.parse(contents.toString("utf8"));
  } catch (error) {
    throw new Error(`Invalid JSON in ${path} in the selected release source.`, {
      cause: error,
    });
  }
}

try {
  const approval = readJson(approvalPath);
  if (!approval || typeof approval !== "object" || Array.isArray(approval)) {
    throw new Error(`${approvalPath} must contain a JSON object.`);
  }
  const lock = readJson("package-lock.json");
  // Exclude the root package's version bump and dev-only packages.
  const runtime = Object.entries(lock.packages)
    .filter(([path, entry]) => path && !entry.dev)
    .sort(([a], [b]) => a.localeCompare(b, "en"));
  if (approval.runtimeLockSha256 !== sha(JSON.stringify(runtime))) {
    throw new Error(
      "Runtime dependencies differ from the distribution record. Review the selected source's runtime dependencies.",
    );
  }
  for (const path of requiredFiles) {
    const file = readRequired(path);
    if (file.length === 0 || approval.files?.[path] !== sha(file)) {
      throw new Error(
        `${path} is empty or differs from the reviewed distribution record.`,
      );
    }
  }
} catch (error) {
  reportError("Public distribution is blocked.");
  reportError(error.message);
  reportError(
    "Complete and commit the redistribution review described in docs/distribution.md before publishing.",
  );
  reportError(
    "To verify the build without publishing, run the workflow with publish_github and publish_marketplace both off.",
  );
  process.exitCode = 1;
}
