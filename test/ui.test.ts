import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { Application } from "../src/app.ts";
import { homePage } from "../src/ui/page.ts";
import { playbackUrl } from "../src/ui/urls.ts";

const clientScript = readFileSync(new URL("../.generated/client.js.txt", import.meta.url), "utf8");

test("URL generator preserves nested queries, Unicode and output size", () => {
  const source = "https://images.example.com/photo.png?a=1&name=画像#fragment";
  const url = new URL(playbackUrl("https://cast.example.com/", ` ${source} `, 960));
  assert.equal(url.origin, "https://cast.example.com");
  assert.equal(url.pathname, "/video.mp4");
  assert.equal(url.searchParams.get("url"), new URL(source).href.split("#")[0]);
  assert.equal(url.searchParams.get("size"), "960");
});

test("URL generator enforces the same source restrictions as playback", () => {
  for (const source of ["http://images.example.com/a.png", "https://127.0.0.1/a.png", "https://cast.example.com/a.png", "https://user:password@images.example.com/a.png"]) {
    assert.throws(() => playbackUrl("https://cast.example.com", source, 640), { status: 400 });
  }
  assert.throws(() => playbackUrl("https://cast.example.com", "https://images.example.com/a.png", 640, "other.example.com"), { status: 403 });
  assert.throws(() => playbackUrl("https://cast.example.com", "https://images.example.com/a.png", 1281), { status: 400 });
});

test("home page escapes host settings instead of treating them as markup", () => {
  const html = homePage('images.example.com"><script>alert(1)</script>');
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&quot;&gt;&lt;script&gt;/);
  assert.match(html, /<html lang="ja">/);
  assert.match(html, /href="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/bootstrap\/5\.3\.9\/css\/bootstrap\.min\.css" integrity="sha384-yEPZ7jP9S0QKiUQ0m3jjsO4ProIW7wvR9gXkI7JOGa2XVsw53Yke2bsdkBbjmmiX" crossorigin="anonymous"/);
  assert.match(html, /id="image-url"/); assert.match(html, /id="copy-url"/);
});

test("home and browser script use no upstream image fetch or encoding", async () => {
  const deps = { script: clientScript,
    /**
     * トップページの表示中に画像取得が発生した場合はテストを失敗させます。
     * @return なし
     */
    fetch() { throw new Error("Unexpected fetch"); },
  };
  const ctx = {
    /**
     * トップページの表示中に非同期処理が登録された場合はテストを失敗させます。
     * @param promise 登録された非同期処理
     * @return なし
     */
    waitUntil(promise) { throw new Error("Unexpected background work"); },
  };
  const app = new Application(deps);
  const page = await app.handle(new Request("https://cast.example.com/"), {}, ctx);
  assert.equal(page.status, 200); assert.match(page.headers.get("Content-Type"), /^text\/html/);
  assert.match(page.headers.get("Content-Security-Policy"), /script-src 'self'/);
  assert.match(page.headers.get("Content-Security-Policy"), /style-src 'unsafe-inline' https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/bootstrap\/5\.3\.9\/css\/bootstrap\.min\.css;/);
  assert.match(page.headers.get("Content-Security-Policy"), /img-src data:;/);
  assert.match(await page.text(), /再生URLを生成/);
  const script = await app.handle(new Request("https://cast.example.com/generator.js"), {}, ctx);
  assert.equal(await script.text(), clientScript);
  assert.match(script.headers.get("Content-Type"), /^application\/javascript/);
  const head = await app.handle(new Request("https://cast.example.com/", { method: "HEAD" }), {}, ctx);
  assert.equal(await head.text(), "");
});

class Element {
  value = "";
  hidden = false;
  href = "";
  textContent = "";
  dataset = {};
  listeners = new Map();
  focused = false;
  selected = false;
  /**
   * ブラウザー操作のテストに使うイベント処理を記録します。
   * @param name イベント名
   * @param listener イベント処理
   * @return なし
   */
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  /**
   * テスト用リンクからhref属性を削除します。
   * @param name 削除する属性名
   * @return なし
   */
  removeAttribute(name) { if (name === "href") this.href = ""; }
  /**
   * フォーカスが要求されたことを記録します。
   * @return なし
   */
  focus() { this.focused = true; }
  /**
   * 手動コピー用の選択が要求されたことを記録します。
   * @return なし
   */
  select() { this.selected = true; }
}

/**
 * 実際にビルドしたブラウザースクリプトをテスト用DOM上で実行します。
 * @param writeText クリップボードへの書き込み処理
 * @return テスト用DOMの要素一覧
 */
function browser(writeText) {
  const elements = new Map(["url-form", "image-url", "image-size", "result", "playback-url", "copy-url", "preview-link", "status"]
    .map((name) => [name, new Element()]));
  elements.get("image-size").value = "640";
  elements.get("result").hidden = true;
  runInNewContext(clientScript, {
    URL, URLSearchParams,
    document: {
      /**
       * セレクターに対応するテスト用の要素を返します。
       * @param selector 要素のIDセレクター
       * @return 対応するテスト用の要素
       */
      querySelector(selector) { return elements.get(selector.slice(1)) ?? null; },
    },
    window: { location: { origin: "https://cast.example.com" } },
    navigator: { clipboard: writeText ? { writeText } : undefined },
  });
  return elements;
}

test("compiled browser form generates, copies, previews and clears a playback URL", async () => {
  const copied = [];
  const elements = browser(async (text) => { copied.push(text); });
  elements.get("image-url").value = "https://images.example.com/a.png?x=1&y=2";
  elements.get("url-form").listeners.get("submit")(new Event("submit", { cancelable: true }));
  const result = elements.get("playback-url").value;
  assert.equal(new URL(result).pathname, "/video.mp4");
  assert.equal(elements.get("result").hidden, false);
  assert.equal(new URL(elements.get("preview-link").href).pathname, "/video.mp4");
  await elements.get("copy-url").listeners.get("click")();
  assert.deepEqual(copied, [result]);
  assert.equal(elements.get("copy-url").textContent, "コピーしました");
  elements.get("url-form").listeners.get("input")();
  assert.equal(elements.get("result").hidden, true);
  assert.equal(elements.get("playback-url").value, "");
});

test("compiled browser form reports rejected sources and supports manual copy", async () => {
  const elements = browser(undefined);
  elements.get("image-url").value = "https://127.0.0.1/a.png";
  elements.get("url-form").listeners.get("submit")(new Event("submit", { cancelable: true }));
  assert.equal(elements.get("result").hidden, true);
  assert.equal(elements.get("status").dataset.state, "error");
  elements.get("image-url").value = "https://images.example.com/a.png";
  elements.get("url-form").listeners.get("submit")(new Event("submit", { cancelable: true }));
  await elements.get("copy-url").listeners.get("click")();
  assert.equal(elements.get("playback-url").focused, true);
  assert.equal(elements.get("playback-url").selected, true);
  assert.match(elements.get("status").textContent, /手動でコピー/);
});
