# PR 0 / PR 1 検証記録

## Linux での実測

Node 24.22.3、JSPI 有効、unkernel 0.3.0-261211-8c60aa6。npm run probe を使用。初回はイメージ取得を含みます。時間はプロセス起動から終了までで、入力待ち10秒を含みます。メモリ設定 2048 MiB は消費量ではありません。

| 試験                         |     秒 | data.img 割当バイト | 出力                                                   |
| ---------------------------- | -----: | ------------------: | ------------------------------------------------------ |
| 初回                         | 13.669 |             2605056 | aarch64 / VERSION_ID="13" / 600 1000 1000 / PASS-first |
| 同じディスク                 | 11.036 |             2682880 | Read-only file system / PASS-restart                   |
| キャッシュあり・新規ディスク | 11.290 |             2605056 | PASS-first                                             |
| その再起動                   | 10.972 |             2682880 | PASS-restart                                           |

すべて終了コード 0。初回と再起動で kw-shutdown の clean 表示を確認。空白・日本語のパス、CRLF のバイト列、ホストとの双方向共有、rename、削除、ホームのマーカー、再起動時の書込拒否を検査。別の新規ディスクではマーカーなし。試験用一時ディレクトリは自動削除しません。

node scripts/tcp.mts は --distro none の nc で 127.0.0.1:18081 → 8080 の guest-ok と改行を照合し終了コード 0。Debian では nc が見つからず、Debian 内 HTTP は未確認。

npm test は strict コンパイルと Node 標準テスト15件。起動引数、ポート検証とループバック競合、Node.js の検出、信頼・ローカル制限、起動中の再実行拒否、ディスクの同時予約・分離・再オープンを確認。VS Code 本体での端末操作、別窓・復元、Windows 実機は未検証。永続化は実験扱い。終了コードだけでは正常なアンマウントの証明にならないため、必ず sudo poweroff を使用。実機で排他や終了検知に問題があれば永続化を保留し SDK プロセス方式を検討する。

## Windows 11 x64 での再現

README の npm 手順を使用。18081 を空け、ディスクの空きとタスクマネージャーで node.exe のピークメモリを記録する。--manual は2回起動する。各回に表示される sh コマンドを実行し PASS-first / PASS-restart を目視確認。sleep 30 を Ctrl+C で中断し、端末の幅を変えて stty size を再確認、sudo poweroff で終了する。VSIX でも別の信頼済みフォルダーを使い、同一フォルダーでの二重起動拒否と別フォルダーでのホーム分離を確認する。

## 失敗の切り分け

- npm 取得と GitHub Release は別経路。ここでは初回 fetch failed。環境で承認されたプロキシと CA を NODE_USE_ENV_PROXY=1、NODE_USE_SYSTEM_CA=1 で利用し解消。TLS 検証は有効。必要に応じて VS Code 起動前に設定する。
- EADDRINUSE はホスト側の競合。入力待ち不足で PASS が出ない場合は手動試験。タイムアウトは未判定。ディスクを初期化しない。
- Docker は未実施。計画書の既報は apt の EAI_AGAIN。ゲスト DNS、プロキシ、CA、apt、レジストリを個別に確認し、承認済み取得先がなければ停止する。

## 任意の Docker 試験

信頼できるイメージ専用。ゲストで初回インストールと通信に同意する場合のみ実施。永続化と 18081:8080 の転送を選び、空き容量を確認。各行の成功後だけ次へ進む。

```sh
df -h
docker version
docker pull busybox
docker run --rm busybox echo docker-ok
docker pull nginx:alpine
docker run --rm -p 8080:80 nginx:alpine
```

Server 欄、pull、docker-ok、nginx の起動を別々に記録。ホストの別端末で curl.exe http://127.0.0.1:18081/ （Linux は curl）により応答を確認。Ctrl+C で停止。Docker API は公開しない。Compose、Buildx、Dev Containers は検証対象外。

## VSIX 展開試験

Linux で 0.0.1 の VSIX（33ファイル）を一時領域に展開。out の4本、CLI、unkernel.wasm を確認。展開先の CLI でキャッシュ済み Debian を一時利用、読み取り専用共有で起動し、uname -m → aarch64、sudo poweroff → halt (code 0)。この試験の子プロセス最大 RSS は 255524 KiB。Docker や開発ツール利用時の必要量は未測定。
