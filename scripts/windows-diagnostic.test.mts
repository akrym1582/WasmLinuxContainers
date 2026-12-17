import assert from "node:assert/strict";
import { test } from "node:test";
import { windowsDiagnostic } from "../out/windows-diagnostic.js";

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
