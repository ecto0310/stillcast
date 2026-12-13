import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeImage } from "../src/images/index.ts";
import { inspectWebp } from "../src/images/webp-header.ts";
import { fixture, rgbaPixels as pixels } from "./helpers.ts";

for (const name of ["lossy", "lossless", "alpha"]) {
  test(`WebP validates ${name} before entering the Wasm codec`, async () => {
    const bytes = fixture(`${name}.webp`);
    assert.deepEqual(inspectWebp(bytes), { width: 2, height: 2 });
    await assert.rejects(decodeImage(bytes), { status: 503 });
    const decoded = { width: 2, height: 2, data: pixels };
    assert.deepEqual(await decodeImage(bytes, 640, async () => decoded), decoded);
    await assert.rejects(decodeImage(bytes, 640, async () => ({ ...decoded, width: 3 })), { status: 415 });
  });
}

test("WebP rejects oversized, animated and truncated data before the decoder runs", async () => {
  const animation = fixture("alpha.webp"); animation[20] |= 2;
  const oversized = fixture("lossless.webp"); oversized.fill(255, 21, 24); oversized[24] = 15;
  for (const [input, status] of [[animation, 415], [oversized, 413], [fixture("lossy.webp").subarray(0, 20), 415]] as const) {
    await assert.rejects(decodeImage(input, 640, async () => { throw new Error("Unexpected decoder call"); }), { status });
  }
});

test("WebP accepts the 9-megapixel header and refuses larger declared dimensions", () => {
  assert.deepEqual(inspectWebp(fixture("9mp.webp")), { width: 3000, height: 3000 });
  const corrupt = fixture("9mp.webp");
  const view = new DataView(corrupt.buffer), bits = view.getUint32(21, true);
  view.setUint32(21, (bits & ~0x3fff) | 3000, true);
  assert.throws(() => inspectWebp(corrupt), { status: 413 });
});
