# Wasm Linux Containers

Windows 11 x64 / Linux のデスクトップ版 VS Code から unkernel で Debian 13 ARM64 を起動する非公式の試作版です。WSL、Hyper-V、Docker Desktop は不要です。ホストで編集してゲストの端末で実行します。言語サーバーやデバッガーはホスト側のままです。

## Windows で始める

1. Node.js 24.20 以上（JSPI 必須）と VS Code 1.96 以上をインストールし、VS Code を再起動します。初回は GitHub Releases から Debian を取得します。承認されたネットワークで利用してください。
2. 拡張機能ビューの「…」から「VSIX からのインストール」を選び、本体の .vsix を指定します。
3. 信頼できるローカルフォルダーを1つ開き、Ctrl+Shift+P → **Wasm Linux Containers: Start**。共有方法と保存方法を選びます。まず「読み取り専用」「一時利用」を推奨します。
4. Debian のプロンプトが出たら次を実行します。

```sh
uname -m
cd /work
ls -la
```

5. 終了時は端末で **sudo poweroff** を実行し、端末の終了を待ちます。Stop は終了方法を表示します。強制終了は破損の危険があります。Show Log は起動段階と終了状況を表示します。

Linux も同じ手順です。Node が見つからない場合はユーザー設定 wasmLinuxContainers.nodePath に node.exe または node の絶対パスを指定します。転送は起動前にユーザー設定に追加します。

```json
{ "wasmLinuxContainers.forwards": ["18081:8080"] }
```

ゲストの 8080 にホストの http://127.0.0.1:18081 から接続できます。待受は IPv4 ループバック限定です。転送先アプリは別途起動してください。

## データの扱い

- 1 CPU、メモリ 2048 MiB。書き込みを許可した /work の変更は即座にホストに反映され、一時利用でも残ります。秘密情報を含むフォルダーや信頼できないコードには使わないでください。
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
- 既定ブランチにワークフローが入ったら GitHub の Actions → Extension CI → Run workflow で boot にチェックを入れると、両 OS で Debian の起動、共有、永続化と最小ゲストでの TCP 転送も試せます。初回に GitHub Releases からイメージを取得します。Windows 11 の VS Code 画面操作や Docker は対象外です。

## Remote - SSH と Dev Containers の試験

このリポジトリを信頼済みのローカルフォルダーとして開きます。自動試験はホスト側の OpenSSH クライアントと ssh-keygen が必要です。`npm run probe:dev -- ssh` または Extension CI の手動実行で mode に ssh を選ぶと、一時ディスクに OpenSSH を導入し、一時鍵で /work を読み書きして終了します。ホストの秘密鍵は共有外に置きます。

### VS Code から接続する

1. ホストで `ssh-keygen -t ed25519 -f ~/.ssh/wlc_ed25519` を実行し専用鍵を作ります。既存の鍵がある場合はその公開鍵を使います。ユーザー設定の wasmLinuxContainers.forwards に `18222:2222` を追加します。
2. Start から永続化を選び、ゲストで `bash /work/fixtures/ssh.sh manual` を実行します。ホストの wlc_ed25519.pub の内容を貼り付けます。最後に表示されるホスト鍵の SHA256 指紋を控え、端末を開いたままにします。
3. ホストの SSH 設定に以下を追加し、別ウィンドウで Remote - SSH から wlc に接続します。初回は指紋が一致することを確認します。

```sshconfig
Host wlc
    HostName 127.0.0.1
    Port 18222
    User user
    IdentityFile ~/.ssh/wlc_ed25519
    IdentitiesOnly yes
```

4. /work を開き、統合端末で `uname -m` が aarch64 になること、VS Code Server の起動時間、ARM64 拡張の補完とブレークポイントを確認します。共有ファイルの編集には最初の Start で書き込み許可が必要です。
5. 接続先で Docker の導入に同意した場合に限り、[Docker 試験](docs/verification.md) の Server 欄とコンテナ起動を確認します。続けて `docker run -d --rm --name wlc-test debian:13-slim sleep 1800` を実行し、Dev Containers の Attach to Running Container で wlc-test を選びます。終了後は SSH 端末で `docker stop wlc-test` を実行します。
6. SSH 端末で `mkdir -p ~/wlc-example/.devcontainer` と `cp /work/fixtures/container/devcontainer.json ~/wlc-example/.devcontainer/` を実行し、~/wlc-example を開いて Reopen in Container を試します。Docker はゲストのローカルソケットを使用します。
7. リモートウィンドウを閉じ、起動元で Ctrl+C により sshd を終了してから `sudo poweroff` を実行します。

## Docker で開発する

Windows Server の GitHub Actions で [BusyBox と nginx の起動、HTTP 転送を確認](https://github.com/akrym1582/WasmLinuxContainers/actions/runs/49716081612) しました。拡張から試す場合は転送に `18081:8080` を設定し、永続化を選びます。初回のパッケージ取得とイメージのダウンロードに同意する場合に、ゲストで以下を実行してください。

```sh
df -h /
docker version
docker run --rm busybox echo docker-ok
docker run --rm -p 8080:80 nginx:alpine
```

Server のバージョンと docker-ok を確認し、nginx の起動後にホストで http://127.0.0.1:18081 を開きます。Ctrl+C で nginx を停止し、sudo poweroff で終了します。ゲストには信頼できる ARM64 対応イメージを使用してください。
