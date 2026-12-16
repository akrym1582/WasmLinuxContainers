# Wasm Linux Containers

**ブラウザで Debian を起動し、コードを編集してその場で確認できます。**

ブラウザ版がこのプロジェクトのメインです。エディタ、Debian 13 ARM64 ターミナル、プレビューを1画面にまとめています。Linux はサーバーではなく、ブラウザの Web Worker 内で動きます。通常の起動に WSL、Hyper-V、Docker Desktop や VS Code は不要です。

通常の VS Code では、ブラウザワークスペース同梱版の VSIX から起動できます。開発画面は対応する外部ブラウザで開き、Debian はそのブラウザ内で動きます。VS Code 内の Webview や `vscode.dev` へのインストールには対応していません。ソースから Web アプリだけを起動することもできます。

## VSIX からブラウザワークスペースを使う

1. 通常の VS Code で **VSIX からのインストール** を選び、`wasm-linux-containers-browser.vsix` をインストールします。
2. コマンドパレットで **Wasm Linux Containers: Open Browser Workspace** を実行します。VS Code が手元の PC だけに配信サーバーを起動し、`http://127.0.0.1:41724/` を開きます。既定ブラウザが対応していなければ、同じ URL を対応版 Chromium で開きます。
3. **Start Debian + React Dev Container** を押すと、Debian と Docker 内の React/Vite をまとめて起動できます。軽く試すなら **Start Debian** → **Set up React/Vite** で、Docker を使わずに動かせます。開発画面で **Stop Debian** を押してから、起動した VS Code のウィンドウを閉じてください。

同梱版は利用時に Node.js や Vite を別途起動する必要がありません。ブラウザの保存先は URL ごとに別なので、従来の `:5173` で保存したデータは自動では移りません。同梱版には Docker 用素材も入っています。初回のイメージと依存パッケージの取得にはネット接続が必要です。ローカル用 VSIX の作り方は [ブラウザ版ガイド](web/README.md#package-the-browser-workspace-as-a-vsix) を参照してください。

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
- **ブラウザ版は未公開です。** 生成済みイメージを他の人に配信する前に、[再配布条件](docs/distribution.md)を確認してください。

### 同じ React/Vite 開発環境を試す

Linux の準備マシンで `web/` に移動し、上の手順に加えて `npm run prepare:devcontainer` を実行してから Vite を起動します。ホスト側の Docker は不要です。

1. ブラウザで **Start Debian + React Dev Container** を押します。中継の既定許可先には npm と Docker Hub が含まれます。
2. `devcontainer/src/App.jsx` を編集して **Save file** → **Build container preview**。Vite がコンテナ内でビルドした結果が右のプレビューに出ます。ソースは再起動後も残りますが、イメージと依存パッケージは毎回準備し直します。
3. 通常の VS Code では、[同じサンプルを Remote - SSH と Dev Containers で開く手順](docs/usage.md#ブラウザ版と同じ-reactvite-プロジェクトを試す)を使います。固定サンプル以外の取り込みや、ブラウザ版の HMR はまだ対象外です。

準備するファイル、対応 OS、ネットワークと保存の詳細は[ブラウザ版ガイド](web/README.md#try-the-shared-react-dev-container-local-only)を参照してください。

## デスクトップ VS Code 拡張

ローカルのフォルダーを VS Code で普段どおり編集し、そのまま Debian から `/work` として使いたい場合は、Windows 11 x64 / Linux x64 向けのデスクトップ拡張も使えます。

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

ソースのビルドには Node.js 24.20 以上が必要です。リポジトリのルートで実行します。

```sh
npm ci --ignore-scripts
npm run package
```

生成した `.vsix` を使って上の手順でインストールします。**再配布条件の確認が済むまではローカル検証専用です。** GitHub Releases や Marketplace への公開手順は[配布チェックリスト](docs/distribution.md)をご覧ください。

## 詳しい使い方と検証範囲

- [デスクトップ拡張の利用ガイド](docs/usage.md)：CPU・メモリ、Vite/.NET のファイル監視、永続化、ポート転送、Remote - SSH と Dev Containers の試験手順。
- [検証記録](docs/verification.md)：Windows・Linux で確認した内容と未検証の項目。通常起動では言語サーバーとデバッガーはホスト側のままです。
