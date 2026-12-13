import { test } from "node:test";
import assert from "node:assert/strict";
import { Application, type Services } from "../src/app.ts";
import { fixture, MemoryStore } from "./helpers.ts";

const source = "https://images.example.com/a.png?token=a&name=画像";
const endpoint = `https://cast.example.com/video.mp4?${new URLSearchParams({ url: source })}`;

/**
 * HTTP処理の依存とバックグラウンド処理をテスト用に構成します。
 * @return アプリケーション・キャッシュ・実行関数・呼び出し回数
 */
function harness() {
  const counts = { fetch: 0 }, pending: Promise<unknown>[] = [], store = new MemoryStore();
  const services: Services = {
    script: "console.log('generator');",
    /**
     * 固定PNGを返して取得回数を記録します。
     * @return テスト用PNGのHTTPレスポンス
     */
    async fetch() { counts.fetch++; return new Response(fixture("rgba.png")); },
  };
  const app = new Application(services), context = {
    /**
     * キャッシュ保存処理を記録します。
     * @param work 保存完了を待つ処理
     * @return なし
     */
    waitUntil(work: Promise<unknown>) { pending.push(work); },
  };
  /**
   * テスト用リクエストをアプリケーションへ送ります。
   * @param url リクエスト先
   * @param init メソッドやヘッダー
   * @param env 環境変数
   * @return HTTPレスポンス
   */
  function run(url = endpoint, init: RequestInit = {}, env = {}) { return app.handle(new Request(url, init), env, context, store); }
  /**
   * 登録されたキャッシュ保存を完了させます。
   * @return 非同期保存処理の完了
   */
  async function flush() { await Promise.all(pending); }
  return { app, run, flush, store, counts, services };
}

test("MP4 caching uses source and size and recovers after eviction", async () => {
  const h = harness(), first = await h.run();
  assert.equal(first.status, 200); assert.equal(first.headers.get("Content-Type"), "video/mp4");
  assert.equal(first.headers.get("Cache-Control"), "public, max-age=3600");
  const bytes = new Uint8Array(await first.arrayBuffer()); await h.flush();
  assert.deepEqual(new Uint8Array(await (await h.run()).arrayBuffer()), bytes);
  assert.equal(h.counts.fetch, 1);
  await h.run(`${endpoint}&size=320`); await h.flush(); assert.equal(h.counts.fetch, 2);
  h.store.entries.clear();
  assert.deepEqual(new Uint8Array(await (await h.run()).arrayBuffer()), bytes); assert.equal(h.counts.fetch, 3);
});

test("Range and HEAD return correct metadata without changing the cached MP4", async () => {
  const h = harness(), full = new Uint8Array(await (await h.run()).arrayBuffer()); await h.flush();
  for (const [range, start, end] of [["bytes=0-7",0,7], ["bytes=-8",full.length-8,full.length-1], ["bytes=8-",8,full.length-1],
    ["bytes=-999999999999999999999999999999",0,full.length-1]] as const) {
    const response = await h.run(endpoint, { headers: { Range: range } });
    assert.equal(response.status, 206); assert.equal(response.headers.get("Content-Range"), `bytes ${start}-${end}/${full.length}`);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), full.subarray(start, end + 1));
  }
  for (const range of ["bytes=-0", "bytes=99-1", "bytes=99999999-", "bytes=0-1,4-5", "bytes=-", "items=0-1"]) {
    const response = await h.run(endpoint, { headers: { Range: range } });
    assert.equal(response.status, 416); assert.equal(response.headers.get("Content-Range"), `bytes */${full.length}`);
    const head = await h.run(endpoint, { method: "HEAD", headers: { Range: range } });
    assert.equal(head.status, 200); assert.equal(head.headers.get("Content-Length"), String(full.length)); assert.equal(await head.text(), "");
  }
});

test("routes and methods reject bad input before downloading any image", async () => {
  const h = harness();
  for (const url of ["https://cast.example.com/video.mp4", `${endpoint}&size=1e3`, `${endpoint}&size=0`, `${endpoint}&size=1281`,
    `${endpoint}&url=https://other.example.com/a`, `${endpoint}&unknown=x`, `${endpoint}&v=abc`]) assert.equal((await h.run(url)).status, 400);
  assert.equal((await h.run(endpoint, {}, { ALLOWED_IMAGE_HOSTS: "other.example.com" })).status, 403);
  assert.equal((await h.run("https://cast.example.com/unknown")).status, 404);
  assert.equal((await h.run(endpoint, { method: "POST" })).status, 405);
  const options = await h.run(endpoint, { method: "OPTIONS" });
  assert.equal(options.status, 204); assert.equal(options.headers.get("Access-Control-Allow-Headers"), "Range");
  assert.equal(h.counts.fetch, 0);
});

test("home and script are served with CSP and never fetch an image", async () => {
  const h = harness(), home = await h.run("https://cast.example.com/");
  assert.equal(home.status, 200); assert.match(home.headers.get("Content-Type")!, /text\/html/);
  assert.match(home.headers.get("Content-Security-Policy")!, /style-src 'unsafe-inline' https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/bootstrap\/5\.3\.9\/css\/bootstrap\.min\.css;/);
  assert.match(await home.text(), /最大16 MiB・900万画素/);
  const script = await h.run("https://cast.example.com/generator.js");
  assert.equal(await script.text(), h.services.script); assert.equal(h.counts.fetch, 0);
});

test("concurrent cache misses receive a retryable response and failures release the conversion slot", async () => {
  let release!: () => void, started!: () => void, calls = 0, active = 0, maximum = 0;
  const blocked = new Promise<void>((resolve) => { release = resolve; }), ready = new Promise<void>((resolve) => { started = resolve; });
  const app = new Application({ script: "",
    /**
     * 最初の画像取得を保留し、同時実行数を観測します。
     * @return テスト用レスポンス
     */
    async fetch() {
      calls++; active++; maximum = Math.max(maximum, active);
      if (calls === 1) { started(); await blocked; active--; return new Response("failure", { status: 503 }); }
      active--; return new Response(fixture("rgba.png"));
    },
  });
  const context = {
    /**
     * キャッシュを使わないテストで非同期処理を登録します。
     * @param work 完了を待つ処理
     * @return なし
     */
    waitUntil(work: Promise<unknown>) { void work; },
  };
  const first = app.handle(new Request(endpoint), {}, context); await ready;
  const second = await app.handle(new Request(`${endpoint}&size=320`), {}, context);
  assert.equal(second.status, 503); assert.equal(second.headers.get("Retry-After"), "1");
  assert.equal(calls, 1); release();
  assert.equal((await first).status, 502);
  assert.equal((await app.handle(new Request(endpoint), {}, context)).status, 200);
  assert.equal(maximum, 1);
});

test("cached redirects are revalidated when the allowed hosts change", async () => {
  const h = harness();
  h.services.fetch = async (url) => url === new URL(source).href
    ? new Response(null, { status: 302, headers: { Location: "https://other.example.com/image.png" } })
    : new Response(fixture("rgba.png"));
  assert.equal((await h.run()).status, 200); await h.flush();
  assert.equal((await h.run(endpoint, {}, { ALLOWED_IMAGE_HOSTS: "images.example.com" })).status, 403);
  assert.equal((await h.run(endpoint, {}, { ALLOWED_IMAGE_HOSTS: "images.example.com,other.example.com" })).status, 200);
});
