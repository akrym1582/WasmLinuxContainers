// Never copy raw stderr into VS Code logs: it can include paths, URLs,
// environment values, stack traces or guest-controlled text.
export function windowsDiagnostic(stderr: string) {
  if (!stderr.trim()) return "標準エラー出力なし";
  const code = stderr.match(
    /\b(EACCES|EPERM|EBUSY|ENOENT|EEXIST|ENOTDIR|ENOSPC|ENOMEM|EADDRINUSE|ETIMEDOUT|ECONNRESET|ENOTFOUND|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)\b/,
  )?.[1];
  const detail = code ? " (" + code + ")" : "";
  const host = stderr.slice(Math.max(0, stderr.lastIndexOf("[host] ")));
  if (host.startsWith("[host] --distro debian:")) {
    if (
      /cannot write the cache directory|no writable cache directory/.test(host)
    )
      return "Debian キャッシュの書き込み先を確認してください" + detail;
    if (host.includes("bytes with SHA-256")) return "Debian イメージの検証失敗";
    const status = host.match(/GET https?:\/\/\S+: ([45]\d\d)\b/)?.[1];
    if (status) return "Debian 取得失敗 (HTTP " + status + ")";
    if (/cannot read https?:/.test(host))
      return "Debian イメージ一覧の取得失敗" + detail;
    if (/cannot download|download of/.test(host))
      return "Debian イメージの取得失敗" + detail;
    return "Debian イメージの準備失敗" + detail;
  }
  if (host.startsWith("[host] --mount")) return "/work 共有の確認失敗" + detail;
  if (host.startsWith("[host] --forward"))
    return "ポート転送の設定失敗" + detail;
  if (host.startsWith("[host] --data"))
    return "永続ディスクの準備失敗" + detail;
  if (host.startsWith("[host] cannot load"))
    return "起動ファイルの読み込み失敗" + detail;
  if (host.startsWith("[host] boot failed"))
    return "仮想マシンの起動失敗" + detail;
  if (host.startsWith("[host] kernel exited")) return "ゲストカーネル終了";
  return "標準エラー出力あり（詳細不明）" + detail;
}
