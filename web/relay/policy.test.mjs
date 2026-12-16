import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalHost,
  destination,
  hostAllowed,
  lanEnabled,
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
    "github.com",
    "dev.azure.com",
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

test("the two exact Git hosts can use HTTPS but not SSH or additional hosts", async () => {
  const defaults = parseAllowList();
  const resolve = async () => ["1.1.1.1"];
  const neverResolve = async () => assert.fail("Denied host must not hit DNS");
  for (const host of ["github.com", "dev.azure.com"]) {
    assert.equal(await destination(defaults, host, 443, resolve), "1.1.1.1");
    assert.equal(await destination(defaults, host, 22, neverResolve), null);
  }
  for (const host of [
    "github.com.example.org",
    "api.github.com",
    "ssh.dev.azure.com",
    "organization.visualstudio.com",
  ])
    assert.equal(await destination(defaults, host, 443, neverResolve), null);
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

test("LAN defaults on at the relay, with an explicit opt-out", () => {
  assert.equal(lanEnabled(), true);
  assert.equal(lanEnabled("1"), true);
  assert.equal(lanEnabled("0"), false);
  for (const bad of ["", "false", "192.168.1.20:8080", " "])
    assert.throws(() => lanEnabled(bad), /WLC_RELAY_LAN/);
});

test("only literal RFC1918 destinations can use any TCP port", async () => {
  const policy = { ...parseAllowList(), lan: true };
  const shouldNotResolve = async () => {
    throw Error("A literal destination must not reach DNS");
  };
  for (const ip of [
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.20",
  ]) {
    for (const port of [1, 80, 443, 8080, 65535])
      assert.equal(await destination(policy, ip, port, shouldNotResolve), ip);
    assert.equal(
      await destination({ ...policy, lan: false }, ip, 8080, shouldNotResolve),
      null,
    );
  }
  for (const ip of [
    "172.15.0.1",
    "172.32.0.1",
    "192.169.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "100.100.100.200",
    "198.18.0.1",
    "224.1.2.3",
    "8.8.8.8",
    "::ffff:10.0.0.1",
    "192.168.001.20",
    "3232235796",
    "192.168.1.20.",
  ])
    assert.equal(await destination(policy, ip, 8080, shouldNotResolve), null);
  for (const port of [0, -1, 65536, "8080", 1.5])
    assert.equal(
      await destination(policy, "192.168.1.20", port, shouldNotResolve),
      null,
    );
  assert.equal(
    await destination(policy, "registry.npmjs.org", 443, async () => [
      "192.168.1.20",
    ]),
    null,
  );
});
