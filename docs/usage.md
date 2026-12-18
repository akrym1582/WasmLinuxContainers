# 利用ガイド

[README に戻る](../README.ja.md)

## Open in Debian

開発版では **Open in Debian** が通常の起動方法です。別の起動方法は停止中にステータスバーの **Debian → 起動オプション…** から選びます。初回はコマンドパレットで **Debian Launch Options** を実行すると同じ選択肢を開けます。既存のキー割り当てはそのまま使えます。公開版 v0.0.10 では従来の起動コマンドをパレットから直接実行します。

vscode.dev では **Open in Debian** で Debian フォルダーと端末を開きます。保存先はブラウザー内の `/home/user/workspace` です。保存が終わったらステータスバーの **Debian → Stop** を選び、停止を待ってください。同じオリジンとプロファイルで再実行すると保存先に戻ります。別タブで使用中なら先にそのタブで停止します。

デスクトップでは信頼済みのローカルフォルダーを 1 つ開いて実行します。初回に表示された実パスを確認してください。主ボタンの **読み書きで開く**（Open read/write）を選ぶと、Debian から PC の元ファイルを変更・削除できます。書き込みを防ぐには **読み取り専用で開く**（Open read-only）を選びます。キャンセルまたは Esc では起動せず、選択も保存しません。権限はこのコマンドに限定され、従来の **Start Linux** や Dev Container には引き継がれません。ゲストは一時利用です。PC の共有ファイルと権限の選択は残りますが、ゲストの `/work` 以外の変更は消え、ツールは再インストールが必要です。環境を保存するには、インストール前に **Debian Launch Options → Choose Options** で永続化を選びます。**Open in Debian** は既存の永続ディスクを使いません。終了するには端末で `sudo poweroff` を実行します。**Stopped** の後に **Forget Debian Folder Permission** を実行すると次回は再確認します。ディスクや共有ファイルは削除されません。

**Debian** メニューからログを表示できます。接続済みの端末がある場合は同じ端末を表示します。別の起動方法に切り替える前に停止してください。Dev Container はデスクトップでメニューから明示的に選択したときだけ設定を検証して確認を表示します。

## Node.js の指定

通常版の Docker・Dev Container・起動オプション付きも含む全ての **Start Linux** コマンドは既定で、VS Code の実行ファイルを Node.js モードで別プロセスとして起動し、Node.js 24.20 以上で unkernel の WebAssembly 一時停止・再開テスト（JSPI）に合格するか確認します。合格した場合だけ、統合端末でも同じモードを使います。ブラウザ版では拡張ホストが配信を担当し、ゲストはブラウザ内で実行されます。

内蔵版がない、古い、または JSPI の動作確認に失敗した場合は起動を中止します。VS Code を更新してください。専用 Node.js を自動取得したり、既存のキャッシュに切り替えたりすることはありません。デスクトップ専用の通常ビルドでは初回に Debian の取得が必要です。

ブラウザ同梱版では、Open in Debian も含めて同梱の Debian イメージをサイズと SHA-256 で検証し、読み取り専用で使います。イメージ一覧や本体の取得は不要です。検証に失敗した場合は再インストールしてください。既存のキャッシュや永続ディスクを削除する必要はありません。ブラウザの保存領域とデスクトップのゲストデータは引き続き別々です。

Docker パッケージ、コンテナイメージ、Vite などで使うゲスト内の Linux ARM64 版 Node.js は、ホスト用 Node.js とは別にゲスト側で必要に応じて取得します。

承認済みの Node.js を使う場合は、ユーザー設定 `wasmLinuxContainers.nodePath` に JSPI が有効な Node.js 24.20 以上の絶対パスを指定してください。指定時は内蔵版より指定先を優先します。オフライン版では引き続き同梱版を使用します。

Linux x64 で内蔵版の起動を検証するには、`npm run package` の後に `bash scripts/vscode-linux-host.sh ./*.vsix /path/to/VSCode-linux-x64/code` を実行してください（VSIX は1本、Xvfb と xauth が必要）。一時プロファイルにインストールし、外部 Node.js を PATH から除いて、統合端末で Debian の初回取得、読み取り専用共有、終了、再起動を確認します。Windows ではこの試験を実行していません。

