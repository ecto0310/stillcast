# stillcast

HTTPSの画像URLを、VRCの動画プレイヤーで再生する6秒・1fps・音声なしのMP4へ変換するCloudflare Workerです。

## 実行

miseで実行環境を用意します。

```sh
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm run dev
```

`http://localhost:8787/` で画像URLとサイズを入力し、生成したURLをプレイヤーへ貼り付けます。継続表示にはプレイヤー側のループ設定を使います。

PNG（非インターレース、8-bit以下）・JPEG・静止WebPに対応します。入力は最大16 MiB・900万画素、出力の長辺は既定640px、16〜1280pxです。JPEGには80 MiBのデコード用メモリ予算も適用します。

デプロイは `pnpm run deploy`。Workers Buildsはビルド `pnpm run build`、デプロイ `pnpm exec wrangler deploy`、ルート `/` を指定します。`.node-version` はWorkers BuildsのNode選択用です。

VRCではMP4対応プレイヤーと「Allow Untrusted URLs」が必要です。Public系ではワールド側の許可ドメイン設定も必要な場合があります。CPU制限に達する場合はWorkers Paidを利用します。取得先は `wrangler.jsonc` の `ALLOWED_IMAGE_HOSTS` で制限できます。変換結果は1時間キャッシュします。

## 開発

```sh
mise exec -- pnpm run check
mise exec -- pnpm test
mise exec -- pnpm run build
```

通常テストにはWebPのWasmデコード検証も含まれます。FFmpeg／ffprobeがあれば `pnpm run test:media` で動画を検証できます。`pnpm run benchmark` で4K入力からの変換時間を確認できます。

同じWorkerインスタンスで画像を変換中の場合、未キャッシュの変換要求には `503` と `Retry-After: 1` を返します。キャッシュ済みの動画は変換中でも取得できます。

## リリース

`package.json` のバージョンと同じ版の `vX.Y.Z` タグをpushします。検証後、GitHub Releaseへデプロイ用WorkerパッケージとSHA256を公開します。

ローカルでのタグ照合は `TAG=v0.1.0 pnpm run release:check`。`pnpm run build` 後、`TAG=v0.1.0 pnpm run release:package` で配布用ファイルを `release/stage/` へ作成できます。
