# 外部配布チェックリスト

**公開候補はブラウザワークスペース同梱版 VSIX の1本です。まだ公開できません。** 同じ拡張に **Start Linux** と **Open Browser Workspace** の両方が入ります。端末専用の標準ビルドやオフラインビルドはローカル検証専用で、配布候補ではありません。

## 公開せずにビルドを確認する

GitHub Actions の **Verify browser VSIX candidate** を実行すると、Linux のランナー上で `wasm-linux-containers-browser.vsix` を作り、両方の起動コマンドと必要な同梱物を確認します。実行に公開フラグやタグ指定はありません。結果と SHA-256 は実行の概要に表示します。ファイルはアップロードせず、バージョンコミット・タグ・GitHub Release・Marketplace 公開も作成しません。手元にインストールするには [ローカルビルド手順](../web/README.md#package-the-browser-workspace-as-a-vsix)を使ってください。

## 公開を再開する前に

- 実際の同梱版 VSIX を展開して、拡張自身、ルートと Web の本番依存、バンドルされたブラウザコード、unkernel のバイナリ、Debian イメージ、React/Vite スターター内の依存・ゲスト Node.js、Docker Engine と Git 素材の版・出所・ライセンス・必要な表示を確認します。固定版 unkernel の [第三者表示](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/THIRD-PARTY.md) と [ライセンス](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/LICENSE) は出発点です。
- Docker 用のアーカイブには [Debian パッケージの固定一覧](../web/probes/browser-docker/debs.lock)がありますが、[現行の作成処理](../web/probes/browser-docker/prepare-assets.sh)は実行ファイルやライブラリだけを詰め、元の Debian パッケージから実物の著作権・ライセンス表示を取り出し、ソースパッケージ名と版とともに `out/browser-web/devcontainer/notices/` に同梱します。元の表示が参照する Debian の共通ライセンス本文は別途確認が必要です。必要な通知の範囲と対応ソースの入手・構築・提供方法も確認してください。
- 端末専用版向けの旧 `release/redistribution.json` やルートの lockfile のハッシュだけでは、同梱版を承認できません。再開前にブラウザ版専用の配布記録とパッケージの照合を実装・レビューしてください。旧公開ワークフローの再実行や旧タグの流用はしないでください。
- 同梱する Docker と React の TAR は Linux 上で順序・時刻・所有者を正規化します。VSIX 内の資産と入力 lockfile の SHA-256 は `out/browser-provenance.json` で追跡します。これは配布の承認記録ではありません。再試行は、最初に検証したものと同一の VSIX を使用できるように設計・検証してください。外側の VSIX だけを正規化しても、内側のアーカイブが異なれば同一にはなりません。Marketplace のサイズ上限と実際の配布手順も公開前に確認してください。

## Debian の対応ソースを確認する

[Debian の対応ソース一覧と再生成手順](audit/debian-sources.md)では、固定イメージ、Docker Engine、Git に対応する Debian ソースの版・URL・SHA-256 を確認できます。Debian 外の同梱物はこの一覧の範囲外です。一覧の作成だけで公開承認とはなりません。

## 公開前に同一の成果物を検証する

**Verify reviewed browser release payload** は `main` でのみ、レビュー済みのブラウザ版専用記録 `release/browser-redistribution.json` がある場合に検証を進めます（記録は未作成）。その記録が指定するソースを取り出し、VSIX と Debian／その他の対応ソースの2アーカイブを再構築し、事前にレビューしたサイズ・SHA-256 と照合します。旧標準版の配布記録は使えません。このワークフローにアップロード、タグ作成、公開権限はありません。

[ブラウザ版の公開検証設計](audit/browser-release-design.md)に記録形式と残条件を説明しています。[unkernel のバイナリと対応ソースの監査](audit/unkernel-sources.md)も参照してください。

[React/Vite の Node/npm とネイティブ依存の監査](audit/react-native-sources.md)と[非 Debian のソース候補一覧](https://github.com/akrym1582/WasmLinuxContainers/blob/main/docs/audit/browser-source-inputs-draft.json)は公開レビューの候補資料です。候補一覧は公開用レコードと別形式であり、確認済みの配布承認には使えません。

## GitHub Releases への公開を実行する条件

**Publish reviewed browser VSIX to GitHub Releases** は、レビュー済みブラウザ版専用記録、対応ソース2本への固定ダウンロードリンク、必要な承認者ルールを設定した `browser-release` 環境と、実行者が指定する一致したバージョンタグがすべて揃うまで進みません。承認記録がない場合は公開・アップロード・タグ作成をしません。準備と書き込みは別ジョブです。承認は転送前の読み取り専用準備ジョブで1回だけ行い、書き込みジョブでも設定と成果物を再確認します。公開後は3つのダウンロード先を認証なしで確認します。Marketplace には公開しません。
