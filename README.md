# Wasm Linux Containers

Windows 11 x64 / Linux x64 のデスクトップ版 VS Code から unkernel で Debian 13 ARM64 を起動する非公式の試作版です。WSL、Hyper-V、Docker Desktop は不要です。ホストで編集してゲストの端末で実行します。言語サーバーやデバッガーはホスト側のままです。

## Windows で始める

1. VS Code 1.96 以上で、拡張機能ビューの「…」から「VSIX からのインストール」を選び、本体の .vsix を指定します。
2. 信頼できるローカルフォルダーを1つ開き、Ctrl+Shift+P → **Wasm Linux Containers: Start Linux**。読み取り専用・一時利用で、追加の選択なしに起動します。読み書きや永続化を使う場合は **Wasm Linux Containers: Start Linux (Choose Options)** を選びます。
3. 初回は nodejs.org から専用 Node.js、GitHub Releases から Debian を取得します。2回目以降はキャッシュを再利用します。承認されたネットワークで利用してください。
4. Debian のプロンプトが出たら次を実行します。

```sh
uname -m
cd /work
ls -la
```

5. 終了時は端末で **sudo poweroff** を実行し、端末の終了を待ちます。Stop は終了方法を表示します。強制終了は破損の危険があります。Show Log は起動段階と終了状況を表示します。

Linux x64 も同じ手順です。専用 Node.js は SHA-256 を検証して拡張用の globalStorage に保存します。システムへのインストールや PATH の変更はありません。承認済みの Node.js を使う場合は、ユーザー設定 `wasmLinuxContainers.nodePath` に JSPI が有効な Node.js 24.20 以上の絶対パスを指定してください。その場合は Node.js を自動取得しません。未取得の環境でオフライン起動するには、Node.js と Debian イメージを事前に用意する必要があります。

転送は起動前にユーザー設定に追加します。

```json
{ "wasmLinuxContainers.forwards": ["18081:8080"] }
```

ゲストの 8080 にホストの http://127.0.0.1:18081 から接続できます。待受は IPv4 ループバック限定です。転送先アプリは別途起動してください。

## Docker を使う

コマンドパレットで **Wasm Linux Containers: Start Linux with Docker** を実行します。事前に起動しているゲストがあれば `sudo poweroff` で終了してください。

- このコマンドを選ぶと、Debian ゲストの標準セットアップが公式 Debian パッケージから Docker Engine を導入し、ゲスト内の Unix ソケットに応答することを確認します。初回に Debian の取得先へ通信し、インストールに数分かかる場合があります。通常の **Start Linux** はこのセットアップを実行しません。
- `Docker ready: server …` が出たら、同じゲスト端末で `docker version` などを使えます。コンテナイメージの取得・実行は自動では行いません。Docker Desktop やホスト側の Docker は変更しません。
- `/work` は読み取り専用。ゲストのデータはフォルダーごとの永続ディスクに保存され、次回の起動で再利用されます。Docker モードはメモリ最低 2 GiB、初回インストール時はゲストディスクに空き 2 GiB が必要です。容量を超える大きなイメージには向きません。
- DNS・パッケージ取得・エンジン起動に失敗しても Debian 端末は使えます。端末の理由を確認し、許可されたネットワークに切り替えるなどしてから `sudo poweroff`、再度 **Start Linux with Docker** を実行してください。Docker API のポートは追加・公開しません。Compose・Buildx・Dev Containers 連携は対象外です。

## 開発時の性能とファイル変更の検知

vCPU とメモリの変更は、ユーザー設定に次を追加してからゲストを再起動します。

```json
{
  "wasmLinuxContainers.cpus": 2,
  "wasmLinuxContainers.memoryMiB": 3072
}
```

vCPU は 1〜8、メモリは 512〜4096 MiB（256 MiB 刻み）です。まず 2 vCPU / 3 GiB で計測してください。ホストの論理 CPU 数を超えると、かえって遅くなる場合があります。

ホストから `/work` を編集しても、ゲストで通常のファイル変更通知が届かないことがあります。ゲスト端末で必要なコマンドにだけポーリングを指定してください。

