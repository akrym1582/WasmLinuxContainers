// Local test double for gh; no network access.
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import process from "node:process";

const file = process.env.GH_FIXTURE_STATE;
const log = process.env.GH_FIXTURE_CALLS;
if (!file || !log) throw new Error("Fixture paths required");
const [, , group, action, tag, artifact] = process.argv;
let state = JSON.parse(readFileSync(file, "utf8"));

if (group === "api") {
  process.stdout.write(JSON.stringify([state ? [state] : []]));
} else {
  if (group !== "release" || tag !== "v0.0.2") throw new Error("Bad request");
  appendFileSync(log, action + "\n");
  if (action === "create" && !state) {
    state = { draft: true, tag_name: tag, assets: [] };
  } else if (action === "edit" && state?.draft && state.assets.length === 1) {
    state.draft = false;
  } else if (action === "upload" && state && state.assets.length === 0) {
    state.assets.push({
      name: basename(artifact),
      state: "uploaded",
      digest:
        "sha256:" +
        createHash("sha256").update(readFileSync(artifact)).digest("hex"),
    });
  } else {
    throw new Error("Unexpected write");
  }
  writeFileSync(file, JSON.stringify(state));
}
