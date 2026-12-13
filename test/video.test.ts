import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeVideo } from "../src/video/index.ts";
import { boxes, findBox, fixture, sampleImage } from "./helpers.ts";

const track = ["moov", "trak", "mdia", "minf", "stbl"];

test("MP4 has fast-start metadata, six seconds, six samples and one keyframe", () => {
  const video = encodeVideo(sampleImage()), top = boxes(video);
  assert.deepEqual(top.map((box) => box.kind), ["ftyp", "moov", "mdat"]);
  const header = findBox(video, ["moov", "mvhd"]).payload, info = new DataView(header.buffer, header.byteOffset);
  assert.equal(info.getUint32(12), 90000); assert.equal(info.getUint32(16), 540000);
  const time = findBox(video, [...track, "stts"]).payload;
  assert.equal(new DataView(time.buffer, time.byteOffset).getUint32(8), 6);
  assert.equal(new DataView(time.buffer, time.byteOffset).getUint32(12), 90000);
  const sync = findBox(video, [...track, "stss"]).payload;
  assert.equal(new DataView(sync.buffer, sync.byteOffset).getUint32(8), 1);
  const offsets = findBox(video, [...track, "stco"]).payload;
  assert.equal(new DataView(offsets.buffer, offsets.byteOffset).getUint32(8), top[2].at + 8);
  const sizes = findBox(video, [...track, "stsz"]).payload, view = new DataView(sizes.buffer, sizes.byteOffset);
  assert.equal(view.getUint32(8), 6);
  let total = 0;
  for (let i = 0; i < 6; i++) total += view.getUint32(12 + i * 4);
  assert.equal(total, top[2].payload.length);
});

test("H.264 samples and codec configuration match the independently generated reference", () => {
  const video = encodeVideo(sampleImage()), reference = fixture("still-video.bin");
  const initLength = new DataView(reference.buffer).getUint32(12, true), start = 24 + initLength;
  const originalMdat = boxes(reference, start).find((box) => box.kind === "mdat")!;
  assert.deepEqual(findBox(video, ["mdat"]).payload, originalMdat.payload);
  const init = reference.subarray(24, start), path = [...track, "stsd", "avc1", "avcC"];
  assert.deepEqual(findBox(video, path).payload, findBox(init, path).payload);
});

test("MP4 dimensions fit the requested bound and transparency is composited onto black", () => {
  const image = { width: 101, height: 51, data: new Uint8Array(101 * 51 * 4) };
  const video = encodeVideo(image, 64), sample = findBox(video, [...track, "stsd", "avc1"]).payload;
  const view = new DataView(sample.buffer, sample.byteOffset);
  assert.equal(view.getUint16(24), 64); assert.equal(view.getUint16(26), 32);
  assert.deepEqual(encodeVideo({ width: 1, height: 1, data: new Uint8Array([255,255,255,0]) }), encodeVideo({ width: 1, height: 1, data: new Uint8Array([0,0,0,255]) }));
  assert.throws(() => encodeVideo({ width: 2, height: 2, data: new Uint8Array(3) }));
});
