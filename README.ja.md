# Wasm Linux Containers

[English](README.md)

WSL・Hyper-V・Docker Desktop なしで Debian 13 ARM64 を起動できます。1本の VSIX にデスクトップ版のターミナル、外部ブラウザの開発画面、試験提供の Web 版ターミナルを同梱しています。

| 起点                                     | 対応状況         | 作業する場所                                                                     |
| ---------------------------------------- | ---------------- | -------------------------------------------------------------------------------- |
| デスクトップ版 VS Code                   | VSIX に同梱      | ローカルフォルダーを VS Code で編集し、統合ターミナルで Debian を使います。      |
| デスクトップ版 VS Code から開く Chromium | 同じ VSIX に同梱 | 別タブのエディター、ターミナル、保存領域を使います。                             |
| `vscode.dev`                             | 試験提供         | エクスプローラーでゲストのファイルを編集し、統合ターミナルで Debian を使います。 |

## インストール

デスクトップ版 VS Code 1.96 以上または [vscode.dev](https://vscode.dev/) の Marketplace から **Wasm Linux Containers**（`ymknr1582.wasm-linux-containers`）をインストールします。手動の場合は [v0.0.7 の VSIX](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.7/wasm-linux-containers-browser-0.0.7.vsix) をダウンロードし、「拡張機能」→「…」→「VSIX からのインストール」で選択します。

**v0.0.7 の対応ソース** — [Debian・Git・Docker のソース](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.7/wasm-linux-containers-debian-sources-0.0.7.tar.gz) と [カーネル・ランタイムなどのソース](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.7/wasm-linux-containers-other-sources-0.0.7.tar.gz) はログイン不要でダウンロードできます。[v0.0.7 タグ](https://github.com/akrym1582/WasmLinuxContainers/tree/v0.0.7) をチェックアウトし、[ビルド手順](https://github.com/akrym1582/WasmLinuxContainers/releases/tag/v0.0.7) に従って拡張機能と同梱物をビルドしてください。

### vscode.dev での開発（試験提供）

WebAssembly JSPI と Web Locks に対応した Chromium 系ブラウザで、拡張機能ホストの埋め込みストレージを許可します。信頼するワークスペースで **Open Debian Folder** を実行し、エクスプローラーで `/home/user/workspace` を編集します。端末は **Start Linux** で開きます。タブを閉じる前にファイルを保存し、**Stop** を実行してください。同じプロファイルとオリジンで開き直すと OPFS のファイルを利用できます。サイトデータの消去でファイルも失われる場合があります。

- Git はローカルで使えます。**Import Public GitHub Snapshot** で基点を作り、コミットした差分を確認してから **Publish Committed Snapshot Changes** を実行します。元のブランチ SHA を照合します。認証を伴う更新は未検証で、通常の Git コマンドによるリモート操作はできません。
- 信頼するプロジェクトで **Restore Guest npm Dependencies** を実行すると、固定した ARM64 ツールとロックファイルの依存を取得します。**Run Guest Vite** と **Preview Guest Port** に同じポートを指定します。対応する React プロジェクトではホット更新を利用できます。
- **Manage Guest Compose Project** は内部ネットワークのみの構成に対応します。指定の ARM64 プラグインと、ハッシュを別途確認した信頼できる Linux ARM64 イメージアーカイブが必要です。Docker データは一時的です。**Debian 停止前に backup で SQL を保存し、内容を確認してください。** 再起動後はプラグインとイメージを再投入し、サービス起動後に空の PostgreSQL データベースへ信頼済み SQL を restore します。

ゲストはホストのファイルシステムや一般の LAN・SSH・TCP 通信を利用できません。既定で外部リレーはなく、Dev Containers の全機能には対応していません。[操作手順と制限](docs/usage.md#vscodedev-でプロジェクトを扱う)と[サイドロードでの検証](docs/verification.md#web-development-checks)を参照してください。Marketplace からの v0.0.5 の新規インストールと v0.0.4 からの更新で、再起動後もファイルが残ることを確認しました。v0.0.6 でも Marketplace からの新規インストール後、Chromium を開き直してファイルの保持を確認しました。

### デスクトップ版の準備

**v0.0.7 の Windows 起動診断** — VS Code 内蔵 Node.js で通常の **Start Linux** が異常終了したら、**Wasm Linux Containers: Show Log** を開き、終了コードの直前の行を確認してください。Debian の取得、キャッシュへの書き込み、フォルダー共有など、失敗した処理を判別できる場合があります。診断に標準エラーの原文や端末の会話は転記しません。共有する場合は診断行と終了コードだけにしてください。報告された Windows の起動失敗は原因未特定で、今回の変更は診断の追加のみです。

v0.0.6 では Windows で VS Code 内蔵 Node.js を使うと端末が空白になる問題を修正しました。デスクトップの起動コマンド4種とも既定で内蔵 Node.js を使います。Windows Server 2025 x64（VS Code 1.151.0、Node.js 24.22.3）で通常の **Start Linux** による Debian の対話操作、共有ファイルの読み取り、再起動を確認しました。Windows 11 での修正確認と Windows での Docker・Dev Container 起動は未検証です。Linux では両方のコンテナ起動試験が CI で成功しました。[検証記録](docs/verification.md#desktop-v006)を参照してください。

信頼できるローカルフォルダーを開き、コマンドパレットから次のどちらかを選びます。

デスクトップで Linux を起動する手順は Windows 11 x64 と Linux x64 が対象です。ブラウザワークスペースには[対応 Chromium ブラウザ](web/README.md#static-hosting-and-limits)も必要です。利用する PC に Node.js を入れたり、Vite を別で起動したりする必要はありません。

## 作業する場所を選ぶ

- **自分のプロジェクトを使う → デスクトップ版 VS Code で Start Linux。** 開いているフォルダーが Debian から `/work` に見えます。ソースは VS Code で編集し、Linux のコマンドは統合ターミナルで実行します。既定では Debian 側から読み取り専用です。Debian のツールからファイルを書き換えるなら **Start Linux (Choose Options)** で書き込みを許可します。その場合、`/work` への変更は PC の元ファイルに反映されます。
- **ブラウザに独立した作業環境を開く → Wasm Linux Containers: Open Browser Workspace。** `http://127.0.0.1:41724/` に専用エディター・Debian ターミナル・プレビューが開きます。**Start Debian** を押すと、そのタブの中で Linux が動きます。起動しても VS Code のフォルダーはコピーされません。

### ブラウザでできること・制限

ブラウザの Debian ターミナルで、同梱の Git を使って自分のリポジトリを取得できます。サンプル、ゲスト用 Node.js、npm 依存は同梱していません。PC のフォルダーもブラウザ側へコピーしません。

- **保存：** **Save file** で保存し、終わるときは **Stop Debian**。同じブラウザプロファイルで同じ URL を開けば、続きから作業できます。VS Code や `/work` とは同期しません。ポート番号やプロファイルを変えると保存先も別になります。サイトデータを消すとファイルが失われるため、大事なファイルは別の場所にもコピーしてください。
- **編集：** 専用エディターで開けるのは、1ファイルあたり512 KiBまでの UTF-8 ファイルです。それ以外は Debian のターミナルで扱います。普段の VS Code 拡張、補完、デバッガーを使いたいときはデスクトップ側で作業してください。
- **Web アプリ：** 自分の Web アプリは [Debian のポートを転送](web/README.md#open-a-running-guest-app-locally)して、この PC のブラウザで確認できます。HTTP と WebSocket が通り、Vite の保存時更新（HMR）も使えます。外部 URL は公開しません。
- **Debian から外への通信：** ローカル版では、通信中継を使って LAN のプライベート IPv4 にある API や DB、許可した公開サイトに、Debian のターミナルやプログラムから接続できます。たとえば LAN 上の `192.168.1.20:8080` には接続できますが、PC の `127.0.0.1` にしか待ち受けていないサービスには接続できません。これは Debian から外への通信で、PC から Debian に入るポート転送とは別です。[中継の詳細](web/README.md#optional-outbound-relay-for-local-development)
- **Docker：** [Debian 内に置いた自分のプロジェクトを、その設定で起動](web/README.md#start-a-dev-container-for-your-own-project)できます。ARM64 イメージを指定する設定に対応します。PC のフォルダー共有、Dockerfile・Compose、自動実行コマンドには対応していません。Docker イメージは再起動後に再取得します。
- **開く場所：** デスクトップ版 VS Code から外部ブラウザに開きます。外部ブラウザの開発画面と通信中継はデスクトップ版の機能です。拡張の開発・検証用に [VS Code なしでソースから起動](web/README.md#run-locally)する方法もあります。

## ブラウザで自分のプロジェクトを開発する

1. デスクトップ版 VS Code から **Wasm Linux Containers: Open Browser Workspace** を開きます。Dev Container を使うなら **Enable Dev Containers for this boot** を選んでから **Start Debian** を押します。
2. Debian ターミナルで `git clone <HTTPS のリポジトリ URL>` を実行します。[ARM64 イメージ方式の Dev Container](web/README.md#start-a-dev-container-for-your-own-project)なら、取得したフォルダー名を入れて **Start Project Dev Container** を押します。
3. プロジェクトの Dev Container を起動したら、**Workspace file** でファイルを選び、**Save file** で保存します。Dev Container を使わないプロジェクトはターミナルで編集します。ターミナルからアプリを起動し、**Forward guest port** → **Open forwarded app** で動作を確認できます。変更は Git でコミット・push します。

## ブラウザのネットワーク

ローカルでは通信中継が既定でオンです。npm、Docker Hub、GitHub と Azure Repos の主要 HTTPS ホストを許可します。オフラインで起動したい場合は、起動前にチェックを外してください。静的サイトとして配信する場合は中継がありません。[通信中継の詳細](web/README.md#optional-outbound-relay-for-local-development)

## デスクトップで同じ Dev Container と HTTP を試す

自分のプロジェクトを直接起動するなら、信頼できるフォルダーを開き、**Wasm Linux Containers: Start Linux with Dev Container** を実行します。ブラウザと同じく、ARM64 イメージを指定する `.devcontainer/devcontainer.json` に対応します。VS Code 拡張自体がコンテナ内で動くわけではありません。[デスクトップでの起動手順](docs/usage.md#自分のプロジェクトを-dev-container-で開く)

標準の Dev Containers 拡張を使う場合は、次の別手順です。

1. [Remote - SSH の手順](docs/usage.md#remote---ssh-経由で自分のプロジェクトを開く)でゲスト Docker に接続し、自分のプロジェクトを開いて Microsoft の **Dev Containers: Reopen in Container** を実行します。
2. コンテナの端末でプロジェクトの手順に沿ってアプリを起動します。VS Code の［ポート］ビューからアプリのポートを開き、実際の HTTP 画面を確認します。標準 Dev Containers CLI では確認済みですが、Remote - SSH と Reopen in Container の組み合わせは GUI 未検証です。
3. Dev Container を使わず、デスクトップ側の Debian で直接 HTTP サーバーを試す場合は、起動前に `"wasmLinuxContainers.forwards": ["18081:8080"]` を設定します。ゲストの 8080 でアプリを別途起動し、ホストのブラウザで `http://127.0.0.1:18081/` を開きます。

## デスクトップ VS Code 拡張

ローカルのフォルダーを VS Code で普段どおり編集し、そのまま Debian から `/work` として使いたい場合は、同じ VSIX のデスクトップ機能（Windows 11 x64 / Linux x64）を使います。

![利用イメージ。VS Code のコマンドパレットで Start Linux を選ぶと、統合ターミナルで Debian が起動。uname -m は aarch64 を返し、/work にローカルフォルダーが見える。](docs/media/start-linux.png)

_デスクトップ拡張の利用イメージ（手順を示す再現図です。実画面のスクリーンショットではありません）。_

### VS Code で Linux を起動する

1. **VSIX をインストール。** デスクトップ版 VS Code 1.96 以上の拡張機能ビューで「…」→「VSIX からのインストール」を選びます。VSIX の入手先は[インストール手順](#インストール)を参照してください。
2. **信頼できるローカルフォルダーを1つ開く。** `Ctrl+Shift+P` でコマンドパレットを開き、**Start Linux** を選びます。ブラウザ同梱版では検証済みの同梱 Debian イメージを使います。デスクトップ専用の通常ビルドでは初回に Debian をダウンロードします。Docker・Dev Container・起動オプション付きも含む全ての **Start Linux** コマンドの既定の起動には、JSPI が動作する VS Code 内蔵 Node.js 24.20 以上が必要です。確認に失敗した場合は VS Code を更新してください。ホスト用 Node.js の自動取得や旧キャッシュの利用は行いません。ゲストの Docker パッケージや Vite 用の Linux ARM64 版 Node.js は必要に応じて別途取得します。[Node.js の指定方法](docs/usage.md#nodejs-の指定)も参照してください。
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
- [`web/`](web)：外部ブラウザの開発画面、共通の Debian 実行環境、ローカル通信中継。Web 版ターミナルの入口は [`src/browser.ts`](src/browser.ts) です。

## 詳しい使い方と検証範囲

- [ブラウザワークスペースの詳細](web/README.md)：対応ブラウザ、保存、プレビュー、通信の制限。
- [デスクトップ拡張の利用ガイド](docs/usage.md)：CPU・メモリ、Vite/.NET のファイル監視、永続化、ポート転送、Remote - SSH と Dev Containers の試験手順。
- [検証記録](docs/verification.md)：Windows・Linux で確認した内容と未検証の項目。通常起動では言語サーバーとデバッガーはホスト側のままです。

- [配布チェックリスト](docs/distribution.md)：同梱 VSIX の公開状況と手順。

## ライセンス

本プロジェクトの自作コードは [MIT](LICENSE) です。同梱する第三者のソフトウェアは各自のライセンスに従います。[第三者の素材一覧](THIRD-PARTY-NOTICES.md)と[配布チェックリスト](docs/distribution.md)を参照してください。
