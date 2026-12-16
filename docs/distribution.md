# 外部配布チェックリスト

**未確認。いまの VSIX はローカル検証用です。** CI でビルドできることと、外部へ再配布できることは別です。

- VSIX に含まれる依存とバイナリを、そのバージョン、起源、ライセンス、必要な表示とともに確認します。[unkernel の固定版の第三者表示](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/THIRD-PARTY.md) と [ライセンス](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/LICENSE) から始め、WASM 内の Linux、初期 RAM ディスク、データディスクのテンプレート、追加ランタイムを含めます。初回ダウンロードする Debian、Node.js と同梱物を区別してください。
- 拡張自身のライセンス、第三者表示、公開対象バイナリと対応するソースの版・入手経路・構築手順・提供方法をレビューします。外部配布が認められる状態になるまで、公開用に必要なファイルが揃ったとみなしません。
- 確認完了後のレビュー済み変更で `LICENSE`、`THIRD-PARTY-NOTICES.md`、`release/CORRESPONDING-SOURCE.md` と、これらの SHA-256 および本番依存の lock ダイジェストを記載した `release/redistribution.json` を追加します。記録形式と照合は [ゲートの実装](../scripts/release-gate.mjs) にあります。記録は確認結果を固定するためのものです。入力だけでは公開できません。初回公開前に実際の配布物と手順も確認してください。

## 公開せずにビルドを確認する

GitHub Actions の **Prepare or publish VS Code extension** を `main` で実行し、`publish_github` と `publish_marketplace` は両方オフ、`retry_tag` は空欄にします。標準版 VSIX のビルドと内容・チェックサムの確認だけを実行します。VSIX のアップロード、バージョンコミット、タグ作成、公開は行いません。ローカルでインストール用のファイルが必要な場合は `npm ci --ignore-scripts` → `npm run package` を実行してください。

公開を選んだ場合、対象コミット（再試行では対象タグ）に `release/redistribution.json` がない、または記録とファイルや実行時依存関係が一致しないと、ビルド前に停止します。レビューが完了していない場合は、記録を仮作成せずに上記のビルド確認を使ってください。

## 確認する VSIX の範囲

- 公開ワークフローが対象とするのは `npm run package` で作る**標準版**のみです。同じ拡張 ID を使う**ブラウザ同梱版**（`npm run package:browser`）と**オフライン版**（`npm run package:offline`）には別のバイナリやイメージが含まれるため、標準版のレビューを流用して配布しないでください。
- 標準版の確認では、実際の VSIX を展開し、収録物と本番依存を照合します。固定版 unkernel の第三者表示では、WASM 内の Linux 7.3 と unkernel のパッチ、および組み込みの Alpine BusyBox 1.37.0 が確認の出発点です。これらは配布条件の確認完了や対応ソースの提供を示すものではありません。
