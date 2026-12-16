# 外部配布チェックリスト

**未確認。いまの VSIX はローカル検証用です。** CI でビルドできることと、外部へ再配布できることは別です。

- VSIX に含まれる依存とバイナリを、そのバージョン、起源、ライセンス、必要な表示とともに確認します。[unkernel の固定版の第三者表示](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/THIRD-PARTY.md) と [ライセンス](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/LICENSE) から始め、WASM 内の Linux、初期 RAM ディスク、データディスクのテンプレート、追加ランタイムを含めます。初回ダウンロードする Debian、Node.js と同梱物を区別してください。
- 拡張自身のライセンス、第三者表示、公開対象バイナリと対応するソースの版・入手経路・構築手順・提供方法をレビューします。外部配布が認められる状態になるまで、公開用に必要なファイルが揃ったとみなしません。
- 確認完了後のレビュー済み変更で `LICENSE`、`THIRD-PARTY-NOTICES.md`、`release/CORRESPONDING-SOURCE.md` と、これらの SHA-256 および本番依存の lock ダイジェストを記載した `release/redistribution.json` を追加します。記録形式と照合は [ゲートの実装](../scripts/release-gate.mjs) にあります。記録は確認結果を固定するためのものです。入力だけでは公開できません。初回公開前に実際の配布物と手順も確認してください。
