# Wasm Linux Containers

**VS Code のターミナルで Debian を起動。WSL、Hyper-V、Docker Desktop は不要です。**

Windows 11 x64 / Linux x64 のデスクトップ版 VS Code で使える、非公式の試作拡張です。普段どおりホスト側でファイルを編集し、Debian 13 ARM64 のターミナルから同じフォルダーを `/work` として参照できます。

![利用イメージ。VS Code のコマンドパレットで Start Linux を選ぶと、統合ターミナルで Debian が起動。uname -m は aarch64 を返し、/work にローカルフォルダーが見える。](docs/media/start-linux.png)

_利用イメージ（手順を示す再現図です。実画面のスクリーンショットではありません）。_

## まずは Linux を起動する

1. **VSIX をインストール。** デスクトップ版 VS Code 1.96 以上の拡張機能ビューで「…」→「VSIX からのインストール」を選びます。VSIX が手元になければ、下の[ローカルビルド](#ローカルビルド)で作成できます。
2. **信頼できるローカルフォルダーを1つ開く。** `Ctrl+Shift+P` でコマンドパレットを開き、**Start Linux** を選びます。初回だけ専用 Node.js と Debian をダウンロードし、次回からはキャッシュを使います。システムへの Node.js のインストールは不要です。
3. **Debian が起動したら、ターミナルで確認。** `uname -m` は `aarch64` を返し、`ls /work` でホストと共有しているファイルが見えます。終了はゲスト側で `sudo poweroff`。ターミナルが閉じるまで待ってください。

既定は **`/work` が読み取り専用の一時ゲスト**です。ホスト側では普段どおり編集できます。ゲスト内だけの変更は終了すると残りません。

## 用途で選ぶ

- **Linux コマンドを試す：Start Linux**。読み取り専用・一時利用です。
- **ゲストから編集する／再起動後も状態を残す：Start Linux (Choose Options)**。読み書きと永続化は別々に選べます。
- **Debian 内で Docker を使う：Wasm Linux Containers: Start Linux with Docker**。初回はオンラインで Docker Engine を導入し、ワークスペースの永続ディスクを再利用します。[Docker の使い方](docs/usage.md#docker-を使う)
- **初回からネット接続なしで起動する：オフライン VSIX**。[手順](docs/usage.md#ローカル専用のオフライン-vsix)に沿って接続できるマシンで作り、対象 OS にインストールします。Docker と開発ツールは同梱しません。
- **ゲストの Web アプリをホストで開く：ポート転送**。[設定手順](docs/usage.md#ポート転送)に沿って、ホストの `127.0.0.1` から接続します。

## 実験的なブラウザ版

[ブラウザ版](web/README.md)はデスクトップ拡張とは別の試作です。エディタ、Debian ターミナル、HTML プレビューを1画面で使います。必要なファイルは静的配信し、Linux はブラウザ内で実行します。既存の VSIX や `vscode.dev` で動く拡張ではありません。

## ローカルビルド

ソースのビルドには Node.js 24.20 以上が必要です。リポジトリのルートで実行します。

```sh
npm ci --ignore-scripts
npm run package
```

生成した `.vsix` を使って上の手順でインストールします。**再配布条件の確認が済むまではローカル検証専用です。** GitHub Releases や Marketplace への公開手順は[配布チェックリスト](docs/distribution.md)をご覧ください。

## 詳しい使い方と検証範囲

- [利用ガイド](docs/usage.md)：CPU・メモリ、Vite/.NET のファイル監視、永続化、ポート転送、Remote - SSH と Dev Containers の試験手順。
- [検証記録](docs/verification.md)：Windows・Linux で確認した内容と未検証の項目。通常起動では言語サーバーとデバッガーはホスト側のままです。
