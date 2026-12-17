import { test } from "node:test";
import assert from "node:assert/strict";
import { validateConfig, install } from "../src/compose.mjs";
const name = "wlc-test";
const make = () => ({
  name,
  networks: { default: { name: name + "_default", internal: true, ipam: {} } },
  services: {
    db: {
      image: "postgres:17-alpine",
      networks: { default: null },
      volumes: [{ type: "volume", target: "/data", source: "db", volume: {} }],
    },
  },
  volumes: { db: { name: name + "_db" } },
});
test("only allow isolated image projects", () => {
  assert.doesNotThrow(() => validateConfig(make(), name));
  for (const option of [
    { ports: [{ published: 5432 }] },
    { network_mode: "host" },
    { privileged: true },
    { volumes: [{ type: "bind", source: "/", target: "/host" }] },
    {
      volumes: [
        { type: "volume", source: "db", target: "/var/run/docker.sock" },
      ],
    },
    { build: {} },
    { cap_add: ["SYS_ADMIN"] },
    { container_name: "other" },
    { platform: "linux/amd64" },
    { devices: ["/dev/kvm"] },
  ]) {
    const config = make();
    Object.assign(config.services.db, option);
    assert.throws(() => validateConfig(config, name));
  }
  for (const key of ["networks", "volumes"]) {
    const config = make();
    Object.values(config[key])[0].external = true;
    assert.throws(() => validateConfig(config, name));
  }
  assert.throws(() => validateConfig(make(), "another"));
});
test("invalid import type cannot boot the Docker engine", async () => {
  await assert.rejects(install(null, {}, "remote"), /Invalid archive/);
});
test("reject dependencies waiting for health or completion before DNS starts", () => {
  const config = make();
  const dependency = { condition: "service_started", required: true };
  config.services.api = { image: "api", depends_on: { db: dependency } };
  assert.doesNotThrow(() => validateConfig(config, name));
  for (const condition of [
    "service_healthy",
    "service_completed_successfully",
  ]) {
    dependency.condition = condition;
    assert.throws(
      () => validateConfig(config, name),
      /depends_on.*service_started.*DNS/,
    );
  }
});
