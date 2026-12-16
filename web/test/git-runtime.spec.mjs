import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { expect, test } from "@playwright/test";

const address = "192.168.253.19"; // Reserved test-only loopback alias in CI.
const authorization =
  "Basic " + Buffer.from("fixture:wlc-fixture").toString("base64");
function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

test("bundled Git clones and pushes from Chromium's Debian; source and .git survive restart", async ({
  page,
}) => {
  test.skip(
    !process.env.WLC_TEST_GIT,
    "Requires built Git assets and the synthetic Git fixture address.",
  );
  test.setTimeout(200_000);
  const dir = await mkdtemp(join(tmpdir(), "wlc-git-fixture-"));
  const repo = join(dir, "fixture.git");
  const work = join(dir, "seed");
  let server;
  try {
    git(dir, "init", "-b", "main", "seed");
    git(dir, "init", "--bare", "-b", "main", "fixture.git");
    await writeFile(join(work, "project.txt"), "Initial test project\n");
    git(work, "add", "project.txt");
    git(
      work,
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "-m",
      "Fixture",
    );
    git(work, "push", repo, "HEAD:main");
    git(repo, "config", "http.receivepack", "true");

    server = createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      if (
        !/^\/fixture\.git\/(?:info\/refs|git-upload-pack|git-receive-pack)$/u.test(
          url.pathname,
        )
      ) {
        res.writeHead(404).end();
        return;
      }
      if (req.headers.authorization !== authorization) {
        res
          .writeHead(401, {
            "WWW-Authenticate": 'Basic realm="synthetic fixture"',
          })
          .end();
        return;
      }
      const child = spawn("git", ["http-backend"], {
        env: {
          PATH: process.env.PATH,
          GIT_PROJECT_ROOT: dir,
          GIT_HTTP_EXPORT_ALL: "1",
          REQUEST_METHOD: req.method,
          PATH_INFO: url.pathname,
          QUERY_STRING: url.search.slice(1),
          CONTENT_TYPE: req.headers["content-type"] ?? "",
          CONTENT_LENGTH: req.headers["content-length"] ?? "",
          REMOTE_USER: "fixture",
        },
        stdio: ["pipe", "pipe", "ignore"],
      });
      child.stdin.on("error", () => {});
      req.pipe(child.stdin);
      let pending = Buffer.alloc(0);
      child.stdout.on("data", (bytes) => {
        if (res.headersSent) {
          res.write(bytes);
          return;
        }
        pending = Buffer.concat([pending, bytes]);
        const end = pending.indexOf("\r\n\r\n");
        if (end === -1 && pending.length < 16_384) return;
        if (end === -1) {
          res.writeHead(502).end();
          child.kill();
          return;
        }
        for (const header of pending
          .subarray(0, end)
          .toString()
          .split("\r\n")) {
          const i = header.indexOf(":");
          if (i < 1) continue;
          const name = header.slice(0, i);
          const value = header.slice(i + 1).trim();
          if (name.toLowerCase() === "status")
            res.statusCode = Number(value.split(" ")[0]);
          else res.setHeader(name, value);
        }
        res.write(pending.subarray(end + 4));
      });
      child.on("error", () => res.destroy());
      child.on("close", () => res.end());
      res.on("close", () => child.kill());
    });
    server.listen(0, address);
    await once(server, "listening");
    const origin = `http://${address}:${server.address().port}/fixture.git`;

    const start = async () => {
      await page
        .getByRole("button", { name: "Start Debian", exact: true })
        .click();
      await expect(page.locator("#status")).toHaveText(
        "Debian is running (aarch64).",
        { timeout: 75_000 },
      );
    };
    const stop = async () => {
      await page
        .getByRole("button", { name: "Stop Debian", exact: true })
        .click();
      await expect(page.locator("#status")).toContainText("Debian stopped.", {
        timeout: 20_000,
      });
    };
    const terminal = page.locator("#terminal");
    const command = async (value, marker) => {
      await page.locator("#terminal .xterm-helper-textarea").focus();
      await page.keyboard.type(`${value} && printf 'WLC_%s_OK\\n' ${marker}`);
      await page.keyboard.press("Enter");
      await expect(terminal).toContainText(`WLC_${marker}_OK`, {
        timeout: 35_000,
      });
    };
    // Disposable fixture authentication only. Nothing is configured in Git or written to disk.
    const auth = `-c 'http.extraHeader=Authorization: ${authorization}'`;
    await page.goto("/");
    await start();
    await command(
      "git --version && test -x /usr/lib/git-core/git-remote-https",
      "VERSION",
    );
    await command(`git ${auth} clone '${origin}' real-checkout`, "CLONE");
    await command(
      "cd real-checkout && printf '%s\\n' changed-in-debian > project.txt && git add project.txt && git -c user.name=Fixture -c user.email=fixture@example.invalid commit -m 'Guest edit'",
      "COMMIT",
    );
    await stop();
    await page.reload();
    await start();
    await command(
      'cd real-checkout && test "$(git show HEAD:project.txt)" = changed-in-debian',
      "REOPEN",
    );
    await command(`git ${auth} push origin HEAD:refs/heads/wlc-test`, "PUSH");
    expect(git(repo, "show", "refs/heads/wlc-test:project.txt")).toBe(
      "changed-in-debian",
    );
    await stop();
  } finally {
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    await rm(dir, { recursive: true, force: true });
  }
});
