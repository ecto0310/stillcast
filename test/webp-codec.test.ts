import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createWebpDecoder } from "../src/images/webp-codec.ts";
import { decodeImage } from "../src/images/index.ts";
import { encodeVideo } from "../src/video/index.ts";
import { INPUT_BYTES } from "../src/settings.ts";

const wasm = new WebAssembly.Module(readFileSync(new URL("../node_modules/@jsquash/webp/codec/dec/webp_dec.wasm", import.meta.url)));
const webp = createWebpDecoder(wasm);
for (const name of ["lossy", "lossless", "alpha"]) {
  test(`WebP ${name} decodes real pixels and recovers after invalid input`, async () => {
    const bytes = new Uint8Array(readFileSync(new URL(`../test/fixtures/${name}.webp`, import.meta.url)));
    const image = await decodeImage(bytes, 640, webp);
    assert.equal(image.width, 2); assert.equal(image.height, 2);
    if (name === "lossless") assert.deepEqual([...image.data], [255,0,0,255, 0,255,0,255, 0,0,255,255, 255,255,255,255]);
    if (name === "alpha") { assert.deepEqual([...image.data.subarray(0,12)], [255,0,0,255, 0,255,0,255, 0,0,255,128]); assert.equal(image.data[15], 0); }
    if (name === "lossy") for (let at = 0; at < 16; at += 4) {
      assert.ok(image.data[at] >= 245 && image.data[at + 1] <= 10 && image.data[at + 2] <= 10); assert.equal(image.data[at + 3], 255);
    }
    assert.equal(new TextDecoder().decode(encodeVideo(image).subarray(4,8)), "ftyp");
    await assert.rejects(webp(bytes.subarray(0,20)));
    assert.equal((await webp(bytes)).width, 2);
  });
}

test("WebP decodes the full 16 MiB and 9-megapixel input limits", async () => {
  const base = new Uint8Array(readFileSync(new URL("../test/fixtures/9mp.webp", import.meta.url)));
  const bytes = new Uint8Array(INPUT_BYTES); bytes.set(base);
  bytes.set(new TextEncoder().encode("JUNK"), base.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, bytes.length - 8, true);
  view.setUint32(base.length + 4, bytes.length - base.length - 8, true);
  const large = await decodeImage(bytes, 640, webp);
  assert.equal(large.width, 640); assert.equal(large.height, 640);
  assert.deepEqual([...large.data.subarray(0, 4)], [10, 20, 30, 255]);
});
