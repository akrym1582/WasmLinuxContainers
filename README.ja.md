# Wasm Linux Containers

**[English README](README.md)**

WebAssembly で Debian 13 ARM64 を起動します。WSL、Hyper-V、Docker Desktop を追加せずに、VS Code で Linux の端末を使えます。

## 最初の操作

コマンドパレットで **Wasm Linux Containers: Open in Debian** を実行します。

開発版では、ほかの起動方法をステータスバーの **Debian → 起動オプション…** にまとめました。表示前はコマンドパレットで **Debian Launch Options** を検索してください。メニューを開くだけでは起動しません。従来のショートカットも使えます。公開版 v0.0.10 では従来の起動コマンドが直接表示され、読み取り専用が先に表示されます。

- **デスクトップ**では信頼できるローカルフォルダーを 1 つ開きます。初回にパスを確認します。主ボタンの **読み書きで開く** を選ぶと、Debian から PC の元ファイルを変更・削除できます。書き込みを防ぐには **読み取り専用で開く** を選びます。キャンセルまたは Esc では起動せず、選択も保存しません。起動後は統合端末で `cd /work` を実行します。権限を変えるときは `sudo poweroff` で **Stopped** になるまで待って **Forget Debian Folder Permission** を実行します。ゲストは一時利用です。PC の共有ファイルと権限の選択は残りますが、ゲストの `/work` 以外の変更は消え、ツールは再インストールが必要です。環境を保存するには、インストール前に **起動オプション → Choose Options** で永続化を選びます。**Open in Debian** は既存の永続ディスクを使いません。
- **[vscode.dev](https://vscode.dev/)** では Chromium を使います。Explorer と端末はブラウザー内の `~/workspace` を共有します。PC のフォルダーは共有もコピーもしません。タブを閉じる前に保存して **Stop** を選び、サイトデータの消去前にバックアップしてください。
- **再開**は同じフォルダー、または同じブラウザープロファイルとオリジンで **Open in Debian** を実行します。起動済みならその端末に戻ります。ステータスバーの **Debian** から再接続・停止・ログ表示を選べます。デスクトップの **Terminal started** は端末プロセスとの接続を示します。プロンプトを待って入力してください。対応する Dev Container は停止後に**Debian → 起動オプション → Start Linux with Dev Container** を選びます。外部ブラウザーを使う場合は従来の **Open Browser Workspace** も利用できます。
- **.NET 10** を使う場合は、**Manage Guest .NET** があるビルドで [C# の手順](#browser-members)に進みます。

**永続ゲストを使う場合**、ウィンドウを閉じる・再読み込みする前にデスクトップの Debian 端末で `sudo poweroff` を実行し、**Stopped** を待ってください。VS Code は確認なしで終了することがあります。ロックが残ったら使用中のゲストを停止します。所有者が不明ならロックを残して **Debian Launch Options → 一時利用・読み取り専用** を選びます。全ウィンドウと該当プロセスの終了を確認して `data.img` をバックアップした場合に限り、表示された場所の空の `active.lock` ディレクトリだけを手動で取り除いてください。ディスクイメージは削除しません。

| 起点                                     | 対応状況         | 作業する場所                                                                     |
| ---------------------------------------- | ---------------- | -------------------------------------------------------------------------------- |
| デスクトップ版 VS Code                   | VSIX に同梱      | ローカルフォルダーを VS Code で編集し、統合ターミナルで Debian を使います。      |
| デスクトップ版 VS Code から開く Chromium | 同じ VSIX に同梱 | 別タブのエディター、ターミナル、保存領域を使います。                             |
| `vscode.dev`                             | 試験提供         | エクスプローラーでゲストのファイルを編集し、統合ターミナルで Debian を使います。 |

## インストール

デスクトップ版 VS Code 1.96 以上または [vscode.dev](https://vscode.dev/) の Marketplace から **Wasm Linux Containers**（`ymknr1582.wasm-linux-containers`）をインストールします。手動の場合は [v0.0.10 の VSIX](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.10/wasm-linux-containers-browser-0.0.10.vsix) をダウンロードし、「拡張機能」→「…」→「VSIX からのインストール」で選択します。

**v0.0.10 の対応ソース** — [Debian・Git・Docker のソース](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.10/wasm-linux-containers-debian-sources-0.0.10.tar.gz) と [カーネル・ランタイムなどのソース](https://github.com/akrym1582/WasmLinuxContainers/releases/download/v0.0.10/wasm-linux-containers-other-sources-0.0.10.tar.gz) はログイン不要でダウンロードできます。[v0.0.10 タグ](https://github.com/akrym1582/WasmLinuxContainers/tree/v0.0.10) をチェックアウトし、[ビルド手順](https://github.com/akrym1582/WasmLinuxContainers/releases/tag/v0.0.10) に従って拡張機能と同梱物をビルドしてください。

### vscode.dev での開発（試験提供）

WebAssembly JSPI と Web Locks に対応した Chromium 系ブラウザで、拡張機能ホストの埋め込みストレージを許可します。信頼するワークスペースで **Open in Debian** を実行し、エクスプローラーで `/home/user/workspace` を編集します。端末だけを使う場合は **Debian Launch Options → 端末のみ** を選びます。従来の **Open Debian Folder** も同じメニューにあります。タブを閉じる前にファイルを保存し、**Stop** を実行してください。同じプロファイルとオリジンで開き直すと OPFS のファイルを利用できます。サイトデータの消去でファイルも失われる場合があります。

- Git はローカルで使えます。**Import Public GitHub Snapshot** で基点を作り、コミットした差分を確認してから **Publish Committed Snapshot Changes** を実行します。元のブランチ SHA を照合します。認証を伴う更新は未検証で、通常の Git コマンドによるリモート操作はできません。
- 信頼するプロジェクトで **Restore Guest npm Dependencies** を実行すると、固定した ARM64 ツールとロックファイルの依存を取得します。**Run Guest Vite** と **Preview Guest Port** に同じポートを指定します。対応する React プロジェクトではホット更新を利用できます。
- **Manage Guest Compose Project** は内部ネットワークのみの構成に対応します。指定の ARM64 プラグインと、ハッシュを別途確認した信頼できる Linux ARM64 イメージアーカイブが必要です。Docker データは一時的です。**Debian 停止前に backup で SQL を保存し、内容を確認してください。** 再起動後はプラグインとイメージを再投入し、サービス起動後に空の PostgreSQL データベースへ信頼済み SQL を restore します。

ゲストはホストのファイルシステムや一般の LAN・SSH・TCP 通信を利用できません。既定で外部リレーはなく、Dev Containers の全機能には対応していません。[操作手順と制限](docs/usage.md#vscodedev-でプロジェクトを扱う)と[サイドロードでの検証](docs/verification.md#web-development-checks)を参照してください。Marketplace からの v0.0.5 の新規インストールと v0.0.4 からの更新で、再起動後もファイルが残ることを確認しました。v0.0.6 と v0.0.7 でも Marketplace からの新規インストール後、Chromium を開き直してファイルの保持を確認しました。

### デスクトップ版の準備

**v0.0.10 の同梱 Debian** — デスクトップ版とブラウザ版は、VSIX に1つだけ含まれる同じ読み取り専用 Debian イメージを使います。デスクトップの起動コマンドは既定で VS Code 内蔵 Node.js を使い、イメージのサイズと SHA-256 をローカルで検証します。外部のディストリビューション一覧の取得や Debian の別途ダウンロードは不要です。イメージが見つからない場合や破損している場合は、既存のディスクやキャッシュを消さずに拡張機能を再インストールしてください。

デスクトップの書き込み用ディスクとブラウザの OPFS は別々です。ブラウザは拡張機能のファイルを取得します。Docker イメージやプロジェクトの依存関係の取得にはネットワークが必要な場合があります。Windows で **Start Linux** が失敗したら **Wasm Linux Containers: Show Log** を開き、診断行と終了コードだけを共有してください。Windows Server 2025 x64 で通常起動を確認しました。報告のあった Windows 11 環境と Windows での Docker・Dev Container 起動は未検証です。[検証記録](docs/verification.md#desktop-v008)を参照してください。

信頼できるローカルフォルダーを開き、コマンドパレットから次のどちらかを選びます。

デスクトップで Linux を起動する手順は Windows 11 x64 と Linux x64 が対象です。ブラウザワークスペースには[対応 Chromium ブラウザ](web/README.md#static-hosting-and-limits)も必要です。利用する PC に Node.js を入れたり、Vite を別で起動したりする必要はありません。

## 作業する場所を選ぶ

- **自分のプロジェクトを使う → デスクトップ版 VS Code で Open in Debian。** 共有するフォルダーと権限を確認し、VS Code で編集しながら統合端末の `/work` で実行します。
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

<a id="browser-members"></a>

## vscode.dev での C# 編集とデバッグ（試験提供）

1. **Open in Debian** で作業領域を開き、**Import Public GitHub Snapshot** などで手元の C# や ASP.NET Core のプロジェクトと参照先を取り込みます。MSBuild はゲスト内でコードを実行できるため、信頼できるプロジェクトだけを許可します。
2. **Manage Guest .NET** → **info** で確認し、必要なら ICU と Linux ARM64 用 .NET 10 SDK を取り込みます。**Select project** でアプリの `.csproj` と `net10.0` を選び、依存先を含む NuGet パッケージを準備して **restore** します。[ツールの版と準備手順](docs/usage.md#guest-dotnet)も参照してください。
3. **Browser C# members (experimental)** を実行し、準備完了後に型や変数の後ろにドットを入力して Ctrl+Space を押します。この拡張の候補には **WLC Roslyn** と表示されます。該当するメンバーがなくても、VS Code が他の候補を表示することがあります。Debian が解決した参照とソース、エディターの未保存の C# 変更を使い、ブラウザーの Worker がメンバーを検索します。vscode.dev での一例では、依存関係を復元した状態でも Debian での初回準備と転送に約 3 分半かかりました。Worker の起動・参照読込後、最初の検索にはさらに約 1.6 秒かかりました。プロジェクト設定や依存関係を変えたとき、端末から変更したときは再実行してください。**Stop C#** で中止できます。
4. 定義移動と診断には **Import LS** と **Start C#** でゲストの言語サーバーに切り替えます。初回応答には数十分かかる場合があります。デバッグは **Import DBG** 後、実行プロジェクトを選び、すべて保存してブレークポイントを置きます。Debian の C# ファイルで F5 を押し、**Build and debug** でビルドし直してゲスト内で実行します。

ブラウザー補完はアナライザーやソースジェネレーターを実行しません。生成されたメンバーは候補に出ない場合があります。[制限と更新方法](docs/usage.md#browser-members)と[計測結果](docs/verification.md#browser-members)を確認してください。

## ブラウザのネットワーク

ローカルでは通信中継が既定でオンです。npm、Docker Hub、GitHub と Azure Repos の主要 HTTPS ホストを許可します。オフラインで起動したい場合は、起動前にチェックを外してください。静的サイトとして配信する場合は中継がありません。[通信中継の詳細](web/README.md#optional-outbound-relay-for-local-development)

## デスクトップで同じ Dev Container と HTTP を試す

自分のプロジェクトを直接起動するなら、信頼できるフォルダーを開き、**Debian Launch Options → Start Linux with Dev Container** を実行します。ブラウザと同じく、ARM64 イメージを指定する `.devcontainer/devcontainer.json` に対応します。VS Code 拡張自体がコンテナ内で動くわけではありません。[デスクトップでの起動手順](docs/usage.md#自分のプロジェクトを-dev-container-で開く)

標準の Dev Containers 拡張を使う場合は、次の別手順です。

1. [Remote - SSH の手順](docs/usage.md#remote---ssh-経由で自分のプロジェクトを開く)でゲスト Docker に接続し、自分のプロジェクトを開いて Microsoft の **Dev Containers: Reopen in Container** を実行します。
2. コンテナの端末でプロジェクトの手順に沿ってアプリを起動します。VS Code の［ポート］ビューからアプリのポートを開き、実際の HTTP 画面を確認します。標準 Dev Containers CLI では確認済みですが、Remote - SSH と Reopen in Container の組み合わせは GUI 未検証です。
3. Dev Container を使わず、デスクトップ側の Debian で直接 HTTP サーバーを試す場合は、起動前に `"wasmLinuxContainers.forwards": ["18081:8080"]` を設定します。ゲストの 8080 でアプリを別途起動し、ホストのブラウザで `http://127.0.0.1:18081/` を開きます。

## デスクトップ VS Code 拡張

ローカルのフォルダーを VS Code で普段どおり編集し、そのまま Debian から `/work` として使いたい場合は、同じ VSIX のデスクトップ機能（Windows 11 x64 / Linux x64）を使います。

![利用イメージ。従来の VS Code のコマンドパレットで Start Linux を選ぶと、統合ターミナルで Debian が起動。uname -m は aarch64 を返し、/work にローカルフォルダーが見える。](docs/media/start-linux.png)

_デスクトップ拡張の利用イメージ（手順を示す再現図です。実画面のスクリーンショットではありません）。_

### VS Code で Linux を起動する

1. **VSIX をインストール。** デスクトップ版 VS Code 1.96 以上の拡張機能ビューで「…」→「VSIX からのインストール」を選びます。VSIX の入手先は[インストール手順](#インストール)を参照してください。
2. **信頼できるローカルフォルダーを1つ開く。** `Ctrl+Shift+P` でコマンドパレットを開き、**Open in Debian** を選びます。ブラウザ同梱版では検証済みの同梱 Debian イメージを使います。デスクトップ専用の通常ビルドでは初回に Debian をダウンロードします。Docker・Dev Container・起動オプション付きも含む全ての **Start Linux** コマンドの既定の起動には、JSPI が動作する VS Code 内蔵 Node.js 24.20 以上が必要です。確認に失敗した場合は VS Code を更新してください。ホスト用 Node.js の自動取得や旧キャッシュの利用は行いません。ゲストの Docker パッケージや Vite 用の Linux ARM64 版 Node.js は必要に応じて別途取得します。[Node.js の指定方法](docs/usage.md#nodejs-の指定)も参照してください。
3. **Debian が起動したら、ターミナルで確認。** `uname -m` は `aarch64` を返し、`ls /work` でホストと共有しているファイルが見えます。終了はゲスト側で `sudo poweroff`。ターミナルが閉じるまで待ってください。

**Open in Debian** は一時ゲストで、`/work` の権限はフォルダーごとに選びます。ホスト側では普段どおり編集できます。ゲスト内だけの変更は終了すると残りません。

### 用途で選ぶ

起動方法を変えるには停止してから **Debian Launch Options** を開きます。

- **Linux コマンドを試す：Start Linux**。保存済みの書き込み許可を使わず、読み取り専用・一時利用で開きます。
- **ゲストから編集する／再起動後も状態を残す：Start Linux (Choose Options)**。読み書きと永続化は別々に選べます。
- **Debian 内で Docker を使う：Start Linux with Docker**。初回はオンラインで Docker Engine を導入し、ワークスペースの永続ディスクを再利用します。[Docker の使い方](docs/usage.md#docker-を使う)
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
