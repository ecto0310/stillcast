import { test } from "node:test";
import assert from "node:assert/strict";
import { fit, resize } from "../src/images/geometry.ts";

test("output sizing preserves bounds, rounds to even dimensions and composites alpha correctly", () => {
  assert.deepEqual(fit(3840, 2160, 1280), { width: 1280, height: 720 });
  assert.deepEqual(fit(1, 1, 640), { width: 2, height: 2 });
  assert.throws(() => fit(3001, 3000, 640), { status: 413 });
  assert.throws(() => fit(2, 2, 1281), { status: 400 });
  const image = resize({ width: 2, height: 1, data: new Uint8Array([255,0,0,255, 0,0,255,0]) }, 640);
  assert.equal(image.height, 2); assert.equal(image.data[0], 255); assert.equal(image.data[7], 0);
});
