import assert from "node:assert/strict";
import { test } from "node:test";
import {
  windowsDiagnostic,
  windowsIoDetail,
} from "../out/windows-diagnostic.js";

test("Windows startup diagnostics identify the failing step without logging user data", () => {
  const prefix = "[host] --distro debian: ";
  for (const [error, expected] of [
    [
      prefix + "cannot write the cache directory PRIVATE: EPERM",
      "キャッシュの書き込み先を確認してください (EPERM)",
    ],
    [
      prefix + "cannot read https://PRIVATE/distros.json: fetch failed",
      "一覧の取得失敗",
    ],
    [prefix + "GET https://PRIVATE/image: 403 Forbidden", "HTTP 403"],
    [prefix + "cannot download https://PRIVATE", "イメージの取得失敗"],
    [prefix + "PRIVATE: got 1 bytes with SHA-256", "検証失敗"],
    ["[host] --mount: PRIVATE is not a directory", "/work"],
    ["[host] boot failed: PRIVATE", "仮想マシン"],
    ["Error: PRIVATE\ncode: 'ERR_MODULE_NOT_FOUND'", "ERR_MODULE_NOT_FOUND"],
    ["PRIVATE\r\n\x1b[31mPRIVATE", "詳細不明"],
  ]) {
    const result = windowsDiagnostic("[host] kernel PRIVATE\n" + error);
    assert(result.includes(expected), result);
    assert.doesNotMatch(result, /PRIVATE|[\r\n]/);
    assert(!result.includes("\x1b"));
  }
  assert.equal(windowsDiagnostic(""), "標準エラー出力なし");
});

test("Windows diagnostics only use a code from the selected failure line", () => {
  const warning = "[host] warning: EACCES: PRIVATE\r\n";
  const mount = "[host] --mount: PRIVATE is not a directory";
  assert.equal(windowsDiagnostic(warning + mount), "/work 共有の確認失敗");
  assert.equal(
    windowsDiagnostic(
      warning + "[host] boot failed: ENOMEM: PRIVATE\n    at PRIVATE",
    ),
    "仮想マシンの起動失敗 (ENOMEM)",
  );
  assert.equal(
    windowsDiagnostic(
      warning + "[host] --mount: C:\\ENOENT\\PRIVATE is not a directory",
    ),
    "/work 共有の確認失敗",
  );
});

test("child and pipe exceptions disclose only exact allowlisted error codes", () => {
  const error = new Error("spawn C:\\PRIVATE\\Code.exe failed");
  assert.equal(windowsIoDetail(error), "");
  assert.equal(windowsIoDetail("PRIVATE"), "");
  for (const code of ["EPIPE", "ENOENT", "EACCES"]) {
    assert.equal(
      windowsIoDetail(Object.assign(error, { code, path: "PRIVATE" })),
      " (" + code + ")",
    );
  }
  for (const code of ["PRIVATE", "EPIPE\nPRIVATE", ["ENOENT"]]) {
    assert.equal(windowsIoDetail({ code }), "");
  }
});
