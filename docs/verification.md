# PR 0 / PR 1 検証記録

## Linux での実測

Node 24.22.3、JSPI 有効、unkernel 0.3.0-261211-8c60aa6。npm run probe を使用。初回はイメージ取得を含みます。時間はプロセス起動から終了までで、入力待ち10秒を含みます。メモリ設定 2048 MiB は消費量ではありません。

| 試験                         |     秒 | data.img 割当バイト | 出力                                                   |
| ---------------------------- | -----: | ------------------: | ------------------------------------------------------ |
| 初回                         | 13.669 |             2605056 | aarch64 / VERSION_ID="13" / 600 1000 1000 / PASS-first |
| 同じディスク                 | 11.036 |             2682880 | Read-only file system / PASS-restart                   |
| キャッシュあり・新規ディスク | 11.290 |             2605056 | PASS-first                                             |
| その再起動                   | 10.972 |             2682880 | PASS-restart                                           |

すべて終了コード 0。初回と再起動で kw-shutdown の clean 表示を確認。空白・日本語のパス、CRLF のバイト列、ホストとの双方向共有、rename、削除、ホームのマーカー、再起動時の書込拒否を検査。別の新規ディスクではマーカーなし。試験用一時ディレクトリは自動削除しません。

node scripts/tcp.mts は --distro none の nc で 127.0.0.1:18081 → 8080 の guest-ok と改行を照合し終了コード 0。Debian では nc が見つからず、Debian 内 HTTP は未確認。

npm test は strict コンパイルと Node 標準テスト15件。起動引数、ポート検証とループバック競合、Node.js の検出、信頼・ローカル制限、起動中の再実行拒否、ディスクの同時予約・分離・再オープンを確認。VS Code 本体での端末操作、別窓・復元、Windows 実機は未検証。永続化は実験扱い。終了コードだけでは正常なアンマウントの証明にならないため、必ず sudo poweroff を使用。実機で排他や終了検知に問題があれば永続化を保留し SDK プロセス方式を検討する。

## Desktop v0.0.8

The [combined-package Windows probe](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/50012480897) tested the bundled image change from #58 on Windows Server 2025 x64 with VS Code 1.151.0. With the distribution list unavailable, the public v0.0.7 control reported a fetch failure. Fresh and upgraded profiles using the candidate started Debian without requesting the list. The v0.0.5 upgrade preserved the workspace disk and cached image. A test path containing “OneDrive” does not exercise real cloud synchronization. The reported Windows 11 setup and Windows container launches remain unverified.

## Desktop v0.0.6

