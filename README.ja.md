# Wasm Linux Containers

[English](README.md)

WSL・Hyper-V・Docker Desktop なしで Debian 13 ARM64 を起動できます。**デスクトップ版 VS Code に入れる VSIX は1本**です。統合ターミナルでの Linux 起動と、外部ブラウザでの開発画面の両方が入ります。

| 起点                                     | 対応状況         | 作業する場所                                                                  |
| ---------------------------------------- | ---------------- | ----------------------------------------------------------------------------- |
| デスクトップ版 VS Code                   | VSIX に同梱      | ローカルフォルダーを VS Code で編集し、統合ターミナルで Debian を使います。   |
| デスクトップ版 VS Code から開く Chromium | 同じ VSIX に同梱 | 別タブのエディター、ターミナル、保存領域を使います。                          |
| `vscode.dev`                             | 未対応           | 現在の VSIX に Web 拡張の入口はありません。外部ブラウザの開発画面とは別です。 |

`vscode.dev` に直接インストールできるようにする対応は、デスクトップ向け単一 VSIX の初回公開後に進める予定です。

## インストール

1. 初回の公開版は準備中です。今すぐ試す場合は [同梱版 VSIX を手元でビルド](web/README.md#package-the-browser-workspace-as-a-vsix)してください。公開後は [GitHub Releases](https://github.com/akrym1582/WasmLinuxContainers/releases) から `wasm-linux-containers-browser-*.vsix` を入手できます。
2. デスクトップ版 VS Code 1.96 以上で「拡張機能」→「…」→「VSIX からのインストール」を選びます。
3. 信頼できるローカルフォルダーを開き、コマンドパレットから次のどちらかを選びます。

デスクトップで Linux を起動する手順は Windows 11 x64 と Linux x64 が対象です。ブラウザワークスペースには[対応 Chromium ブラウザ](web/README.md#static-hosting-and-limits)も必要です。利用する PC に Node.js を入れたり、Vite を別で起動したりする必要はありません。

## 作業する場所を選ぶ

- **自分のプロジェクトを使う → デスクトップ版 VS Code で Start Linux。** 開いているフォルダーが Debian から `/work` に見えます。ソースは VS Code で編集し、Linux のコマンドは統合ターミナルで実行します。既定では Debian 側から読み取り専用です。Debian のツールからファイルを書き換えるなら **Start Linux (Choose Options)** で書き込みを許可します。その場合、`/work` への変更は PC の元ファイルに反映されます。
- **ブラウザに独立した作業環境を開く → Wasm Linux Containers: Open Browser Workspace。** `http://127.0.0.1:41724/` に専用エディター・Debian ターミナル・プレビューが開きます。**Start Debian** または **Start Debian + React Dev Container** を押すと、そのタブの中で Linux が動きます。起動しても VS Code のフォルダーはコピーされません。

### ブラウザでできること・制限

ブラウザの Debian ターミナルで、同梱の Git を使って自分のリポジトリを取得できます。サンプルは動作確認用で、PC のフォルダーはコピーしません。

- **保存：** **Save file** で保存し、終わるときは **Stop Debian**。同じブラウザプロファイルで同じ URL を開けば、続きから作業できます。VS Code や `/work` とは同期しません。ポート番号やプロファイルを変えると保存先も別になります。サイトデータを消すとファイルが失われるため、大事なファイルは別の場所にもコピーしてください。
- **編集：** 専用エディターで開けるのは、1ファイルあたり512 KiBまでの UTF-8 ファイルです。それ以外は Debian のターミナルで扱います。普段の VS Code 拡張、補完、デバッガーを使いたいときはデスクトップ側で作業してください。
- **Web アプリ：** 自分の Web アプリは [Debian のポートを転送](web/README.md#open-a-running-guest-app-locally)して、この PC のブラウザで確認できます。HTTP と WebSocket が通り、Vite の保存時更新（HMR）も使えます。外部 URL は公開しません。付属サンプルのプレビューは手動ビルドのままです。
- **Debian から外への通信：** ローカル版では、通信中継を使って LAN のプライベート IPv4 にある API や DB、許可した公開サイトに、Debian のターミナルやプログラムから接続できます。たとえば LAN 上の `192.168.1.20:8080` には接続できますが、PC の `127.0.0.1` にしか待ち受けていないサービスには接続できません。これは Debian から外への通信で、PC から Debian に入るポート転送とは別です。[中継の詳細](web/README.md#optional-outbound-relay-for-local-development)
- **Docker：** 付属の React サンプルのほか、[Debian 内に置いた自分のプロジェクトを、その設定で起動](web/README.md#start-a-dev-container-for-your-own-project)できます。ARM64 イメージを指定する設定に対応します。PC のフォルダー共有、Dockerfile・Compose、自動実行コマンドには対応していません。Docker イメージは再起動後に再取得します。
- **開く場所：** デスクトップ版 VS Code から外部ブラウザに開きます。VS Code のエディタータブ内に埋め込んで使ったり、`vscode.dev` にこの VSIX をインストールしたりはできません。拡張の開発・検証用に [VS Code なしでソースから起動](web/README.md#run-locally)する方法もあります。

## ブラウザで自分のプロジェクトを開発する

1. デスクトップ版 VS Code から **Wasm Linux Containers: Open Browser Workspace** を開きます。Dev Container を使うなら **Enable Dev Containers for this boot** を選んでから **Start Debian** を押します。
2. Debian ターミナルで `git clone <HTTPS のリポジトリ URL>` を実行します。[ARM64 イメージ方式の Dev Container](web/README.md#start-a-dev-container-for-your-own-project)なら、取得したフォルダー名を入れて **Start Project Dev Container** を押します。
3. プロジェクトの Dev Container を起動したら、**Workspace file** でファイルを選び、**Save file** で保存します。Dev Container を使わないプロジェクトはターミナルで編集します。ターミナルからアプリを起動し、**Forward guest port** → **Open forwarded app** で動作を確認できます。変更は Git でコミット・push します。

## ブラウザで React/Vite を試す

1. ブラウザワークスペースで **Start Debian + React Dev Container** を押します。初回セットアップには Docker Hub のイメージと npm の依存パッケージを取得するためのネット接続が必要です。
2. `devcontainer/src/App.jsx` を編集し、**Save file** → **Build container preview** を押します。コンテナ内でビルドした結果が右側のプレビューに出ます。
3. Docker を使わず軽く試すなら、**Start Debian** → **Set up React/Vite**。編集・保存後に **Build React preview** を押します。

ローカルでは通信中継が既定でオンです。npm、Docker Hub、GitHub と Azure Repos の主要 HTTPS ホストを許可します。オフラインで起動したい場合は、起動前にチェックを外してください。静的サイトとして配信する場合は中継がありません。[通信中継の詳細](web/README.md#optional-outbound-relay-for-local-development)・[ブラウザのサンプル手順](web/README.md#try-the-shared-react-dev-container-local-only)

## デスクトップで同じ Dev Container と HTTP を試す

自分のプロジェクトを直接起動するなら、信頼できるフォルダーを開き、**Wasm Linux Containers: Start Linux with Dev Container** を実行します。ブラウザと同じく、ARM64 イメージを指定する `.devcontainer/devcontainer.json` に対応します。VS Code 拡張自体がコンテナ内で動くわけではありません。[デスクトップでの起動手順](docs/usage.md#自分のプロジェクトを-dev-container-で開く)

標準の Dev Containers 拡張を使う場合は、次の別手順です。

1. [Remote - SSH の手順](docs/usage.md#ブラウザ版と同じ-reactvite-プロジェクトを試す)でゲスト Docker に接続し、`~/react-vite` を開きます。Microsoft の **Dev Containers: Reopen in Container** を実行します。
2. コンテナの端末で `npm ci` → `npm run dev -- --host 0.0.0.0`。VS Code の［ポート］ビューから 5173 を開き、実際の HTTP 画面を確認します。標準 Dev Containers CLI では確認済みですが、Remote - SSH と Reopen in Container の組み合わせは GUI 未検証です。
3. Dev Container を使わず、デスクトップ側の Debian で直接 HTTP サーバーを試す場合は、起動前に `"wasmLinuxContainers.forwards": ["18081:8080"]` を設定します。ゲストの 8080 でアプリを別途起動し、ホストのブラウザで `http://127.0.0.1:18081/` を開きます。

## デスクトップ VS Code 拡張

ローカルのフォルダーを VS Code で普段どおり編集し、そのまま Debian から `/work` として使いたい場合は、同じ VSIX のデスクトップ機能（Windows 11 x64 / Linux x64）を使います。

![利用イメージ。VS Code のコマンドパレットで Start Linux を選ぶと、統合ターミナルで Debian が起動。uname -m は aarch64 を返し、/work にローカルフォルダーが見える。](docs/media/start-linux.png)

_デスクトップ拡張の利用イメージ（手順を示す再現図です。実画面のスクリーンショットではありません）。_

### VS Code で Linux を起動する

1. **VSIX をインストール。** デスクトップ版 VS Code 1.96 以上の拡張機能ビューで「…」→「VSIX からのインストール」を選びます。VSIX の入手先は[インストール手順](#インストール)を参照してください。
2. **信頼できるローカルフォルダーを1つ開く。** `Ctrl+Shift+P` でコマンドパレットを開き、**Start Linux** を選びます。初回に Debian をダウンロードします。**Start Linux** と **Start Linux (Choose Options)** の既定の起動には、JSPI が動作する VS Code 内蔵 Node.js 24.20 以上が必要です。確認に失敗した場合は VS Code を更新してください。専用 Node.js の自動取得やキャッシュの利用は行いません。[Node.js の指定方法](docs/usage.md#nodejs-の指定)も参照してください。
3. **Debian が起動したら、ターミナルで確認。** `uname -m` は `aarch64` を返し、`ls /work` でホストと共有しているファイルが見えます。終了はゲスト側で `sudo poweroff`。ターミナルが閉じるまで待ってください。

既定は **`/work` が読み取り専用の一時ゲスト**です。ホスト側では普段どおり編集できます。ゲスト内だけの変更は終了すると残りません。

### 用途で選ぶ

- **Linux コマンドを試す：Start Linux**。読み取り専用・一時利用です。
- **ゲストから編集する／再起動後も状態を残す：Start Linux (Choose Options)**。読み書きと永続化は別々に選べます。
- **Debian 内で Docker を使う：Wasm Linux Containers: Start Linux with Docker**。初回はオンラインで Docker Engine を導入し、ワークスペースの永続ディスクを再利用します。[Docker の使い方](docs/usage.md#docker-を使う)
- **初回からネット接続なしで起動する：オフライン VSIX**。[手順](docs/usage.md#ローカル専用のオフライン-vsix)に沿って接続できるマシンで作り、対象 OS にインストールします。Docker と開発ツールは同梱しません。
- **ゲストの Web アプリをホストで開く：ポート転送**。[設定手順](docs/usage.md#ポート転送)に沿って、ホストの `127.0.0.1` から接続します。

### VSIX のローカルビルド

Linux の準備マシンで [同梱版のビルド手順](web/README.md#package-the-browser-workspace-as-a-vsix)を実行します。生成した `wasm-linux-containers-browser.vsix` は **Start Linux** と **Open Browser Workspace** の両方を含みます。拡張を変更して試したいときはこちらを使います。

## リポジトリの構成

- [`src/`](src)：デスクトップ版 VS Code 拡張。コマンド、Debian と統合ターミナルの起動・終了、外部ブラウザを開く処理を担当します。
- [`web/`](web)：外部ブラウザで動く開発画面。Debian を動かす Web Worker、ブラウザでの保存、ローカル通信中継を含みます。デスクトップ向け VSIX に組み込まれますが、`vscode.dev` 用の拡張ではありません。

## 詳しい使い方と検証範囲

- [ブラウザワークスペースの詳細](web/README.md)：対応ブラウザ、保存、プレビュー、通信の制限。
- [デスクトップ拡張の利用ガイド](docs/usage.md)：CPU・メモリ、Vite/.NET のファイル監視、永続化、ポート転送、Remote - SSH と Dev Containers の試験手順。
- [検証記録](docs/verification.md)：Windows・Linux で確認した内容と未検証の項目。通常起動では言語サーバーとデバッガーはホスト側のままです。

- [配布チェックリスト](docs/distribution.md)：同梱 VSIX の公開状況と手順。

## ライセンス

本プロジェクトの自作コードは [MIT](LICENSE) です。同梱する第三者のソフトウェアは各自のライセンスに従います。[第三者の素材一覧](THIRD-PARTY-NOTICES.md)と[配布チェックリスト](docs/distribution.md)を参照してください。
