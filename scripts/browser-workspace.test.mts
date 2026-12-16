import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startBrowserWorkspace } from "../out/browser-workspace.mjs";

test("browser command refuses an extension without the packaged web app", async () => {
  const root = await mkdtemp(join(tmpdir(), "wlc-missing-web-"));
  try {
    await assert.rejects(startBrowserWorkspace(root), /同梱版の VSIX/);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("packaged web server serves ranges, isolated origins, and opt-in relay metadata", async () => {
  // Build output normally lives under the package root, alongside its ws dependency.
  const root = await mkdtemp(join(process.cwd(), "out", "test-browser-"));
  try {
    const web = join(root, "out", "browser-web");
    const relay = join(root, "out", "browser-relay");
    await mkdir(join(web, "runtime"), { recursive: true });
    await mkdir(relay, { recursive: true });
    await cp("web/relay/server.mjs", join(relay, "server.mjs"));
    await cp("web/relay/policy.mjs", join(relay, "policy.mjs"));
    await cp("web/relay/inbound.mjs", join(relay, "inbound.mjs"));
    await writeFile(join(web, "index.html"), "<h1>WLC</h1>");
    await writeFile(join(web, "debian.erofs"), Buffer.from([1, 2, 3]));
    await writeFile(
      join(web, "runtime", "web.mjs"),
      "export const ready = true;",
    );
    const server = await startBrowserWorkspace(root, { port: 0 });
    try {
      const page = await fetch(server.url);
      assert.equal(page.status, 200);
      assert.equal(
        page.headers.get("cross-origin-opener-policy"),
        "same-origin",
      );
      assert.equal(
        page.headers.get("cross-origin-embedder-policy"),
        "require-corp",
      );
      assert.equal(await page.text(), "<h1>WLC</h1>");
      const range = await fetch(new URL("debian.erofs", server.url), {
        headers: { Range: "bytes=0-0" },
      });
      assert.equal(range.status, 206);
      assert.equal(range.headers.get("content-range"), "bytes 0-0/3");
      assert.deepEqual(
        new Uint8Array(await range.arrayBuffer()),
        Uint8Array.of(1),
      );
      const denied = await fetch(server.url, {
        headers: { Origin: "https://example.test" },
      });
      assert.equal(denied.status, 403);
      const metadata = await fetch(new URL("__wlc/egress", server.url));
      assert.equal(metadata.status, 200);
      assert.equal(typeof (await metadata.json()).path, "string");
      const method = await fetch(server.url, { method: "POST" });
      assert.equal(method.status, 405);
      const port = Number(new URL(server.url).port);
      await assert.rejects(startBrowserWorkspace(root, { port }), {
        code: "EADDRINUSE",
      });
    } finally {
      server.dispose();
    }

    const offline = await startBrowserWorkspace(root, { port: 0, allow: "" });
    try {
      assert.equal(
        (await fetch(new URL("__wlc/egress", offline.url))).status,
        404,
      );
    } finally {
      offline.dispose();
    }
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
