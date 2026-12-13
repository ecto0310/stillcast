import { BOOTSTRAP_INTEGRITY, BOOTSTRAP_URL } from "../settings.ts";

/**
 * 設定値をHTML本文や属性へ安全に埋め込める文字列にします。
 * @param value 埋め込む文字列
 * @return 特殊文字をエスケープした文字列
 */
function escape(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("'", "&#39;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * Bootstrapの標準フォームを使用したURL生成画面を作成します。
 * @param allowlist 利用できる画像ホストの一覧
 * @return トップページのHTML
 */
export function homePage(allowlist = ""): string {
  const hosts = escape(allowlist);
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="description" content="画像URLから、VRChatの動画プレイヤーで再生するMP4 URLを生成します。">
  <title>stillcast</title>
  <link rel="stylesheet" href="${BOOTSTRAP_URL}" integrity="${BOOTSTRAP_INTEGRITY}" crossorigin="anonymous">
  <style>main.container{max-width:640px}.status:empty{display:none}.status[data-state=error]{color:var(--bs-danger-text-emphasis)}</style>
  <script src="/generator.js" defer></script>
</head>
<body>
<main class="container my-5">
  <h1 class="h3 mb-3">stillcast</h1>
  <p class="text-body-secondary mb-4">画像URLから、VRCの動画プレイヤー用のMP4 URLを生成します。</p>
  <form id="url-form" data-allowed-hosts="${hosts}">
    <label class="form-label" for="image-url">画像のURL</label>
    <input class="form-control" id="image-url" name="url" type="url" placeholder="https://example.com/image.png" required autocomplete="off" spellcheck="false" aria-describedby="image-help">
    <p id="image-help" class="form-text mb-4">HTTPSのPNG・JPEG・静止WebPに対応しています。最大16 MiB・900万画素。</p>
    <div class="row g-3 align-items-end">
      <div class="col-sm">
        <label class="form-label" for="image-size">表示サイズ（長辺）</label>
        <select class="form-select" id="image-size" name="size"><option value="320">320 px</option><option value="640" selected>640 px（標準）</option><option value="960">960 px</option><option value="1280">1280 px</option></select>
      </div>
      <div class="col-sm-auto"><button class="btn btn-primary w-100" type="submit">再生URLを生成</button></div>
    </div>
  </form>
  <section id="result" class="mt-4" aria-label="生成した再生URL" hidden>
    <label class="form-label" for="playback-url">VRC用の再生URL</label>
    <textarea class="form-control font-monospace" id="playback-url" rows="3" readonly spellcheck="false"></textarea>
    <div class="d-flex align-items-center gap-3 mt-3"><button class="btn btn-outline-secondary" id="copy-url" type="button">コピー</button><a id="preview-link" target="_blank" rel="noopener noreferrer">動画を開く</a></div>
  </section>
  <p id="status" class="status small mb-0 mt-3" role="status" aria-live="polite"></p>
  <noscript class="d-block text-danger mt-3">URLを生成するにはJavaScriptを有効にしてください。</noscript>
  <aside class="border-top pt-3 mt-4 small text-body-secondary">
    <p class="mb-2">動画は6秒です。表示を続ける場合は、プレイヤー側でループを有効にしてください。</p>
    <p class="mb-0">「Allow Untrusted URLs」を有効にする必要があります。</p>
    ${hosts ? `<p class="text-break mt-2 mb-0">利用できる画像ホスト：<code>${hosts}</code></p>` : ""}
  </aside>
</main>
</body>
</html>`;
}
