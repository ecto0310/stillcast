import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeImage } from "../src/images/index.ts";
import { fixture } from "./helpers.ts";

for (const name of ["rgb.jpg", "progressive.jpg"]) {
  test(`JPEG restores ${name}`, async () => {
    const image = await decodeImage(fixture(name));
    assert.equal(image.width, 2); assert.equal(image.height, 2);
    assert.ok(image.data[0] >= 250 && image.data[1] <= 5 && image.data[5] >= 250);
    assert.equal(image.data[3], 255);
  });
}

test("JPEG skips large and repeated comments without changing pixels", async () => {
  const jpeg = fixture("rgb.jpg"), original = await decodeImage(jpeg);
  const large = new Uint8Array(65537); large.set([255, 254, 255, 255]); large.fill(65, 4);
  const count = 50000, comments = new Uint8Array(count * 4 + large.length);
  for (let at = 0; at < count * 4; at += 4) comments.set([255, 254, 0, 2], at);
  comments.set(large, count * 4);
  const bytes = new Uint8Array(jpeg.length + comments.length);
  bytes.set(jpeg.subarray(0, 2)); bytes.set(comments, 2); bytes.set(jpeg.subarray(2), comments.length + 2);
  assert.deepEqual(await decodeImage(bytes), original);
});

/**
 * 向きとバイト順を指定したEXIFをJPEGへ追加します。
 * @param jpeg 元のJPEG
 * @param orientation EXIFの向き
 * @param little リトルエンディアンか
 * @return EXIFを付けたJPEG
 */
function withExif(jpeg: Uint8Array, orientation: number, little: boolean): Uint8Array<ArrayBuffer> {
  const app = new Uint8Array(36); app.set([255,225,0,34,69,120,105,102,0,0]);
  const view = new DataView(app.buffer, 10);
  view.setUint16(0, little ? 0x4949 : 0x4d4d); view.setUint16(2, 42, little); view.setUint32(4, 8, little);
  view.setUint16(8, 1, little); view.setUint16(10, 0x112, little); view.setUint16(12, 3, little);
  view.setUint32(14, 1, little); view.setUint16(18, orientation, little);
  const output = new Uint8Array(jpeg.length + app.length); output.set(jpeg.subarray(0, 2)); output.set(app, 2); output.set(jpeg.subarray(2), app.length + 2);
  return output;
}

const orders = [[0,1,2,3], [1,0,3,2], [3,2,1,0], [2,3,0,1], [0,2,1,3], [2,0,3,1], [3,1,2,0], [1,3,0,2]];
for (const little of [true, false]) for (let orientation = 1; orientation <= 8; orientation++) {
  test(`JPEG applies EXIF orientation ${orientation}, byte order ${little}`, async () => {
    const jpeg = fixture("rgb.jpg"), original = await decodeImage(jpeg);
    const actual = await decodeImage(withExif(jpeg, orientation, little));
    assert.deepEqual([...actual.data], orders[orientation - 1].flatMap((i) => [...original.data.subarray(i * 4, i * 4 + 4)]));
  });
}

test("invalid EXIF values leave JPEG pixels unchanged", async () => {
  const jpeg = fixture("rgb.jpg"), original = await decodeImage(jpeg);
  for (const value of [0, 9, 65535]) assert.deepEqual((await decodeImage(withExif(jpeg, value, true))).data, original.data);
});

for (const [file, width, height] of [["4k.jpg", 360, 640], ["9mp.jpg", 640, 640]] as const) {
  test(`JPEG accepts ${file} and shrinks before RGBA allocation`, async () => {
    const image = await decodeImage(fixture(file));
    assert.equal(image.width, width); assert.equal(image.height, height);
    assert.equal(image.data.length, width * height * 4);
    assert.ok(Math.abs(image.data[0] - 10) <= 4 && Math.abs(image.data[1] - 20) <= 4 && Math.abs(image.data[2] - 30) <= 4);
    assert.equal(image.data[3], 255);
  });
}
