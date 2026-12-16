# Wasm Linux Containers

[English](README.md)

**VSIX は1本、起動方法は2つ。** デスクトップ版 VS Code にブラウザワークスペース同梱版を入れると、同じ拡張から次の2つを選べます。

| コマンド                                          | 開く開発環境                                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Start Linux**                                   | VS Code の統合ターミナルで Debian を起動し、開いているローカルフォルダーを `/work` に共有します。 |
| **Wasm Linux Containers: Open Browser Workspace** | 外部の対応 Chromium に、Debian・エディタ・プレビューを開きます。                                  |

ブラウザ側の Linux は Web Worker 内で動きます。ブラウザの保存領域とデスクトップ側の `/work` は別で、自動同期しません。VS Code 内の Webview や `vscode.dev` へのインストールには未対応です。ソースから Web アプリだけを起動することもできます。

**公開候補はこの同梱版のみで、まだ未公開です。** 手元で試すには、[同梱版 VSIX をローカルビルド](web/README.md#package-the-browser-workspace-as-a-vsix)してください。WSL、Hyper-V、Docker Desktop は不要です。

## VSIX からブラウザワークスペースを使う

1. 通常の VS Code で **VSIX からのインストール** を選び、`wasm-linux-containers-browser.vsix` をインストールします。
2. コマンドパレットで **Wasm Linux Containers: Open Browser Workspace** を実行します。VS Code が手元の PC だけに配信サーバーを起動し、`http://127.0.0.1:41724/` を開きます。既定ブラウザが対応していなければ、同じ URL を対応版 Chromium で開きます。
3. **Start Debian + React Dev Container** を押すと、Debian と Docker 内の React/Vite をまとめて起動できます。軽く試すなら **Start Debian** → **Set up React/Vite** で、Docker を使わずに動かせます。開発画面で **Stop Debian** を押してから、起動した VS Code のウィンドウを閉じてください。

同梱版は利用時に Node.js や Vite を別途起動する必要がありません。ブラウザの保存先は URL ごとに別なので、従来の `:5173` で保存したデータは自動では移りません。同梱版には Docker 用素材も入っています。ローカル中継（npm と Docker Hub の許可リスト付き）は既定でオンです。初回のイメージと依存パッケージの取得にはネット接続が必要です。ローカル用 VSIX の作り方は [ブラウザ版ガイド](web/README.md#package-the-browser-workspace-as-a-vsix) を参照してください。

## ブラウザ版を試す

ソースから準備するマシンには Node.js 24.20 以上とネット接続が必要です。

```sh
cd web
npm ci
npm run prepare:assets
npm run prepare:react # React/Vite も試す場合
npm run dev
```

1. ブラウザで `http://127.0.0.1:5173` を開き、**Start Debian** を押します。
2. ターミナルで `uname -m` を実行すると `aarch64` と表示されます。エディタで `index.html` を編集して **Save file** を押し、**Start sample server** でプレビューを開きます。
3. React/Vite の素材も準備した場合は、**Set up React/Vite** でサンプルを編集できます。保存後に **Build React preview** を押すと、Debian 内でビルドして表示を更新します。
4. 終了時は **Stop Debian**。同じブラウザプロファイル・同じ URL で開くと、保存済みファイルを使えます。ブラウザの保存領域はバックアップではありません。

準備済みサイトを開く側に Node.js は不要です。対応ブラウザ、React/Vite の追加方法、保存やプレビューの制限は [ブラウザ版ガイド](web/README.md) にあります。

### ネット接続・Docker の扱い

- **ローカルで開くと、許可リスト付きの中継は既定でオンです。** VSIX から開いた画面でも、手元の Vite から開いた画面でも同じです。起動前のチェックを外せばオフにできます。静的配信には中継がなく、公開中継も対象外です。[ローカル中継の詳細](web/README.md#optional-outbound-relay-for-local-development)
- **React/Vite の Dev Container をローカルで試せます。** 共通の `.devcontainer/devcontainer.json` を使う、固定の ARM64 サンプルです。任意のリポジトリや Compose は未対応です。[ブラウザの試用手順](web/README.md#try-the-shared-react-dev-container-local-only)・[通常の VS Code で同じサンプルを試す手順](docs/usage.md#ブラウザ版と同じ-reactvite-プロジェクトを試す)
- **同梱版 VSIX とブラウザ用の生成済みイメージはローカル検証用です。** [再配布レビューの状況](docs/distribution.md)を確認してください。

### 同じ React/Vite 開発環境を試す

Linux の準備マシンで `web/` に移動し、上の手順に加えて `npm run prepare:devcontainer` を実行してから Vite を起動します。ホスト側の Docker は不要です。

1. ブラウザで **Start Debian + React Dev Container** を押します。中継の既定許可先には npm と Docker Hub が含まれます。
2. `devcontainer/src/App.jsx` を編集して **Save file** → **Build container preview**。Vite がコンテナ内でビルドした結果が右のサンドボックス内プレビューに出ます。任意の Web サーバーに HTTP 接続するプレビューではなく、HMR や外部 API を使うフルスタック画面の動作検証には対応していません。ソースは再起動後も残りますが、イメージと依存パッケージは毎回準備し直します。
3. ブラウザでは固定の ARM64 サンプルのみ対応しています。任意のプロジェクトや Docker Compose の設定は取り込めません。

準備するファイル、対応 OS、ネットワークと保存の詳細は[ブラウザ版ガイド](web/README.md#try-the-shared-react-dev-container-local-only)を参照してください。

### デスクトップで同じ Dev Container と HTTP を試す

1. [Remote - SSH の手順](docs/usage.md#ブラウザ版と同じ-reactvite-プロジェクトを試す)でゲスト Docker に接続し、`~/react-vite` を開きます。Microsoft の **Dev Containers: Reopen in Container** を実行します。
2. コンテナの端末で `npm ci` → `npm run dev -- --host 0.0.0.0`。VS Code の［ポート］ビューから 5173 を開き、実際の HTTP 画面を確認します。標準 Dev Containers CLI では確認済みですが、Remote - SSH と Reopen in Container の組み合わせは GUI 未検証です。
3. Dev Container を使わず、デスクトップ側の Debian で直接 HTTP サーバーを試す場合は、起動前に `"wasmLinuxContainers.forwards": ["18081:8080"]` を設定します。ゲストの 8080 でアプリを別途起動し、ホストのブラウザで `http://127.0.0.1:18081/` を開きます。

## デスクトップ VS Code 拡張

ローカルのフォルダーを VS Code で普段どおり編集し、そのまま Debian から `/work` として使いたい場合は、同じ VSIX のデスクトップ機能（Windows 11 x64 / Linux x64）を使います。

![利用イメージ。VS Code のコマンドパレットで Start Linux を選ぶと、統合ターミナルで Debian が起動。uname -m は aarch64 を返し、/work にローカルフォルダーが見える。](docs/media/start-linux.png)

_デスクトップ拡張の利用イメージ（手順を示す再現図です。実画面のスクリーンショットではありません）。_

### VS Code で Linux を起動する

1. **VSIX をインストール。** デスクトップ版 VS Code 1.96 以上の拡張機能ビューで「…」→「VSIX からのインストール」を選びます。VSIX が手元になければ、下の[VSIX のローカルビルド](#vsix-のローカルビルド)で作成できます。
2. **信頼できるローカルフォルダーを1つ開く。** `Ctrl+Shift+P` でコマンドパレットを開き、**Start Linux** を選びます。初回だけ専用 Node.js と Debian をダウンロードし、次回からはキャッシュを使います。システムへの Node.js のインストールは不要です。
3. **Debian が起動したら、ターミナルで確認。** `uname -m` は `aarch64` を返し、`ls /work` でホストと共有しているファイルが見えます。終了はゲスト側で `sudo poweroff`。ターミナルが閉じるまで待ってください。

既定は **`/work` が読み取り専用の一時ゲスト**です。ホスト側では普段どおり編集できます。ゲスト内だけの変更は終了すると残りません。

### 用途で選ぶ

- **Linux コマンドを試す：Start Linux**。読み取り専用・一時利用です。
- **ゲストから編集する／再起動後も状態を残す：Start Linux (Choose Options)**。読み書きと永続化は別々に選べます。
- **Debian 内で Docker を使う：Wasm Linux Containers: Start Linux with Docker**。初回はオンラインで Docker Engine を導入し、ワークスペースの永続ディスクを再利用します。[Docker の使い方](docs/usage.md#docker-を使う)
- **初回からネット接続なしで起動する：オフライン VSIX**。[手順](docs/usage.md#ローカル専用のオフライン-vsix)に沿って接続できるマシンで作り、対象 OS にインストールします。Docker と開発ツールは同梱しません。
- **ゲストの Web アプリをホストで開く：ポート転送**。[設定手順](docs/usage.md#ポート転送)に沿って、ホストの `127.0.0.1` から接続します。

### VSIX のローカルビルド

Linux の準備マシンで [同梱版のビルド手順](web/README.md#package-the-browser-workspace-as-a-vsix)を実行します。生成した `wasm-linux-containers-browser.vsix` は **Start Linux** と **Open Browser Workspace** の両方を含みます。公開は行わず、ローカル検証で使ってください。

## 詳しい使い方と検証範囲

- [デスクトップ拡張の利用ガイド](docs/usage.md)：CPU・メモリ、Vite/.NET のファイル監視、永続化、ポート転送、Remote - SSH と Dev Containers の試験手順。
- [検証記録](docs/verification.md)：Windows・Linux で確認した内容と未検証の項目。通常起動では言語サーバーとデバッガーはホスト側のままです。

## ライセンス

本プロジェクトの自作コードは [MIT](LICENSE) です。同梱する第三者のソフトウェアは各自のライセンスに従います。[第三者の素材一覧](THIRD-PARTY-NOTICES.md)と[配布チェックリスト](docs/distribution.md)を参照してください。
