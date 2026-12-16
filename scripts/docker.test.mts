import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { dockerLaunchArgs } from "../out/docker.js";

const dir = resolve("作業フォルダー with spaces");
const runner = join(dir, "docker-terminal.mjs");
const disk = join(dir, "data.img");

test("Docker launch uses separate arguments and at least 2 GiB", () => {
  assert.deepEqual(
    dockerLaunchArgs(runner, dir, disk, ["18081:8080"], {
      cpus: 2,
      memoryMiB: 1024,
    }),
    [runner, dir, disk, "2", "2048", "18081:8080"],
  );
});

test("Docker launch preserves higher memory and validates port forwards", () => {
  assert.deepEqual(
    dockerLaunchArgs(runner, dir, disk, [], { cpus: 1, memoryMiB: 3072 }),
    [runner, dir, disk, "1", "3072"],
  );
  assert.throws(() =>
    dockerLaunchArgs(runner, dir, disk, ["18081:8080", "18081:8081"], {
      cpus: 1,
      memoryMiB: 2048,
    }),
  );
});
