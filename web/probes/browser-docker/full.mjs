import assert from "node:assert/strict";
import { chromium } from "playwright";
import { makeReactPreview } from "../../src/react-preview.mjs";
const origin = process.env.WLC_PROBE_ORIGIN ?? "http://127.0.0.1:4291";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
try {
  const page = await browser.newPage();
  const requests = [];
  await page.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(`${origin}/`)) return route.continue();
    requests.push(u);
    return route.abort();
  });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  page.on("console", (m) => console.log(m.text().slice(0, 1600)));
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => !!window.vm, {}, { timeout: 90000 });
  const details = await page.evaluate(async () => {
    const put = async (where, assets) => {
      const fs = new MemoryFs();
      for (const asset of assets) {
        const resp = await fetch("/" + asset, {
          signal: AbortSignal.timeout(120000),
        });
        if (!resp.ok) throw Error(asset + " " + resp.status);
        fs.writeFile("/" + asset, new Uint8Array(await resp.arrayBuffer()));
      }
      return vm.mount(where, fs, { readOnly: true });
    };
    window.checked = async (cmd, args, opts = {}) => {
      const r = await vm.exec(cmd, args, {
        user: "root",
        signal: AbortSignal.timeout(180_000),
        ...opts,
      });
      if (r.exitCode !== 0) throw Error(cmd + " " + r.stderr);
      return r.stdout;
    };
    window.runScript = async (path) => {
      const proc = await vm.spawn("sh", [path], { user: "root" });
      const decoder = new TextDecoder();
      const drained = proc.output.pipeTo(
        new WritableStream({ write: (x) => console.log(decoder.decode(x)) }),
      );
      const ended = await proc.ended;
      await drained.catch(() => {});
      if (ended.code !== 0) {
        console.log(
          await vm.exec("tail", ["-60", "/run/wlc-docker.log"], {
            user: "root",
          }),
        );
        throw Error("Failed " + path + " " + JSON.stringify(ended));
      }
    };
    await put("/wlc-assets", [
      "docker-debian-arm64.tgz",
      "prepare.sh",
      "daemon.sh",
      "smoke.sh",
      "vite.sh",
      "dev.sh",
    ]);
    await runScript("/wlc-assets/prepare.sh");
    const daemon = await vm.spawn("sh", ["/wlc-assets/daemon.sh"], {
      user: "root",
    });
    void daemon.output
      .pipeTo(
        new WritableStream({
          write: (x) => console.log(new TextDecoder().decode(x)),
        }),
      )
      .catch(() => {});
    void daemon.ended.then((status) =>
      console.log("DAEMON_ENDED", JSON.stringify(status)),
    );
    await runScript("/wlc-assets/smoke.sh");
    console.log("FIRST_CONTAINER_DONE");
    const starter = await put("/wlc-react-assets", ["react-starter.tgz"]);
    await runScript("/wlc-assets/vite.sh");
    await starter.unmount();
    return await checked("sh", [
      "-ec",
      "awk '$2 == \"00000000\" { found = 1 } END { exit found }' /proc/net/route && uname -m",
    ]);
  });
  assert.match(details, /aarch64/);
  console.log(
    "Docker and Vite build in browser guest ok; no external guest route",
  );
  async function render(expected) {
    const { js, css } = await page.evaluate(async () => {
      const d = "/tmp/wlc-docker-lab/fixture/project/.wlc-preview";
      return {
        js: await checked("cat", [d + "/app.js"]),
        css: await checked("cat", [d + "/app.css"]),
      };
    });
    const preview = makeReactPreview({ js, css });
    await page.evaluate((srcdoc) => {
      const prior = document.getElementById("preview");
      if (prior) prior.remove();
      const frame = document.createElement("iframe");
      frame.id = "preview";
      frame.sandbox = "allow-scripts";
      frame.title = "Docker proof preview";
      frame.srcdoc = srcdoc;
      document.body.append(frame);
    }, preview);
    const app = page
      .frameLocator("#preview")
      .frameLocator('iframe[title="React app"]');
    assert.equal(
      await app.getByRole("heading").innerText({ timeout: 20000 }),
      expected,
    );
    await app.getByRole("button", { name: "Count: 0" }).click();
    assert.equal(await app.getByRole("button").innerText(), "Count: 1");
    console.log("DOCKER_REACT_DOM_OK", expected);
  }
  await render("React runs inside browser Debian");
  await page.evaluate(async () => {
    const file = "/tmp/wlc-docker-lab/fixture/project/src/App.jsx";
    await checked("sed", [
      "-i",
      "s/React runs inside browser Debian/Edited React from Docker/",
      file,
    ]);
    await runScript("/wlc-assets/vite.sh");
  });
  await render("Edited React from Docker");
  const served = await page.evaluate(async () => {
    const dev = await vm.spawn("sh", ["/wlc-assets/dev.sh"], { user: "root" });
    void dev.output
      .pipeTo(
        new WritableStream({
          write: (x) => console.log(new TextDecoder().decode(x)),
        }),
      )
      .catch(() => {});
    try {
      for (let i = 0; i < 140; i++) {
        try {
          const response = await vm.fetch("http://127.0.0.1:5173/src/App.jsx", {
            signal: AbortSignal.timeout(2500),
            redirect: "error",
          });
          if (
            response.ok &&
            (await response.text()).includes("Edited React from Docker")
          )
            return true;
        } catch {}
        await new Promise((r) => setTimeout(r, 350));
      }
      return false;
    } finally {
      await vm.exec(
        "sh",
        [
          "-c",
          "DOCKER_HOST=unix:///run/wlc-docker.sock /tmp/wlc-docker-lab/engine/usr/bin/docker stop -t 1 wlc-vite-dev",
        ],
        { user: "root", signal: AbortSignal.timeout(15000) },
      );
    }
  });
  assert.equal(served, true);
  console.log("DOCKER_VITE_GUEST_LOOPBACK_OK");
  assert.deepEqual(requests, []);
  await page.evaluate(async () => {
    await checked("sh", [
      "-c",
      'kill -TERM "$(cat /run/wlc-docker.pid)" && sync',
    ]);
    vm.write("sudo poweroff\n");
  });
} finally {
  await browser.close();
}
