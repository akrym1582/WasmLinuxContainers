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

## VS Code 拡張機能の発行

GitHub の Actions → **Publish VS Code extension** → **Run workflow** で `main` を選び、`bump` に `patch`、`minor`、`major` のいずれかを指定します。ワークフローはビルドとテスト、VSIX の同梱ファイルの確認を行い、バージョン更新コミットと `vX.Y.Z` タグを push して、GitHub Release に VSIX を添付します。

Visual Studio Marketplace にも発行する場合は、[Marketplace の発行元管理画面](https://marketplace.visualstudio.com/manage)で `ymknr1582` の Trusted Publishing を開き、次のポリシーを追加します。その後、ワークフロー実行時に `publish_marketplace` を有効にします。GitHub Actions の OIDC で認証するため、PAT や GitHub Actions のシークレットは不要です。Marketplace の拡張機能 ID は `ymknr1582.wasm-linux-containers` です。

| Trusted Publishing の項目 | 設定値                  |
| ------------------------- | ----------------------- |
| Repository owner          | `akrym1582`             |
| Repository                | `WasmLinuxContainers`   |
| Workflow                  | `publish-extension.yml` |
| Environment               | 空欄                    |

タグの push 後に発行が失敗した場合は、`main` から新しくワークフローを起動し、`retry_tag` に対象タグ（例 `v0.0.2`）を指定します。指定したタグのコミットから VSIX を再作成します。Marketplace も再試行する場合は `publish_marketplace` を有効にします。