[PR #53](https://github.com/akrym1582/WasmLinuxContainers/pull/53) tested the desktop changes at `679000f9d42f4f231a27ce97a157efa74b0a9fe2`. With VS Code 1.151.0 and built-in Node.js 24.22.3 on Windows Server 2025 x64, **Start Linux** displayed a Debian prompt, accepted input, returned `aarch64`, read `/work`, powered off with exit code 0 and started again. The built-in runtime uses a VS Code pseudoterminal on Windows to avoid the blank console. Resizing after startup is unsupported. Windows 11 and Windows Docker and Dev Container launches have not been verified with this change.

[Linux CI](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49992249041/job/154098466562) used VS Code in Node mode with the unpacked combined VSIX for Docker installation and restart and an ARM64 Dev Container with read-only sharing and HTTP. These were guest CLI probes. The earlier Windows tests below predate this change.

## Windows 11 x64 での再現

[利用ガイドの npm 手順](usage.md)を使用。18081 を空け、ディスクの空きとタスクマネージャーで node.exe のピークメモリを記録する。--manual は2回起動する。各回に表示される sh コマンドを実行し PASS-first / PASS-restart を目視確認。sleep 30 を Ctrl+C で中断し、端末の幅を変えて stty size を再確認、sudo poweroff で終了する。VSIX でも別の信頼済みフォルダーを使い、同一フォルダーでの二重起動拒否と別フォルダーでのホーム分離を確認する。

## 失敗の切り分け

- npm 取得と GitHub Release は別経路。ここでは初回 fetch failed。環境で承認されたプロキシと CA を NODE_USE_ENV_PROXY=1、NODE_USE_SYSTEM_CA=1 で利用し解消。TLS 検証は有効。必要に応じて VS Code 起動前に設定する。
- EADDRINUSE はホスト側の競合。入力待ち不足で PASS が出ない場合は手動試験。タイムアウトは未判定。ディスクを初期化しない。
- 初期の Linux ホスト試験での障害は apt の EAI_AGAIN。ゲスト DNS、プロキシ、CA、apt、レジストリを個別に確認し、承認済み取得先がなければ停止する。

## 任意の Docker 試験

信頼できるイメージ専用。ゲストで初回インストールと通信に同意する場合のみ実施。永続化と 18081:8080 の転送を選び、空き容量を確認。各行の成功後だけ次へ進む。

```sh
df -h
docker version
docker pull busybox
docker run --rm busybox echo docker-ok
docker pull nginx:alpine
docker run --rm -p 8080:80 nginx:alpine
```

Server 欄、pull、docker-ok、nginx の起動を別々に記録。ホストの別端末で curl.exe http://127.0.0.1:18081/ （Linux は curl）により応答を確認。Ctrl+C で停止。Docker API は公開しない。Compose、Buildx、Dev Containers は検証対象外。

## VSIX 展開試験

Linux で 0.0.1 の VSIX（33ファイル）を一時領域に展開。out の4本、CLI、unkernel.wasm を確認。展開先の CLI でキャッシュ済み Debian を一時利用、読み取り専用共有で起動し、uname -m → aarch64、sudo poweroff → halt (code 0)。この試験の子プロセス最大 RSS は 255524 KiB。Docker や開発ツール利用時の必要量は未測定。

## PR 2 開発環境の検証

[手動試験 49714477309](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49714477309) で Windows Server と Ubuntu の両方が成功。Debian の初回起動・永続ディスク再起動、9p 共有、最小ゲストの TCP 転送を含む。Windows 11 デスクトップの操作は別途確認が必要。

Windows Server 上の Debian ARM64 での結果（各試験に依存取得を含む）。

- [.NET 10 Web API](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49714766313) は約15分18秒で成功。ext4 と 9p で各3回、ソース変更後のビルドと再起動後の HTTP 応答を検証した。
- [React/Vite](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49715973989) は約10分56秒で成功。初回試験の失敗後に npm の実行リンク作成を省き、Vite を Node から直接呼び出して両保存先で各3回確認した。ext4 初回のビルドは 57002 ms、再起動から HTTP 応答までは 10269 ms。全試行のログ取得が HTTP 403 で制限されたため保存先の速度差は未判定。
- [Windows の一時プロファイル](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49715496475) で VSIX インストールと拡張 ID の列挙に成功した。

Extension CI の Run workflow で通常試験は mode を none、起動試験はさらに boot を選ぶ。開発試験は mode に vite または dotnet を指定する。ローカルでは `npm run probe:dev -- vite` または `npm run probe:dev -- dotnet` を実行する。専用の一時ディスクと共有を作り、終了時に削除する。空き容量 2 GiB 以上とゲストからの Debian、Node.js、npm、Microsoft への通信が必要。

ゲストで Linux ARM64 の依存を取得し、ホームと /work に独立したアプリを作る。ソースを変更しビルド開始から完了、再起動から HTTP 応答のマーカー確認までを各3回ミリ秒で記録する。ホットリロードやホストからの変更通知は別途確認する。25分の制限超過は未判定。初期設定で停止した場合は最後の WLC stage と実行結果を確認する。

配布前には node_modules/unkernel 内の LICENSE、LICENSE-MIT、THIRD-PARTY.md と同梱 WASM の対応ソース、ビルド手順、提供方法を照合する。現時点の VSIX はローカル検証用。

## PR 3 SSH とコンテナ

- [Windows での VSIX 試験](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49715496475) では、一時プロファイルへのインストールと拡張 ID の列挙、Debian の起動・再起動、TCP 転送が成功した。
- [Windows での SSH 試験](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49715386182) では、OpenSSH 導入、一時鍵による認証、ホスト鍵の照合、リモートでの aarch64 確認と /work の読み書きが成功した。ホストの 127.0.0.1:18222 からゲストの 127.0.0.1:2222 に転送した。
- VS Code の Remote - SSH 画面、VS Code Server、補完、デバッグ、Attach、Reopen in Container は [手動手順](usage.md#vs-code-から接続する) で確認する。SSH の自動試験は OpenSSH クライアントを使用する。現在の試験は専用ディスク内で Debian 既定のサービスの起動を阻止し、初回と再起動後にポート 22 の待受と SysV 起動リンクがないことを確認する。手動手順では一時ゲストだけを使う。

Docker の自動試験は、初回インストールとイメージ取得に同意した場合に Extension CI で mode に docker を指定するか、ホストで `npm run probe:dev -- docker` を実行する。専用ディスクで空き、DNS、apt、Server バージョン、BusyBox の pull と実行、nginx の pull と起動を順に確認し、ホストの 127.0.0.1:18081 から nginx の応答本文を照合する。終了時に試験ディスクを削除する。

[Windows の Docker 試験](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49716081612) は成功。初回の apt による事前導入では daemon 確認で停止した。標準ラッパーによるセットアップと Server 応答の再確認を使い、BusyBox の docker-ok と nginx の Welcome to nginx! を確認した。Docker のビルド、Compose、Buildx、再起動後のイメージ保持は未判定。

## vscode.dev terminal (experimental)

Use the combined VSIX from `npm run package:browser`. The smaller desktop
development builds omit the browser assets. Verify the archive with
`python3 scripts/verify-browser-vsix.py wasm-linux-containers-browser.vsix`
and extract it into an empty directory. Use that same archive for both
desktop checks.

1. Follow [Microsoft's web extension sideloading instructions](https://code.visualstudio.com/api/extension-guides/web-extensions#test-your-web-extension-in-vscode.dev).
   Serve only the extracted `extension/` directory on loopback with trusted
   HTTPS, JavaScript and Wasm MIME types, CORS for both the page and extension
   host, and `Cross-Origin-Resource-Policy: cross-origin`. Expose
   `Content-Range` to CORS. A request for `bytes=0-1` on
   `out/browser-web/debian.erofs` must return 206 and `bytes 0-1/77791232`.
2. In a disposable Chromium profile open https://vscode.dev, run
   **Developer: Install Extension From Location…**, and enter the HTTPS root
   containing package.json. Keep the source available for on-demand reads.
   Allow access to this trusted local source if prompted.
3. Choose **Debian Launch Options → Terminal only**, wait for the shell, then run
   `uname -m; git --version; echo saved > marker`. Expect `aarch64`.
   Resize the terminal, check `stty size`, run **Stop**, wait for the
   terminal to close, start again and check `cat marker`. Use **Show Log**
   for diagnostics. Stop before leaving the page or removing the test source.

The guest runs locally without a network backend. The editor and asset
downloads still require connectivity to their respective hosts. There is
no editor folder mount, desktop relay, Docker integration or port forwarding
in this entry point. External Git, Docker Hub, LAN and raw sockets are
outside this check. JSPI, Web Workers, OPFS and Web Locks are required.
Profiles blocking embedded site storage can deny access to the extension
host. Startup then fails explicitly. Use a dedicated test profile according
to local policy. The disk belongs to the browser profile and extension host
origin and is shared across workspaces there. Changing origins or clearing
site data can make files unavailable. Keep separate backups.

### Reproduce the web terminal checks

From the repository root after building the combined package, use a fresh
directory and a temporary localhost certificate trusted by the disposable
test profile. Keep the key outside the served directory.

```sh
stage=$(mktemp -d)
unzip -q wasm-linux-containers-browser.vsix -d "$stage"
export WLC_TEST_PACKAGED_EXTENSION="$stage/extension"
(cd web && WLC_RELAY_ALLOW='' npm run test:e2e -- test/web-entry.spec.mjs)
node scripts/serve-web-test.mts "$stage/extension" /path/to/localhost.pem /path/to/localhost-key.pem
```

The offline Playwright check supplies a small VS Code API shim. It runs the
packaged browser entry in Chromium, cancels pending imports, image reads
and Git preparation, and checks timeouts, two-tab lock contention and
persistence. Use the separate hosted check above with
`https://localhost:5000` and stop the server with Ctrl+C afterward.
Select the exact **Stop** command, avoiding **Codespaces: Stop Codespace**.
No GitHub sign-in is needed.

For hosted evidence record the head, archive SHA-256, Chromium version and
storage policy. While the first shell is active, open the same workspace
in a second tab in the same profile. Verify that the second start reports
the lock conflict when both tabs share the extension host origin. Stop the
first guest, retry in the second tab and read the marker. Reopen the profile
and check the marker again. Capture the terminal output and any storage
errors separately from the offline harness results.

### Gallery range behavior

Repeat the hosted check with `--gallery-headers` appended to the test server
command. This keeps the trusted HTTPS source cross-origin and omits
`Access-Control-Expose-Headers`, as observed for the published 0.0.3
`vscode-unpkg.net` image in Chromium. Inspect the network requests and
**Show Log**. A 206 response to the two-byte probe with no readable
`Content-Range` triggers one full GET per boot from the same extension
directory. Expect a 200 response, exactly 77,791,232 decoded bytes and SHA-256
`15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78`.
Add `--gzip-image` alongside `--gallery-headers` to serve the full image
with gzip content encoding. The wire Content-Length may differ from the
decoded size. The worker checks the decoded stream and cancels on overflow.
A full download is required on each fallback boot, including restarts.
An incorrect visible range or failed digest stops startup. When headers
are exposed the SDK still reads ranges directly.

The fallback holds a 74.2 MiB image in the extension's dedicated worker
until termination. Hash verification needs temporary memory as well.
The worker gives unkernel a read-only BaseDisk over verified bytes because
the hosted worker refused Blob URL fetches. OPFS stores guest changes.
The desktop-launched workspace still requires readable byte ranges.

For an independent public-asset probe, run this in a disposable vscode.dev
tab's developer console. Check the raw header in Network and compare the
JavaScript result. This checks asset delivery only. A sideload test does
not establish installation from Marketplace.

```js
const imageURL =
  "https://ymknr1582.vscode-unpkg.net/ymknr1582/wasm-linux-containers/0.0.3/extension/out/browser-web/debian.erofs";
const probe = await fetch(imageURL, {
  headers: { Range: "bytes=0-1" },
  credentials: "omit",
  redirect: "error",
});
console.log(probe.status, probe.headers.get("content-range"));
await probe.body?.cancel();
```

### Combined package review

For this web entry change, compare the candidate ZIP inventory and contents
against the reviewed v0.0.2 combined VSIX. Two inputs in the redistribution
digest map changed. The merged desktop manifest updates the Node setting
description, and the staging script prepares the web entry and release notice. The added terminal and
worker modules are repository code under the existing license. The npm
payload, runtime files and notices, Git and Docker archives, Debian image,
and their source inventories are unchanged. The Vite bundle includes the
updated workspace code. No new dependencies or third-party source inputs
were added.

In a fresh checkout with prepared assets, check the ordinary package with
the default verifier first. To check the release form without publishing,
run the production gate and packaging steps below. The generated notice
must be the only file under `extension/release/`. The production receipt
gate additionally checks its exact contents against the generated file.

```sh
python3 scripts/browser-release-gate.py prepare --source "$PWD" --revision "$(git rev-parse HEAD)"
npm run package:browser -- --with-source-notice
python3 scripts/normalize-vsix.py wasm-linux-containers-browser.vsix
python3 scripts/verify-browser-vsix.py wasm-linux-containers-browser.vsix --with-source-notice
```

### Check a published Marketplace build

After publication, use a fresh Chromium profile with embedded storage
available. Stop any local sideload server. Open https://vscode.dev, search
Extensions for `@id:ymknr1582.wasm-linux-containers`, and install the stable
build from the listing. Check the installed version against the intended
release. In DevTools Network, confirm the browser entry and worker load
from the published version's Gallery URLs. Repeat the two-tab and profile
restart checks above. Record the actual host, response statuses, decoded
image size and terminal evidence. If the version has not propagated or the
extension is unavailable in the web editor, report that separately.

## Web development checks

[PR #50](https://github.com/akrym1582/WasmLinuxContainers/pull/50) records the workbench and opt-in tests at `04deef26a2e85b0b1dcd8d1c46cd43cf91234e16`. A clean public v0.0.4 installation previously booted Debian and retained a workspace marker after reopening Chromium. The upgrade from a local v0.0.4 build used the same sideload origin and profile and retained the marker. In separate Chromium 156 profiles on vscode.dev, a fresh Marketplace v0.0.5 installation and a public v0.0.4 to v0.0.5 update both passed Explorer read/write and Stop followed by a full profile reopen. The upgrade retained the old workspace marker. A clean public v0.0.6 installation on vscode.dev also booted Debian ARM64 with Git 2.47.3 and retained a workspace marker after Stop and a full Chromium restart. A fresh Marketplace v0.0.7 installation also retained a workspace marker after Stop and reopening Chromium. Marketplace v0.0.8 and authenticated GitHub writes remain untested.

Test environment: Debian 13.7 x64, Node 24.22.3 and Chromium 156.0.8078.79. The tested guest is Debian 13 ARM64. Use a disposable profile and avoid sensitive data. Keep generated archives and fixtures out of the extension.

| Operation              | Relay requirement                  | Evidence and remaining checks                                                                                                                                                                                                                                                                                                                            |
| ---------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Explorer and shell     | None from first use                | Packaged API shim, Chromium Worker and real OPFS. Live vscode.dev also saved a Japanese filename and refused a stale save with both edits intact.                                                                                                                                                                                                        |
| Public GitHub snapshot | None from first use if CORS allows | Public read probes and local Git. No authenticated remote test.                                                                                                                                                                                                                                                                                          |
| GitHub update          | Designed for direct HTTPS          | Mocked only. Test ref advance, rewind and expiry with scripts/github.test.mts.                                                                                                                                                                                                                                                                           |
| Guest npm              | None from first use with npm CORS  | Fresh guest npm cache, verified tgz archives, npm ci --offline and Vite 6.4.1 on 5179. Registry fetch still requires internet.                                                                                                                                                                                                                           |
| Vite updates           | None after dependency preparation  | In a sideloaded vscode.dev Webview, React and CSS edits and recovery from a syntax error preserved state. A different port worked in a fresh Webview.                                                                                                                                                                                                    |
| Compose and SQL        | None after archive import          | Guest Server 26.1.5, Compose 2.39.4 and PostgreSQL 17.12. The stock embedded resolver failed at 127.0.0.11. With per-container DNS, psql from api resolved postgres and returned 1. The internal bridge has no published ports.                                                                                                                          |
| Docker storage         | None after import                  | Recreating the database container preserved 41 in a named volume. Stopping Debian discards the Docker tmpfs. A separate manual pg_dump to OPFS, complete guest shutdown, reboot, plugin and image reimport and psql restore returned 42. In a separate sideload test, reopening the profile and restoring the saved SQL recovered both pre-backup UUIDs. |

### Rebuild and repeat

Run from the repository root on Linux. The web build needs its own lockfile dependencies, including Vite to bundle the browser entry. Verify both entry points against one archive.

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix web
npm run check
npm run test:relay --prefix web
node --test web/unit/*.test.mjs
npm run prepare:assets --prefix web
npm run prepare:git --prefix web
npm run prepare:devcontainer --prefix web
npm run build --prefix web
npm run package:browser
python3 scripts/verify-browser-vsix.py wasm-linux-containers-browser.vsix
sha256sum wasm-linux-containers-browser.vsix
stage=$(mktemp -d)
unzip -q wasm-linux-containers-browser.vsix -d "$stage"
export WLC_TEST_PACKAGED_EXTENSION="$stage/extension"
export WLC_RELAY_ALLOW=''
npm run test:e2e --prefix web -- test/web-entry.spec.mjs test/browser.spec.mjs test/inbound.spec.mjs
```

Use the [sideload procedure](#vscodedev-terminal-experimental) with the same extracted files. Run Open in Debian, check that Explorer lists the same names as pwd and ls, then Stop and reopen. Repeat with a dirty buffer and a terminal edit before saving. A browser denying OPFS or Web Locks can display the folder without starting Debian. Check for a working terminal and successful reads before recording a pass.

For Chromium automation, retain the browser's default partitioned storage.
On Chromium 156 the standard Playwright feature overrides included
`ThirdPartyStoragePartitioning` in `--disable-features`. In the embedded
`v--….vscode-cdn.net` host both OPFS and Web Locks returned SecurityError.
Omitting that automation override in a disposable persistent profile made
both APIs available. Keep browser security, TLS and CORS enabled. A positive
iframe probe alone is insufficient. Confirm the Debian terminal and Explorer
actually work. Initial metadata probes from the editor can take time.

The following cases are opt-in. Copy web/test/fixtures/development outside the repo. Generate a lock with npm install --package-lock-only --ignore-scripts there and review it. Set WLC_TEST_REACT_LOCK to its absolute path for the Vite case. For the SQL case set WLC_TEST_COMPOSE_ARM64 to the Linux aarch64 Compose 2.39.4 executable, WLC_TEST_POSTGRES_TAR to a docker save archive for Linux ARM64 postgres:17-alpine, and WLC_TEST_POSTGRES_SHA256 to its independently verified digest. The tested Docker Hub manifest was sha256:9124959a4a853dcfc415b43f7f57ba1b40cb44358498014d61bcc5dfc44e0767. Tar hashes vary with the exporter. Run the same web-entry spec with the corresponding variables. Do not expose this trust-authenticated disposable database.

For the integrated check run node configure.mjs inside that copy. Transfer only the project source, lock and integration.yaml to a fresh guest folder. Import the plugin and tar, run config and up on integration.yaml, then ps. Wait for database health. Restore guest npm dependencies, start Vite and open the selected port. The guest process receives the project's service addresses through WLC_COMPOSE_HOSTS. Click Save and check the returned UUID. Recreate the DB using down and up without deleting volumes. Separately export a SQL backup, stop Debian, reopen, import both archives, run up and restore into the empty database. Verify each value using exec with `["psql","-h","postgres","-U","postgres","-c","SELECT value FROM checks"]` in api.

### Browser Fetch observations

In the vscode.dev web extension host iframe on v--…vscode-cdn.net, public GETs used omitted credentials and rejected redirects. GitHub ref and tree returned JSON 200 (395 and 6,684 bytes, Content-Length hidden). npm is-number 7.0.0 metadata and archive returned 200 (JSON 3,199 bytes and octet-stream 3,730 bytes, only the archive exposed Content-Length). Debian trixie InRelease, Docker Hub token and postgres manifest, and Azure DevOps projects failed before a readable response. These probes do not establish authenticated CORS, Azure access, Debian signature verification or direct browser image downloads. No guest or preview receives the GitHub authentication session.

<a id="guest-dotnet-tests"></a>

## Guest .NET review build

Use a disposable browser profile, the combined VSIX sideload procedure above and [the exact inputs](usage.md#guest-dotnet). Keep the test folder, credentials and database separate from real projects. The desktop .NET measurements elsewhere in this document do not describe this path.

1. On a fresh disk check for ICU and libssl, then try info. Test the wrong SDK digest before importing the pinned ICU and SDK. Under demo create an executable net10.0 project and a two-line Program.cs assigning `int number = args.Length + 41;` and calling `System.Console.WriteLine(number);`. Restore and build. Stop via the Debian shell's exit, reopen and check the project, SDK and feed. For offline runs open the tab and boot first, then disconnect external access.
2. Open Program.cs, put a breakpoint on the second line and use Debian .NET from Run and Debug. Leave the service empty. Check the actual source, Locals, step and continue. For a longer example add a third line. Test another launch on the same port. Independently test **Start C#** with the project open. Edit an unsaved member, request completion, navigate to another file, introduce and fix a type error. Stop and restart the server. Check definitions from TSX using a tsconfig path alias separately.
3. In a clean top-level guest folder copy the contents of web/test/fixtures/development with its reviewed lock. Use the compose.yaml from web/test/fixtures/dotnet instead. Put its C# files and Probe.csproj in a subdirectory named テスト API. Change the disposable Vite proxy target to http://127.0.0.1:5127. No API container, published DB ports or production DBs are needed. Use the Compose inputs above. Run up and retry exec with `["psql","-U","postgres","-Atc","SELECT 1"]` until ready. An IP alone is insufficient.
4. Use a verified NuGet feed with Npgsql.EntityFrameworkCore.PostgreSQL 10.0.0 and its resolved dependencies. Test with an empty package cache. Check the selected project and use restore, build, run, port 5127, service postgres and the Compose folder. GET /api/sql must return 1 before exercising EF. Start Vite on 5179, preview it and press Save. Compare the displayed UUID with GET /api and `SELECT "Value" FROM "Rows" ORDER BY "Id" DESC LIMIT 1` in psql. Check PUT /api/1 on a fresh fixture. The fixture creates its own table and is only safe in the disposable cluster.
5. Stop the API. Break on the first statement after ReadToEndAsync in the POST handler. Launch Debug, press Save and check the actual value in Locals before continuing. Compare the UI, API and SQL again. Repeat after Compose down/up, then separately after explicit SQL backup, Debian shutdown, archive reload, up and SQL restore. A container recreate does not exercise OPFS persistence.

### Evidence and limits

- Debian 13 host, Node 24.22.3 and Chromium 156.0.8078.79. In the real vscode.dev extension-host frame, credential-free GET with redirects rejected returned 200 for api.nuget.org/v3/index.json (9431 bytes, length header hidden), Npgsql 10.0.0 registration, catalog (SHA512), and the flat-container package (1847453 bytes, length visible). The Microsoft release index and SDK URL both failed to fetch. The web command installed the package and SDK by direct NuGet download and local SDK import respectively.
- In a separate 2048 MiB Chromium guest, SDK 10.0.405 initially aborted with missing ICU. Debian libicu76 resolved this without invariant mode. The dependency-free Debug build reported 4m20.58s. The console printed 41. An independent Kestrel request returned 200 and hello. Non-PTY netcoredbg reached line 2, reported number = 41, stepped to line 3 and exited with status 0 after continue. These are direct protocol checks. The VS Code adapter needs a separate UI check.
- The isolated EF project restored from an empty package cache and local source in 371.18 s wall time while other guest work was running. The Compose cluster returned SELECT 1 on retry after two early failures. Do not extrapolate these single cold measurements to interactive latency. Docker data remains temporary.
- The initial archive check rejected ICU's internal soname links. The corrected build verifies those six targets, materializes hard links and still rejects remaining symlinks. Reopening the same sideload origin preserved Demo.csproj, Program.cs, SDK and Npgsql. This does not prove Marketplace upgrade compatibility.
- On real vscode.dev the console project restored, built with zero warnings/errors and printed 41. MSBuild reported 10m09.61s cold and 1m22.13s on a subsequent Debug launch. After reloading the sideload, the executable still printed 41. F9 placed a marker, the launch stopped at Program.cs line 2, Locals showed number = 41 and F10 executed the last line, printing 41 and exiting with code 0. The first launch involved the command palette. Verify direct F5 independently with the final scoped binding.
- A concurrent EF build, language server, npm restore and database initialization exceeded 15 minutes in the isolated 2048 MiB guest. Build sequentially for a cold start. The .NET command budget is one hour with manual cancellation. The 15-minute Compose and npm budgets are unchanged.
- The scoped binding on 711d2de started the real vscode.dev debug session via F5 alone. F5 resumed from line 2 after inspection of number = 41 and the Debug Console printed 41. Import LS installed the pinned .NET tool. The separate guest csharp-ls process returned completion candidates for an unsaved Console expression and CS0029 for an invalid assignment. The corrected buffer returned no diagnostics. Project load and cold requests under contention took tens of minutes. Do not assume interactive response times.
- Separately, using a 2048 MiB Chromium guest with the repository preview client in a sandboxed iframe, the EF project built from テスト API in 1858.859 s wall time with concurrent tool and database work. Kestrel returned 1 via Npgsql. A test effect clicked the React Save button after a Vite update. The POST hit Program.cs line 17 in netcoredbg. Its local value matched the generated UUID. A separate guest file was saved during the stop. Next stopped at line 18, continue completed the request and the React GET and independent psql query returned the same UUID. This was a direct guest/preview harness, not the hosted Webview. The request took about 275 s, so the extension allows up to 15 minutes for preview HTTP during a debug session, retaining cancellation and the normal three-minute budget outside debugging.

### Isolated C# follow-up checks

- Copy web/test/fixtures/dotnet-tests to a separate folder in the guest. Use a local feed verified against the nuget.org catalog. The net10.0 fixture uses NUnit 4.4.0, NUnit3TestAdapter 4.6.0 and Microsoft.NET.Test.Sdk 17.14.1. Include Microsoft.CodeCoverage, Microsoft.TestPlatform.TestHost and Microsoft.TestPlatform.ObjectModel 17.14.1, Newtonsoft.Json 13.0.3, System.Reflection.Metadata and System.Collections.Immutable 8.0.0. Run restore, build and test on Tests.csproj. Require a discovered and passed test on Linux ARM64.
- Open the Guest .NET output before Start C#. Record initialization separately from the first document response. With autosave off in a disposable profile, edit an unsaved member, request completion and check the provider version, tracked document, server response, item count and visible Suggest list. Check a second file with F12. Change a string assignment to a valid integer and check Problems again.
- For the console comparison record SHA-256 of the Debug DLL and PDB before and after each trial. Start via F5 and explicitly choose Use existing Debug build only with unchanged inputs. Compare the prompt interval, build (when selected), MSBuild target lookup, DAP launch and first stop separately. Ordinary edits require Build and debug.

#### Follow-up measurements on isolated review profiles

With Debian 13, Chromium 156.0.8078.79 (sandbox enabled), Node 24.22.3 and a 2048 MiB guest, a separate host download of the pinned 235455556-byte SDK took 7.06 s. Reading the staged SDK into the browser took 7.32 s. SDK verification and install took 105.96 s and ICU install took 15.01 s. These measurements do not establish Microsoft CORS support.

In a separate Chromium Debian run the NUnit fixture restored from the local feed in 235.4 s, built in 457.2 s and completed dotnet test in 166.5 s. The runner reported 1 passed, 0 failed and 0 skipped in 2 s. VSTest warned that it used a private temporary artifacts directory. The test project was under テスト tests. These are individual observations under concurrent load.

On a copy of the original hosted console profile, the same DLL and PDB passed sha256sum checks before and after F5 with Use existing Debug build selected. One trial took 164.0 s from keypress to the stopped event. The debug adapter factory was reached after 22.6 s. Project selection and prompts took another 17.4 s. TargetPath and symbol checks took 112.4 s. DAP open to stop took 11.6 s, including 11.2 s after launch was sent. Locals showed number = 41. The previous 708.9 s measurement ended at Locals display and included prompts and a 557.16 s build. The trials had different loads and endpoints. Do not attribute the full elapsed time to the debugger.

During a simultaneous restore and Docker startup the daemon failed to become ready. An internal Docker bind mount survived inside the temporary workspace. The retry succeeded after releasing only the failed test session's nested mount and parent with the daemon stopped. The cleanup now checks ownership of both mounts before attempting to unmount them. Do not remove unrelated mounts or any Docker data to retry.

A second unchanged launch took 169.1 s from F5 to stop, including 17.5 s before all options were accepted, 140.7 s for target resolution and 10.8 s from opening the DAP connection. Both files again passed the original SHA-256 checks after continue. The extension still resolves the project output and validates the portable PDB on every launch.

#### Separating project evaluation from request delivery

On a disposable copy of the same Debian console profile in hosted vscode.dev, run the following pair twice from the Demo project folder with the pinned SDK. Start with an already restored and built Debug project. Record wall time around each command and compare the returned paths. Keep the output file private to the test.

```sh
result=$(mktemp) || exit 1
dotnet msbuild Demo.csproj -getProperty:TargetPath -property:Configuration=Debug -property:TargetFramework=net10.0
dotnet build Demo.csproj -c Debug --no-restore -m:1 --disable-build-servers -f net10.0 -target:Build -getProperty:TargetPath "-getResultOutputFile:$result"
cat "$result"
rm -f -- "$result"
```

In Chromium 156 the standalone property queries took 84 and 44 seconds. The incremental builds with property output took 101 and 75 seconds, including process startup. Both methods returned the same DLL. The terminal queries bypass extension project scanning and do not run restore. These are two observations under varying concurrent load. They do not establish a fixed speedup. Launch builds now request the property during the build. No path is cached across launches.

For C# use an isolated profile with automatic saving off. Open two documents and trigger completion on an unsaved member. Compare timestamps for initialize, didOpen, discovery, load, first document response and completion. The stdin acknowledgement measures time to finish the pipe write, including queueing. It cannot measure when Roslyn reads it. Inspect guest process CPU time separately with `ps -eo comm,etime,time` and avoid logging command arguments. Stop during initialization and retry via the Guest C# status. Cold loading can still take tens of minutes. The first response does not guarantee all projects are indexed.

<a id="browser-members"></a>

### Browser Roslyn member lookup

Use .NET SDK 10.0.405 on the build machine. Run `npm run check`, `node --test web/unit/*.test.mjs` and `npm run package:browser` with the prepared web assets. Unpack the VSIX. In web, set `WLC_TEST_PACKAGED_EXTENSION` to the extracted extension directory, `WLC_RELAY_ALLOW` to the empty string and `WLC_TEST_ROSLYN_REF` to the SDK's `packs/Microsoft.NETCore.App.Ref/10.0.16/ref/net10.0`. Run `npm run test:e2e -- test/roslyn.spec.mjs`. This checks the packaged Worker in Chromium with a reference pack and no guest. It does not measure project preparation.

For a hosted check, use an isolated vscode.dev profile with the extracted package, a trusted ASP.NET Core net10.0 app and a sibling net10.0 class library referenced by the app. Use a public static property in the library behind `#if PREMIUM`. Select the app, restore and choose Browser C# members. Verify an unsaved library member appears in the app and that the conditional member is absent. Define PREMIUM in the common Directory.Build.props, save, restart the command and check again. Test a different receiver, two quick edits, cancellation and a missing reference. Confirm that no stale member reappears. Use Guest .NET output to separate command confirmation, design-time MSBuild and byte transfer, runtime startup, metadata loading and the first valid Suggest. Count setup and retries when reporting elapsed time from folder open.

On Linux x64, an SDK 10.0.405 control compared normal Debug compilation with design-time Compile on a small Web project and a library. With ProvideCommandLineArgs enabled, 308 reference paths (including the library), four sources and one define argument matched after normalizing the checkout root. The browser replaces the project reference with its source compilation. The remaining 307 references were deduplicated across both projects. This comparison does not establish support for custom build targets or generator output.

On 47b07e6, a locally built combined VSIX was unpacked and loaded in vscode.dev in sandboxed Chromium 156 on Linux x64 (four CPU quota). A disposable profile retained the guest SDK 10.0.405 and a restored ASP.NET Core app plus a referenced library. In one run with other tests sharing the host, opening the folder to the first observed UnsavedMarker in Suggest took at most 281.2 s, including 36.8 s before confirmation. MSBuild and transfer of 12,273,148 bytes took 234.575 s, runtime startup 3.047 s, metadata loading 1.335 s and the first lookup 1.335 s. Repeat requests took 150 and 465 ms. The first extension method search took 5.067 s. MapGet and MapGroup appeared on retry. These numbers exclude installing the extension, SDK setup and restore. The resource timing API reported zero transfer bytes for cross-origin assets. Use the archive inventory for payload size.

The guest resolved 307 unique references and seven source files. An unsaved member from the library appeared in the app. With PREMIUM absent, the Worker returned zero matches for Invoice.Pre, but C# mode also showed suggestions from outside this provider. Turning off word-based suggestions did not remove them. Plain Text mode on the same .cs URI isolated the provider for this control. Later builds label this provider's results WLC Roslyn. No editor settings or other providers are changed by the extension.

On 22cbdb4 with the SDK installed and dependencies restored, folder open to the first labeled PremiumRate suggestion took 488.3 s including a deliberate invalid project, inspection, repair and retry. Approval after repair to observing the suggestion took 218.5 s. Guest preparation and transfer alone took 210.294 s (307 references, 12,273,148 bytes), runtime start 3.858 s, metadata and seven sources 1.647 s, lookup 1.626 s. Repeat provider time was 274 ms, or 320 ms after an unsaved library edit. The first lookup time excludes setup. A stale two-item response did not override a newer empty result.

During preparation, simulate a Directory.Build.props change, source create/delete/change, and save followed by close with `node --test scripts/guest-members.test.mts` after compilation. Each observed disk change must abort before Worker creation. External changes are manual-refresh territory. The watcher polls recently browsed folders and cannot guarantee an atomic snapshot. Stop C# before terminal changes, restore if needed and rerun Browser C# members once writes finish. Discard and restart any preparation that overlapped external writes, even without a warning.
