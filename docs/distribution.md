# 単一 VSIX の公開手順

配布する VSIX は1本です。**Start Linux**（VS Code のターミナル）と **Open Browser Workspace**（外部ブラウザ）を含みます。通常の公開先は **GitHub Releases** です。Marketplace への自動公開は行いません。

## 通常のリリース

1. `package.json` と `package-lock.json` のバージョンを上げ、通常の PR と CI を通して `main` にマージします。
2. **Actions → [Publish browser VSIX to GitHub Releases](https://github.com/akrym1582/WasmLinuxContainers/actions/workflows/publish-reviewed-browser-release.yml) → Run workflow** を開き、`main` を選んで実行します。タグ入力や追加の承認操作は不要です。
3. Action はそのコミットから VSIX を1回ビルドして検証します。同じ VSIX と Debian／その他の対応ソースの2本を下書きにそろえてから公開し、認証なしで3件をダウンロードできることを確認します。

既存タグを動かしたり、公開済みファイルを上書きしたりしません。同じタグ・コミット・ファイル内容の下書きだけは再実行で続行できます。

## 公開前の同梱物レビュー

React/Vite サンプルとゲスト用 Node.js/npm は同梱しません。CI 用のプロジェクトでは、プロジェクト自身のイメージと npm 依存を取得します。

**初回と、同梱する依存・ライセンス表示・ソース資料などが変わったとき**に確認します。通常のバージョン更新では確認済みの記録を再利用できます。Linux カーネル、Debian、Docker/Git、ブラウザ実行環境などの同梱物に必要なライセンス・著作権表示と、配布する実物に対応するソースと構築手順を確認してください。

0.0.2 の公開対象は React/Vite スターターを含まない単一 VSIX です。Debian、Docker、Git は保持し、対応ソースは [0.0.2 の同梱物レビュー](audit/release-0.0.2-review.md) を参照してください。記録に不足や変更がある場合、公開 Action はビルド・アップロード・タグ作成の前に止まります。[記録の作り方](audit/browser-release-design.md)、[Debian ソース監査](audit/debian-sources.md)、[その他のライセンス表示監査](audit/browser-linked-notices.md)を参照してください。

## Marketplace への公開（v0.0.5）

1. 上記の通常の手順で GitHub Releases に先に公開します。v0.0.5 では拡張機能と Web 版の各モジュールのソースを同じタグに残します。Debian の対応ソースは v0.0.4 と同一です。その他の対応ソースには Web 版のバンドルに含まれる Rolldown 1.5.0 のヘルパーのソースと npm パッケージを追加し、VSIX にライセンスと第三者の表示を収録します。
2. [v0.0.5 の公開ページ](https://github.com/akrym1582/WasmLinuxContainers/releases/tag/v0.0.5) で VSIX と対応ソース2本を確認します。タグは公開対象の `main` のコミットと一致する必要があります。
3. **Actions → Verify browser VSIX candidate → Run workflow** で本家の `main` と `publish-marketplace-v0.0.5` を選択します。`publish-extension.yml` は3件の内容を検証し、GitHub と同じ VSIX を再ビルドせず Trusted Publishing で公開します。公開後は [新規プロファイルでの確認](verification.md#check-a-published-marketplace-build) を行います。

## 公開せずビルドだけ確認する

**Actions → Verify browser VSIX candidate** の既定値 `verify` は単一 VSIX のビルドと検証だけを行います。タグ・リリースを作らず、ファイルもアップロードしません。手元にインストールするには [ローカルビルド手順](../web/README.md#package-the-browser-workspace-as-a-vsix)を使ってください。