```sh
# Vite（Chokidar を使うファイル監視）
CHOKIDAR_USEPOLLING=true CHOKIDAR_INTERVAL=300 npm run dev -- --port 5173

# .NET
DOTNET_USE_POLLING_FILE_WATCHER=1 dotnet watch
```

ホストのブラウザーで Vite を開くには、起動前に `wasmLinuxContainers.forwards` に `"15173:5173"` を追加し、`http://127.0.0.1:15173` にアクセスします。HTTP はつながるのに HMR の WebSocket だけがつながらない場合は、Vite の `server.hmr.clientPort` をホスト側のポートに合わせてください。ポーリングは CPU 使用量を増やすため、既定では強制しません。

依存取得キャッシュを再起動後も使うときは永続化を選び、npm キャッシュ（`npm config get cache`）や NuGet パッケージ（`dotnet nuget locals global-packages --list`）がゲストのホーム配下にあることを確認してください。これだけでは `/work/node_modules` は移動しません。ビルド成果物や `node_modules` が共有フォルダーの I/O に依存する場合の回避策、およびカーネルのスナップショット復元は別途検証が必要です。

## データの扱い

- 既定は 1 CPU、メモリ 2048 MiB。書き込みを許可した /work の変更は即座にホストに反映され、一時利用でも残ります。秘密情報を含むフォルダーや信頼できないコードには使わないでください。
- 永続化は VS Code の拡張用 globalStorage 内にフォルダーごとの data.img（既定論理容量 4 GiB）を作ります。別プロファイルや別パスでは別ディスクになる場合があります。容量とバックアップを先に確認してください。
- 異常終了や再読み込み後は active.lock が残る場合があります。全ウィンドウと該当 Node プロセスの停止を確認し、ディスクをバックアップしてから該当する空の active.lock ディレクトリだけを手動で取り除いてください。所有者が不明なら一時利用にしてください。自動復旧しません。

## ソースからの確認（PowerShell / Linux）

```powershell
npm ci --ignore-scripts
npm run package
npm run probe
node scripts/tcp.mts
npm run probe -- --manual
```

起動試験は任意です。検証手順、制限と Docker の試験方法は [検証記録](docs/verification.md) にあります。ローカル検証専用で、配布条件は未確認です。

## コード品質と GitHub Actions

- `npm run check` で整形チェック、ESLint、TypeScript ビルド、単体テストを実行します。
- `npm run lint:fix` で ESLint の自動修正、`npm run format` で Prettier の整形を実行します。
- PR の作成・更新時に Windows Server（windows-latest）と Ubuntu で上記チェックを行い、VSIX を作成し拡張本体、CLI、WASM の同梱を確認します。公開やアップロードは行いません。
- 既定ブランチにワークフローが入ったら GitHub の Actions → Extension CI → Run workflow で boot にチェックを入れると、両 OS で Debian の起動、共有、永続化と最小ゲストでの TCP 転送も試せます。初回に GitHub Releases からイメージを取得します。Windows 11 の VS Code 画面操作は対象外です。別の Docker guest smoke は Linux のパッケージ済みランチャーで初回導入と永続ディスクからの再起動を検証します。

## VS Code 拡張機能の発行準備

Actions → **Prepare or publish VS Code extension** を `main` で実行します。既定は準備のみです。`bump` で候補バージョン、または `retry_tag` で既存の `vX.Y.Z` タグを指定し、チェック・VSIX 作成・内容とチェックサムの確認を行います。既定では VSIX のアップロード、コミット、タグ作成、公開は行いません。

外部配布は [配布チェックリスト](docs/distribution.md) の確認が完了するまでブロックされます。確認後に `publish_github` を明示すると GitHub Release に VSIX を付けられ、`publish_marketplace` も指定した場合だけ Marketplace に進みます。Marketplace の Trusted Publishing は発行元 `ymknr1582`、リポジトリ `akrym1582/WasmLinuxContainers`、ワークフロー `publish-extension.yml` に設定します。発行には PAT は不要です。

タグ作成後に失敗した場合はバージョンを上げず、同じ `retry_tag` と公開先で再実行します。GitHub 側にドラフトや添付なしのリリースが残っている場合は、同じ VSIX を添付・照合してから完了します。既存添付の内容が異なる場合、自動で上書きせず、確認が必要なエラーにします。