Windows で内蔵 Node.js を使う場合は、拡張機能が子プロセスの標準入出力を VS Code の仮想端末に接続します。起動時のメッセージに続いて Debian の出力が表示されない場合は、出力パネルの「Wasm Linux Containers」で Node.js のバージョン、プロセス ID、終了コードを確認してください。通常の Start Linux で異常終了した場合は、**Wasm Linux Containers: Show Log** で終了コード直前の診断を確認してください。標準エラーから判別できる場合は、イメージ取得、キャッシュ書き込み、共有などの失敗箇所を表示します。標準エラーの原文や端末の会話はログに転記しません。起動後の端末サイズの変更はゲストに反映されません。

## ポート転送

転送は起動前にユーザー設定に追加します。

```json
{ "wasmLinuxContainers.forwards": ["18081:8080"] }
```

ゲストの 8080 にホストの http://127.0.0.1:18081 から接続できます。待受は IPv4 ループバック限定です。転送先アプリは別途起動してください。

## ローカル専用のオフライン VSIX

Windows x64 / Linux x64 では、ビルドするマシン自身の OS 向けに、Node.js、unkernel の WASM カーネル、Debian 13 ARM64 イメージをまとめた VSIX を作れます。**再配布条件の確認が済むまでは手元での検証専用です。GitHub Releases、Marketplace、CI の成果物などにアップロードしないでください。**

ビルドだけはネットに接続できるマシンで行います。依存関係はロックファイルから取得し、Node.js と Debian は固定 SHA-256 を照合して同梱します。出力先は既存ファイルを上書きしません。

```sh
npm ci --ignore-scripts
npm run package:offline -- ./wasm-linux-containers-offline.vsix
```

対象 OS のデスクトップ版 VS Code で「VSIX からのインストール」からこのファイルを選び、**Open in Debian** を実行します。通常版と拡張 ID が同じなので、別々にはインストールされず置き換わります。オフライン版の表示名は **Wasm Linux Containers (Offline local build)** です。起動先には Node.js、パッケージキャッシュ、インターネット接続は不要です。必要な同梱ファイルが欠けているかハッシュが不一致なら、ダウンロードに切り替えず起動を中止します。

