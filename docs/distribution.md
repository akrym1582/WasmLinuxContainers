# 単一 VSIX の公開手順

配布する VSIX は1本です。**Start Linux**（VS Code のターミナル）と **Open Browser Workspace**（外部ブラウザ）を含みます。公開先は **GitHub Releases** です。Visual Studio Marketplace には公開しません。

## 通常のリリース

1. `package.json` と `package-lock.json` のバージョンを上げ、通常の PR と CI を通して `main` にマージします。
2. **Actions → [Publish browser VSIX to GitHub Releases](https://github.com/akrym1582/WasmLinuxContainers/actions/workflows/publish-reviewed-browser-release.yml) → Run workflow** を開き、`main` を選んで実行します。タグ入力や追加の承認操作は不要です。
3. Action はそのコミットから VSIX を1回ビルドして検証します。同じ VSIX と Debian／その他の対応ソースの2本を下書きにそろえてから公開し、認証なしで3件をダウンロードできることを確認します。

既存タグを動かしたり、公開済みファイルを上書きしたりしません。同じタグ・コミット・ファイル内容の下書きだけは再実行で続行できます。

## 公開前の同梱物レビュー

React/Vite サンプルとゲスト用 Node.js/npm は同梱しません。CI 用のプロジェクトでは、プロジェクト自身のイメージと npm 依存を取得します。

**初回と、同梱する依存・ライセンス表示・ソース資料などが変わったとき**に確認します。通常のバージョン更新では確認済みの記録を再利用できます。Linux カーネル、Debian、Docker/Git、ブラウザ実行環境などの同梱物に必要なライセンス・著作権表示と、配布する実物に対応するソースと構築手順を確認してください。

0.0.2 の公開対象は React/Vite スターターを含まない単一 VSIX です。Debian、Docker、Git は保持し、対応ソースは [0.0.2 の同梱物レビュー](audit/release-0.0.2-review.md) を参照してください。記録に不足や変更がある場合、公開 Action はビルド・アップロード・タグ作成の前に止まります。[記録の作り方](audit/browser-release-design.md)、[Debian ソース監査](audit/debian-sources.md)、[その他のライセンス表示監査](audit/browser-linked-notices.md)を参照してください。

## 公開せずビルドだけ確認する

**Actions → Verify browser VSIX candidate** は単一 VSIX のビルドと検証だけを行います。タグ・リリースを作らず、ファイルもアップロードしません。手元にインストールするには [ローカルビルド手順](../web/README.md#package-the-browser-workspace-as-a-vsix)を使ってください。
