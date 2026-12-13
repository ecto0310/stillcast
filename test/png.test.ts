import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeImage } from "../src/images/index.ts";
import { INPUT_BYTES } from "../src/settings.ts";
import { fixture, makePng, pngChunk, typedPng, rgbaPixels as pixels } from "./helpers.ts";

test("PNG restores RGBA, packed palette and split IDAT data", async () => {
  const image = await decodeImage(fixture("rgba.png"));
  assert.deepEqual(image, { width: 2, height: 2, data: pixels });
  assert.deepEqual((await decodeImage(makePng(2, 2, pixels))).data, pixels);
  const palette = await decodeImage(fixture("palette.png"));
  assert.deepEqual([...palette.data.subarray(0, 12)], [...pixels.subarray(0, 12)]);
  assert.equal(palette.data[15], 0);
});

test("PNG handles many empty chunks and one-byte image data chunks", async () => {
  const base = makePng(2, 2, pixels), view = new DataView(base.buffer), payload: Uint8Array[] = [];
  for (let at = 33; at < base.length - 12;) {
    const length = view.getUint32(at);
    payload.push(base.subarray(at + 8, at + 8 + length)); at += length + 12;
  }
  const empty = pngChunk("IDAT", new Uint8Array()), padding = Buffer.alloc(empty.length * 50000);
  for (let at = 0; at < padding.length; at += empty.length) padding.set(empty, at);
  const split = [...Buffer.concat(payload)].map((byte) => pngChunk("IDAT", new Uint8Array([byte])));
  const bytes = new Uint8Array(Buffer.concat([base.subarray(0, 33), padding, ...split, base.subarray(-12)]));
  assert.deepEqual((await decodeImage(bytes)).data, pixels);
});

test("PNG rejects nonconsecutive IDAT chunks and accepts metadata after image data", async () => {
  const base = makePng(2, 2, pixels), afterFirst = 33 + 12 + new DataView(base.buffer).getUint32(33);
  const metadata = pngChunk("tEXt", new TextEncoder().encode("label\0value"));
  const split = new Uint8Array(Buffer.concat([base.subarray(0, afterFirst), metadata, base.subarray(afterFirst)]));
  await assert.rejects(decodeImage(split), { status: 415 });
  const trailing = new Uint8Array(Buffer.concat([base.subarray(0, -12), metadata, base.subarray(-12)]));
  assert.deepEqual((await decodeImage(trailing)).data, pixels);
});

for (let filter = 0; filter <= 4; filter++) {
  test(`PNG reverses filter ${filter} across consecutive rows`, async () => {
    const source = Uint8Array.from({ length: 4 * 8 * 6 }, (_, i) => (i * 47 + 11) % 256);
    const image = await decodeImage(makePng(8, 6, source, [filter]));
    assert.deepEqual(image.data, source);
  });
}

test("PNG shrinks a 9-megapixel input while producing only output-sized RGBA", async () => {
  const image = await decodeImage(makePng(3000, 3000));
  assert.equal(image.width, 640); assert.equal(image.height, 640);
  assert.equal(image.data.length, 640 * 640 * 4);
  assert.ok(image.data.every((value) => value === 255));
});

test("PNG rejects over-limit dimensions, extra pixels, corruption and unsupported interlacing", async () => {
  await assert.rejects(decodeImage(new Uint8Array(INPUT_BYTES + 1)), { status: 413 });
  const oversized = fixture("rgba.png"), header = oversized.slice(16, 29);
  new DataView(header.buffer).setUint32(0, 3001); new DataView(header.buffer).setUint32(4, 3000);
  oversized.set(pngChunk("IHDR", header), 8);
  await assert.rejects(decodeImage(oversized), { status: 413 });
  await assert.rejects(decodeImage(makePng(2, 2, pixels, [0], 1)), { status: 413 });
  const bad = fixture("rgba.png"); bad[20] ^= 1;
  await assert.rejects(decodeImage(bad), { status: 415 });
  await assert.rejects(decodeImage(fixture("interlaced.png")), { status: 415 });
  await assert.rejects(decodeImage(new Uint8Array([1, 2, 3])), { status: 415 });
});

for (const depth of [1, 2, 4, 8]) {
  test(`PNG supports ${depth}-bit grayscale and transparent sample values`, async () => {
    const maximum = (1 << depth) - 1, values = [0, maximum, 1, maximum - 1];
    const rows = new Uint8Array(2 * (1 + Math.ceil(2 * depth / 8)));
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
      rows[y * (1 + Math.ceil(2 * depth / 8)) + 1 + Math.floor(x * depth / 8)] |= values[y * 2 + x] << (8 - depth - x * depth % 8);
    }
    const image = await decodeImage(typedPng(depth, 0, rows, [pngChunk("tRNS", new Uint8Array([0, 1]))]));
    assert.deepEqual([...image.data], values.flatMap((gray) => {
      const value = Math.round(gray * 255 / maximum); return [value, value, value, gray === 1 ? 0 : 255];
    }));
  });
}

test("PNG supports grayscale alpha and RGB transparent colors", async () => {
  const gray = await decodeImage(typedPng(8, 4, new Uint8Array([0,10,0,20,128, 0,30,255,40,1])));
  assert.deepEqual([...gray.data], [10,10,10,0, 20,20,20,128, 30,30,30,255, 40,40,40,1]);
  const rgb = await decodeImage(typedPng(8, 2, new Uint8Array([0,1,2,3,4,5,6, 0,7,8,9,10,11,12]), [pngChunk("tRNS", new Uint8Array([0,1,0,2,0,3]))]));
  assert.deepEqual([...rgb.data], [1,2,3,0, 4,5,6,255, 7,8,9,255, 10,11,12,255]);
});