読み取り専用のファイル共有、起動オプションの永続化、設定済みのループバック転送は使えます。オフライン版ではゲストの外部ネットワークを無効にするため、apt 等による依存の取得や **Start Linux with Docker** は利用できません。Docker Engine、コンテナイメージ、開発ツールチェーンは同梱されません。オンライン版に戻すには[ブラウザ同梱版 VSIX](../web/README.md#package-the-browser-workspace-as-a-vsix)を再インストールしてください。

## Docker を使う

コマンドパレットで **Debian Launch Options → Start Linux with Docker** を実行します。事前に起動しているゲストがあれば `sudo poweroff` で終了してください。

- このコマンドを選ぶと、Debian ゲストの標準セットアップが公式 Debian パッケージから Docker Engine を導入し、ゲスト内の Unix ソケットに応答することを確認します。初回に Debian の取得先へ通信し、インストールに数分かかる場合があります。通常の **Start Linux** はこのセットアップを実行しません。
- `Docker ready: server …` が出たら、同じゲスト端末で `docker version` などを使えます。コンテナイメージの取得・実行は自動では行いません。Docker Desktop やホスト側の Docker は変更しません。
- `/work` は読み取り専用。ゲストのデータはフォルダーごとの永続ディスクに保存され、次回の起動で再利用されます。Docker モードはメモリ最低 2 GiB、初回インストール時はゲストディスクに空き 2 GiB が必要です。容量を超える大きなイメージには向きません。
- ブラウザ同梱版 VSIX では、同じ同梱 Git を **Start Linux with Docker** の Debian にオフラインでセットアップします。ホストの Git や資格情報は自動では共有しません。リポジトリはゲスト内の `~/` などにクローンしてください。ネイティブ端末のネットワークはブラウザ版の許可リスト付き中継とは別です。通常の **Start Linux** にはこのセットアップはありません。
- DNS・パッケージ取得・エンジン起動に失敗しても Debian 端末は使えます。端末の理由を確認し、許可されたネットワークに切り替えるなどしてから `sudo poweroff`、再度 **Debian Launch Options → Start Linux with Docker** を実行してください。Docker API のポートは追加・公開しません。Compose・Buildx・Dev Containers 連携は対象外です。

## 自分のプロジェクトを Dev Container で開く

ブラウザ同梱版 VSIX を入れたデスクトップ VS Code で、信頼できるローカルフォルダーを一つ開き、**Debian Launch Options → Start Linux with Dev Container** を実行します。起動確認では実行するイメージと共有先を確かめ、まず読み取り専用を選びます。コンテナから依存関係のインストールや編集が必要なら、読み書きを選んだ場合だけホストの作業コピーに変更が反映されます。秘密情報を含むフォルダーは共有しないでください。

設定はルートの `.devcontainer/devcontainer.json` の `image`、`workspaceFolder`（既定 `/work`）、`remoteUser`（UID/GID は 1000）、`forwardPorts`（省略または1ポート）、`name` に限ります。Linux ARM64 イメージのみで、Dockerfile、Compose、Features、ライフサイクルコマンドや資格情報の自動引き継ぎはありません。通常の Dev Containers 拡張のリモートホスト機能ではありません。

Debian ターミナルに表示される `docker exec` コマンドでコンテナのシェルに入れます。Git は Debian 側で利用できます。アプリをコンテナ内の指定ポート（`0.0.0.0`）で起動すると、ターミナルに表示されたホスト側の `127.0.0.1` URL で確認できます。相手に公開する URL ではありません。終了時はコンテナから抜け、Debian で `sudo poweroff` を実行してください。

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

起動試験は任意です。検証手順、制限と Docker の試験方法は [検証記録](verification.md) にあります。ローカル検証専用で、配布条件は未確認です。

## コード品質と GitHub Actions

- `npm run check` で整形チェック、ESLint、TypeScript ビルド、単体テストを実行します。
- `npm run lint:fix` で ESLint の自動修正、`npm run format` で Prettier の整形を実行します。
- PR の作成・更新時に Windows Server（windows-latest）と Ubuntu で上記チェックを行い、VSIX を作成し拡張本体、CLI、WASM の同梱を確認します。公開やアップロードは行いません。
- 既定ブランチにワークフローが入ったら GitHub の Actions → Extension CI → Run workflow で boot にチェックを入れると、両 OS で Debian の起動、共有、永続化と最小ゲストでの TCP 転送も試せます。初回に GitHub Releases からイメージを取得します。Windows 11 の VS Code 画面操作は対象外です。別の Docker guest smoke は Linux のパッケージ済みランチャーで初回導入と永続ディスクからの再起動を検証します。

## Remote - SSH と Dev Containers の試験

この試験には、信頼できるこのリポジトリの専用チェックアウトと、一時利用の Debian を使います。永続ディスクや既存の SSH 設定があるゲストでは試さないでください。自動試験はホスト側の OpenSSH クライアントと ssh-keygen が必要です。`npm run probe:dev -- ssh` または Extension CI の手動実行で mode に ssh を選ぶと、一時ディスクに OpenSSH を導入し、一時鍵で /work を読み書きします。再起動後にも Debian 既定の SSH サービスが無効であることを確認して終了します。ホストの秘密鍵は共有外に置きます。

### VS Code から接続する

1. ホストで `ssh-keygen -t ed25519 -f ~/.ssh/wlc_ed25519` を実行し専用鍵を作ります。既存の鍵がある場合はその公開鍵を使います。ユーザー設定の wasmLinuxContainers.forwards に `18222:2222` を追加します。
2. **Debian Launch Options → 一時利用・読み取り専用 (Start Linux)** で読み取り専用・一時利用の Debian を起動し、ゲストで `bash /work/fixtures/ssh.sh manual` を実行します。ホストの wlc_ed25519.pub の内容を貼り付けます。最後に表示されるホスト鍵の SHA256 指紋を控え、端末を開いたままにします。
3. ホストの SSH 設定に以下を追加し、別ウィンドウで Remote - SSH から wlc に接続します。初回は指紋が一致することを確認します。

```sshconfig
Host wlc
    HostName 127.0.0.1
    Port 18222
    User user
    IdentityFile ~/.ssh/wlc_ed25519
    IdentitiesOnly yes
```

4. /work を開き、統合端末で `uname -m` が aarch64 になること、VS Code Server の起動時間、ARM64 拡張の補完とブレークポイントを確認します。共有ファイルの編集も試す場合は、専用チェックアウトを使い、先に **Start Linux (Choose Options)** で一時利用と読み書きを選んでください。
5. 一時ゲストの空き容量に余裕があり、Docker の導入に同意した場合に限り、[Docker 試験](verification.md) の Server 欄とコンテナ起動を確認します。続けて `docker run -d --rm --name wlc-test debian:13-slim sleep 1800` を実行し、Dev Containers の Attach to Running Container で wlc-test を選びます。終了後は SSH 端末で `docker stop wlc-test` を実行します。
6. SSH 端末で `mkdir -p ~/wlc-example/.devcontainer` と `cp /work/fixtures/container/devcontainer.json ~/wlc-example/.devcontainer/` を実行し、~/wlc-example を開いて Reopen in Container を試します。Docker はゲストのローカルソケットを使用します。
7. リモートウィンドウを閉じ、起動元で Ctrl+C により試験用 sshd を終了してから `sudo poweroff` を実行します。ゲストの SSH 設定と鍵は残りません。

### Remote - SSH 経由で自分のプロジェクトを開く

上記の手順でゲスト Docker に接続し、信頼できる自分のプロジェクトを Debian に clone して、そのフォルダーを開きます。Microsoft の **Dev Containers: Reopen in Container** を選び、プロジェクトで指定された方法でアプリを起動します。VS Code の［ポート］ビューから動作を確認できます。一時ゲストの作業コピーは終了すると消えるので、変更は終了前に Git などで保存してください。

これは [VS Code の Remote - SSH 経由でゲストの Docker を使う][remote-docker]手順です。ホストの WSL や Docker Desktop、Docker API の公開は不要です。この組み合わせの GUI 実動作はまだ未検証です。

[remote-docker]: https://code.visualstudio.com/remote/advancedcontainers/develop-remote-host#_connect-using-the-remote-ssh-extension

## Docker と HTTP 転送の試験

Windows Server の GitHub Actions で [BusyBox と nginx の起動、HTTP 転送を確認](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49716081612) しました。拡張から試す場合は転送に `18081:8080` を設定して **Start Linux with Docker** で起動します。イメージのダウンロードに同意する場合に限り、ゲストで以下を実行してください。

```sh
df -h /
docker version
docker run --rm busybox echo docker-ok
docker run --rm -p 8080:80 nginx:alpine
```

Server のバージョンと docker-ok を確認し、nginx の起動後にホストで http://127.0.0.1:18081 を開きます。Ctrl+C で nginx を停止し、sudo poweroff で終了します。ゲストには信頼できる ARM64 対応イメージを使用してください。

## VS Code 拡張機能の配布候補を確認する

配布候補はブラウザワークスペース同梱版の1本です。Actions の **Verify browser VSIX candidate** の既定値 `verify` では、その VSIX をビルドし、両方の起動コマンドと同梱物を検証します。公開、アップロード、タグ作成、バージョン更新は行いません。標準ビルドとオフラインビルドはローカルの開発・検証用です。

公開時は[同梱版の配布チェックリスト](distribution.md)に従います。旧ワークフローの公開フラグやタグの再試行は使いません。

## vscode.dev でプロジェクトを扱う

v0.0.8 の統合 VSIX を使います。拡張ホストに OPFS と Web Locks が必要です。ブラウザが拒否した場合、ストレージの設定を変更する前に管理ポリシーを確認してください。認証や TLS 検証を無効化しないでください。

1. 信頼したワークスペースで **Open in Debian** を実行します。仮想フォルダー `wlc:/` は端末の `/home/user/workspace` です。初回のフォルダー追加で端末が閉じた場合は **Start Linux** を実行し、Explorer を更新します。ファイルは 4 MiB までです。シンボリックリンクの操作を拒否します。最近開いた最大 32 ディレクトリを 2.5 秒間隔で調べ、Git 管理領域と node_modules を除きます。端末と保存が競合したら編集内容を別名で保存し、再読込して比較します。同時に実行される端末の書き込みに対する排他ロックはありません。
2. **Import Public GitHub Snapshot** に owner/repo、ブランチ、新規フォルダー名を入力します。履歴を持たないローカル Git リポジトリを作ります。上限は 2,000 ファイル、合計 32 MiB です。LFS、サブモジュール、リンクは未対応です。API の制限や取得中断で一部のファイルが残った場合は新しいフォルダーで再試行します。端末で git status、git diff、git add、git commit を実行してください。コミットにはローカルの作成者情報が必要です。
3. **Publish Committed Snapshot Changes** はローカル HEAD と取り込み時のツリーを比較します。対象、変更ファイル、削除、モードを確認し、公開リポジトリへの書き込みに同意した場合だけ GitHub 認証を行います。API で 1 コミットを作成し、基点 SHA が一致する場合だけブランチを更新します。競合や応答途絶時は先方の履歴を確認し、別フォルダーに再取得して統合してください。既存の Git リモートは変更しません。実リモート更新は未検証です。
4. 既存の Vite プロジェクトで **Restore Guest npm Dependencies** を実行します。信頼確認後に registry.npmjs.org から固定した ARM64 Node 24.22.3 と npm 11.19.1、lockfile v2/v3 の SHA-512 付き tgz を取得し、ゲスト内の一時キャッシュで npm ci --offline を実行します。既存の node_modules は置換されます。最大 1,000 パッケージ、合計 192 MiB です。私設レジストリ、外部取得が必要なインストールスクリプトは対象外です。再起動後は再取得してください。
5. **Run Guest Vite** にフォルダー名と 1024〜65535 のポートを入力します。端末に起動完了が表示されたら **Preview Guest Port** で同じポートを選びます。プレビューのスクリプトは選択したゲスト内ポートの API を読み書きできます。循環 import、特殊なプラグイン、一般の WebSocket には対応していません。
6. **Manage Guest Compose Project** の plugin で Docker Compose v2.39.4 の docker-compose-linux-aarch64 を選びます。固定 SHA-256 は `49082844b87f03cdcd5f5bbef1ba8c9c897b7a2dfb80cea18d61ec8ca6117e0c` です。image では信頼できる ARM64 docker save アーカイブ（最大 256 MiB）と別途確認した SHA-256 を指定します。取り込みで同名タグが置き換わる可能性があります。プラグインとイメージは VSIX に含まれません。
7. プロジェクト直下の自己完結した Compose ファイルで config、up、ps、logs、exec、stop、down を実行します。既定ネットワークに internal: true を指定し、各サービスは一つのコンテナとします。ポート公開、特権、ホストマウント、共有ネットワークは拒否されます。exec は JSON 配列で引数を渡します。ログにはアプリ自身が出力した秘密情報が含まれ得るため共有しないでください。
8. **Debian の停止で Docker データは消えます。** down ではボリュームを削除しません。小規模な PostgreSQL の場合は停止前に backup で postgres ユーザーの postgres データベースを新規 SQL ファイルに書き出します（4 MiB まで）。Git 管理から除外し、バックアップの成功と内容を確認してください。再起動後にプラグインとイメージを再投入し、up の後、空の DB に信頼済み SQL だけを restore します。失敗時は停止せず空き容量などを確認します。

Guest DNS becomes available after detached Compose startup. Only the
`service_started` dependency condition is accepted. A service that needs
another endpoint should retry until it is ready. A health check may still
probe its own local server. Check health with `ps` before running SQL.

<a id="guest-dotnet"></a>

## Debian で .NET 10 を試す（未公開の Web 拡張）

信頼できるプロジェクトだけを **Open in Debian** で開き、コマンドパレットから **Manage Guest .NET** を実行します。MSBuild、テスト、補完、デバッグはプロジェクトのコードをゲスト権限で実行できます。ゲスト内の他のプロジェクトから秘密情報を隔離する仕組みはありません。機密情報を含まない専用プロファイルを使ってください。

1. **info** で導入状況を確認します。SDK がなければ ARM64 用の **Import ICU**、次に **Import SDK** を使います。**Download SDK** は Microsoft への直接接続が必要です。失敗時は下記の公式配布物をファイルで選びます。展開時はゲストとブラウザの両方に 950 MiB 以上の空きが必要です。ICU がなければ起動が中断します。OpenSSL の不足は Debian の libssl3t64 を確認してください。
2. **Select project** で解決の基点となるプロジェクトまたはソリューションを選びます。SDK 選択はそのディレクトリからの .NET の規則に従います。global.json は変更しません。直接記載された TargetFrameworks は選択できます。インポートで決まる値の列挙には未対応です。
3. **Download NuGet** は公開 ID と正規化済みの版を指定し、nuget.org に直接接続します。**Import NuGet** は信頼できる別経路の SHA-512（小文字 hex または base64）か、ファイル名をキー、ハッシュを値とする JSON オブジェクトを貼り付けます。後者では複数選択できます。推移依存、RID 別パッケージ、テストランナーも用意します。既存ファイルは上書きしません。途中で失敗したら未導入分だけ再選択します。
4. **restore**、**build**、**test** を順に実行します。通常の NuGet.Config は維持します。専用 Local.Config はローカルフィードだけを指定します。パッケージ不足は Guest .NET 出力の NU1101、NU1102 などで確認し、不足分を追加します。対象配下に packages.lock.json を検出すると locked mode を使います。ビルドのファイル位置付きエラーは Problems に表示します。
5. 実行用 csproj を選び、保存後に **run** でポートを指定します。DB 不要ならサービス名は空欄です。必要なら同じ Debian で Compose up 後、サービス名と Compose のフォルダを指定します。ゲスト内の TCP 5432 を待ち、PGHOST と WLC_COMPOSE_HOSTS を起動ごとに設定します。認証や SQL の準備確認はアプリ側でも行います。Kestrel は ASPNETCORE_URLS に従う構成にし、Vite の /api を同じゲストの http://127.0.0.1:5127 など選んだポートに向けます。接続情報を VITE_ 変数に入れないでください。**stop** で API を終了し、保存して再度 **run** で再ビルドします。プロセスの標準出力を見たい場合は端末から直接実行します。
6. **Import LS** と **Start C#** は選択したディレクトリ配下の wlc 上の .cs を対象にします。初回の解析には数十分かかる場合があります。ステータスバーの Guest C# をクリックして **Stop C#** で中止、**Start C#** で再試行できます。出力の Guest .NET に表示する stdin acknowledged は書き込み完了までの時間です。解析完了は最初の文書応答を目安にしてください。プロジェクト変更や異常終了後は **Stop C#** と **Start C#** で再接続します。**Import DBG** 後、実行用プロジェクトを選択し、行にブレークポイントを置いて **Debug** または F5 の Debian .NET を試します。通常は **Build and debug** で再ビルドします。**Use existing Debug build** を明示的に選ぶとその回だけビルドを省きます。通常の起動ではビルド時に MSBuild の TargetPath を取得し、既存ビルドを選択した場合は別途評価します。どちらも DLL と隣の Portable PDB を確認します。既存 DLL とソースの一致は保証されません。編集後は必ず再ビルドしてください。外部プロセスへの接続には対応しません。デバッグの終了にはデバッグツールバーを使います。

出力の **Guest .NET** で初期化、プロジェクト探索、最初の文書応答、補完要求と候補数、ビルド、デバッガーの時刻を確認できます。初期化が終わってもプロジェクトの読み込みには数十分かかる場合があります。最初の文書応答までの要求は最大60分、その後は3分で打ち切ります。入力中の古い要求はキャンセルできます。補完が出ないときは対象プロジェクトと .cs の場所を確認し、初回応答後に Ctrl+Space で再試行してください。

端末での再現例です。対象プロジェクトのディレクトリから、ファイル名を置き換えて実行します。

```sh
project='./My API.csproj'
dotnet --info
dotnet --list-sdks
dotnet --list-runtimes
dotnet restore "$project" --configfile "$HOME/.wlc-dotnet/Local.Config" --disable-parallel
dotnet build "$project" -c Debug --no-restore -m:1 --disable-build-servers
dotnet test "$project" -c Debug --no-build --no-restore
ASPNETCORE_URLS=http://127.0.0.1:5127 dotnet run --project "$project" -c Debug --no-build --no-restore --no-launch-profile
```

**restore** が Local.Config を作成します。終了は Ctrl+C です。削除時は言語サーバー、API、デバッグを終了してから、Debian の端末で `ls -la "$HOME/.wlc-dotnet"` を確認します。SDK だけなら `rm -rI -- "$HOME/.wlc-dotnet/10.0.405"`、復元キャッシュだけなら `rm -rI -- "$HOME/.wlc-dotnet/packages"` を実行します。feed、workspace、OPFS 全体を削除する必要はありません。

### 取り込み対象と照合元

固定値は web/src/dotnet.mjs にあります。いずれも利用者が別途取得します。再配布物の追加はありません。

- Microsoft .NET SDK 10.0.405、Linux ARM64、glibc、CoreCLR 10.0.16。[公式メタデータ](https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json) の linux-arm64 tar.gz と SHA-512 を照合します。MIT と同梱の第三者通知を参照してください。
- [Debian trixie libicu76 76.1-4 ARM64](https://deb.debian.org/debian/pool/main/i/icu/libicu76_76.1-4_arm64.deb)。Debian アーカイブ鍵で InRelease を検証し、Packages.xz からパッケージの SHA-256 を確認しました。Unicode/ICU ほかパッケージ内の copyright を参照してください。
- [csharp-ls 0.27.0](https://www.nuget.org/packages/csharp-ls/0.27.0)、MIT、net10.0。NuGet の登録情報からカタログの SHA-512 を確認します。0.30 系の net11.0 要件を避けます。
- [Samsung netcoredbg 3.2.0-1092](https://github.com/Samsung/netcoredbg/releases/tag/3.2.0-1092)、MIT、netcoredbg-linux-arm64.tar.gz。GitHub Releases の asset digest と SHA-256 を照合します。ゲストの .NET 10 と Debug ビルドの Portable PDB を使用します。

<a id="browser-members"></a>

### ブラウザーでのメンバー補完

**Manage Guest .NET** で SDK と依存パッケージを準備し、保存済みの SDK 形式の C# プロジェクトを **Select project** で選びます。対象は直接記載された `net10.0`、Debug、C# 14、UTF-8 です。参照先も同じ条件にしてください。**restore** が完了したら **Browser C# members (experimental)** を選びます。承認すると Debian の MSBuild がプロジェクトを評価します。独自ターゲットも実行され得るため、作業領域全体と依存先を信頼できる場合に限ります。

入力収集前から監視を開始します。準備中に設定の編集、C# ファイルの保存やディスク上の変更を検知すると、その回の準備を中止します。未保存の C# 編集は検索ごとに反映します。監視は最近 Explorer で開いた一部のディレクトリをポーリングするため、端末や外部ツールによる変更は遅れたり通知されない場合があります。端末で変更する前に **Stop C#** を実行し、変更が完了したら必要に応じて復元し、**Browser C# members (experimental)** を再実行してください。準備中に端末で変更した場合も結果を使わずに再実行してください。

**Guest .NET** 出力で MSBuild と転送、ランタイム起動、参照読込、候補検索を区別できます。完了後、変数または型の直後でドットを入力し、Ctrl+Space で候補を表示します。候補欄で **WLC Roslyn** の表示を確認してください。ほかの補完機能が同じ名前や無効な条件分岐内の名前を表示する場合があります。**Guest .NET** の candidates はこの拡張の件数だけを示します。最大 200 個の異なるメンバー名を返します。ブラウザー内で Roslyn が開いている C# 文書の未保存内容を反映します。参照プロジェクトはソースから解決します。拡張が補完用ソースを外部に送ることはありません。

- 対象は最大 4 プロジェクト、ソース 256 件、参照 DLL 512 件。1 ソース 1 MiB、1 DLL 8 MiB、転送合計 32 MiB までです。SDK パックとゲストの NuGet キャッシュ以外の DLL、参照別名、重複ソースやリンクには対応しません。
- SDK が Compile に加えたグローバル using などを含みます。アナライザー、ソースジェネレーター、Razor、独自コンパイラ引数や条件の複雑なビルドは対象外です。名前の候補だけを扱い、型チェックの最終確認には **build** を使います。
- 設定変更、追加・削除、SDK や依存先の変更、端末からの変更後は **Stop C#**、必要に応じて **restore**、再度 **Browser C# members** と進みます。Explorer の監視は最近表示した最大 32 ディレクトリに限られます。未監視の変更は自動検出できません。監視中の変更を検出した場合や保存したソースを閉じた場合は停止することがあります。失敗時は出力を確認し、復元・ビルドを済ませてから再実行してください。
- **Start C#** はゲストの言語サーバーに切り替えます。F5 はゲスト内のデバッガーを使います。ブラウザーの補完は DLL を更新しません。デバッグ前に保存してビルドしてください。
