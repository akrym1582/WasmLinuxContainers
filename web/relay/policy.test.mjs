import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalHost,
  destination,
  hostAllowed,
  parseAllowList,
} from "./policy.mjs";

test("opt-in grammar: limited default, exact domains, descendants, and explicit public mode", () => {
  const defaults = parseAllowList();
  assert.equal(defaults.mode, "restricted");
  assert.deepEqual(defaults.entries, [
    "registry.npmjs.org",
    "registry-1.docker.io",
    "auth.docker.io",
    "production.cloudfront.docker.com",
    "docker-images-prod.s3.dualstack.us-east-1.amazonaws.com",
    "docker-images-prod.6aa30f8b08e16409b46e0173d6de2f56.r2.cloudflarestorage.com",
  ]);
  assert.ok(!hostAllowed(defaults, "hub.docker.com"));
  assert.ok(!hostAllowed(defaults, "example.org"));
  assert.equal(parseAllowList(""), null);
  assert.equal(parseAllowList(" "), null);
  const policy = parseAllowList("Registry.NPMJS.Org.,*.example.org");
  assert.ok(hostAllowed(policy, "registry.npmjs.org"));
  assert.ok(hostAllowed(policy, "a.b.example.org"));
  assert.ok(!hostAllowed(policy, "example.org"));
  assert.ok(!hostAllowed(policy, "fake-example.org"));
  assert.ok(
    !hostAllowed(
      parseAllowList("registry.npmjs.org"),
      "registry.npmjs.org.example.org",
    ),
  );
  assert.equal(parseAllowList("*").mode, "public");
  for (const bad of [
    "*,example.org",
    "https://example.org",
    "",
    "*example.org",
    "*.*.org",
  ]) {
    if (bad) assert.throws(() => parseAllowList(bad));
  }
});

test("only safe hostname syntax and web ports, even when set to *", async () => {
  const publicMode = parseAllowList("*");
  const invalid = [
    "localhost",
    "thing.local",
    "api.home.arpa",
    "host.internal",
    "127.0.0.1",
    "127.1",
    "0x7f000001",
    "0177.0.0.1",
    "2130706433",
    "::1",
    "::ffff:127.0.0.1",
    "demo.org:443",
    "friendly.org@bad.org",
    "a..org",
    "a.org..",
  ];
  for (const name of invalid) assert.equal(canonicalHost(name), null, name);
  const shouldNotResolve = async () => {
    throw Error("Denied destination reached DNS");
  };
  for (const name of invalid)
    assert.equal(
      await destination(publicMode, name, 443, shouldNotResolve),
      null,
      name,
    );
  assert.equal(
    await destination(publicMode, "registry.npmjs.org", 22, shouldNotResolve),
    null,
  );
  assert.equal(
    await destination(
      parseAllowList("example.org"),
      "registry.npmjs.org",
      443,
      shouldNotResolve,
    ),
    null,
  );
});

test("all DNS answers must be public and the checked IP is returned for the socket", async () => {
  const policy = parseAllowList("registry.npmjs.org");
  for (const blocked of [
    "127.0.0.1",
    "10.1.1.1",
    "192.168.1.1",
    "172.31.0.1",
    "169.254.169.254",
    "100.64.0.1",
    "198.18.0.1",
    "239.1.1.1",
    "::1",
  ]) {
    assert.equal(
      await destination(policy, "registry.npmjs.org.", 443, async () => [
        "1.1.1.1",
        blocked,
      ]),
      null,
    );
  }
  assert.equal(
    await destination(policy, "Registry.NPMJS.org", 443, async (name) => {
      assert.equal(name, "registry.npmjs.org.");
      return ["104.16.24.34", "104.16.28.34"];
    }),
    "104.16.24.34",
  );
});
