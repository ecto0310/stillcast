import { test } from "node:test";
import assert from "node:assert/strict";
import { imageUrl, downloadImage } from "../src/source.ts";
import { readLimited, RowReader } from "../src/streams.ts";
import { INPUT_BYTES } from "../src/settings.ts";

const source = "https://images.example.com/a.png?token=a&name=画像";

test("source URLs reject credentials, IP literals, special hosts and self fetches", () => {
  for (const url of ["http://images.example.com/a", "https://127.0.0.1/a", "https://[::1]/a", "https://user:password@images.example.com/a",
    "https://host.local/a", "https://cast.example.com/a", "https://images.example.com:444/a"]) assert.throws(() => imageUrl(url, "cast.example.com"), { status: 400 });
  assert.equal(imageUrl("https://IMAGES.example.com./a#fragment", "cast.example.com").href, "https://images.example.com/a");
  assert.throws(() => imageUrl(source, "cast.example.com", "other.example.com"), { status: 403 });
});

test("source URLs accept internationalized public domain names and enforce their normalized hosts", () => {
  const source = new URL("https://画像.みんな/image.png");
  assert.equal(imageUrl(source.href, "cast.example.com", source.hostname).href, source.href);
  assert.equal(imageUrl("https://画像.みんな/image.png", "cast.example.com").href, source.href);
  assert.throws(() => imageUrl(source.href, source.hostname), { status: 400 });
  assert.throws(() => imageUrl(source.href, "cast.example.com", "other.example.com"), { status: 403 });
});

test("redirects and Content-Length are checked before reading the response body", async () => {
  const origin = new URL(source);
  await assert.rejects(downloadImage(origin, "cast.example.com", "", async () => new Response(null, { status: 302, headers: { Location: "https://127.0.0.1/a" } })), { status: 400 });
  await assert.rejects(downloadImage(origin, "cast.example.com", "images.example.com", async () => new Response(null, { status: 302, headers: { Location: "https://other.example.com/a" } })), { status: 403 });
  await assert.rejects(downloadImage(origin, "cast.example.com", "", async () => new Response("", { headers: { "Content-Length": String(INPUT_BYTES + 1) } })), { status: 413 });
  let calls = 0;
  await assert.rejects(downloadImage(origin, "cast.example.com", "", async () => { calls++; return new Response(null, { status: 302, headers: { Location: "/loop" } }); }), { status: 502 });
  assert.equal(calls, 4);
});

test("bounded reads accept exactly 16 MiB and cancel bodies that exceed it", async () => {
  const body = new Response(new Uint8Array(INPUT_BYTES)).body;
  assert.equal((await readLimited(body, INPUT_BYTES, INPUT_BYTES)).length, INPUT_BYTES);
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    /**
     * Content-Lengthを持たない過大な本文を生成します。
     * @param controller ストリームの制御先
     * @return なし
     */
    pull(controller) { controller.enqueue(new Uint8Array(6)); },
    /**
     * 容量超過時のキャンセルを記録します。
     * @return なし
     */
    cancel() { cancelled = true; },
  });
  await assert.rejects(readLimited(stream, 10), { status: 413 }); assert.equal(cancelled, true);
});

test("scanline reader reconstructs rows across chunk boundaries and rejects truncated pixels", async () => {
  const reader = new RowReader(new ReadableStream({
    /**
     * 走査行の境界と異なるチャンクを生成します。
     * @param controller ストリームの制御先
     * @return なし
     */
    start(controller) { controller.enqueue(new Uint8Array([1,2])); controller.enqueue(new Uint8Array([3])); controller.enqueue(new Uint8Array([4,5,6])); controller.close(); },
  }), 6);
  const first = new Uint8Array(3), second = new Uint8Array(3);
  await reader.fill(first); await reader.fill(second); await reader.finish(); await reader.close();
  assert.deepEqual([...first], [1,2,3]); assert.deepEqual([...second], [4,5,6]);
  const short = new RowReader(new Response(new Uint8Array(2)).body!, 3);
  await assert.rejects(short.fill(new Uint8Array(3)), { status: 415 }); await short.close();
});

test("a failed upstream cancellation does not hide a byte-limit rejection", async () => {
  const body = new ReadableStream({
    /**
     * 切断済みの取得先でキャンセルが失敗する状態を再現します。
     * @return なし
     */
    cancel() { throw new Error("Already disconnected"); },
  });
  await assert.rejects(downloadImage(new URL(source), "cast.example.com", "", async () => new Response(body, {
    headers: { "Content-Length": String(INPUT_BYTES + 1) },
  })), { status: 413 });
});
