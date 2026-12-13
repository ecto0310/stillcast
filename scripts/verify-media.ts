import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sampleImage } from "../test/helpers.ts";
import { encodeVideo } from "../src/video/index.ts";

const directory = mkdtempSync(join(tmpdir(), "stillcast-media-"));
try {
  const video = join(directory, "verify.mp4");
  writeFileSync(video, encodeVideo(sampleImage()));
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", video], { encoding: "utf8" }));
  const track = probe.streams.find((stream) => stream.codec_type === "video");
  assert.equal(probe.streams.length, 1);
  assert.equal(track.codec_name, "h264");
  assert.equal(track.width, 50); assert.equal(track.height, 34);
  assert.ok(Math.abs(Number(track.duration) - 6) < 0.001);
  const pixels = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]), frameBytes = 50 * 34 * 3;
  assert.equal(pixels.length, frameBytes * 6);
  for (let n = 1; n < 6; n++) assert.deepEqual(pixels.subarray(n * frameBytes, (n + 1) * frameBytes), pixels.subarray(0, frameBytes));
  for (const [x, y, rgb] of [[8,8,[255,0,0]], [36,8,[0,255,0]], [36,26,[0,0,128]]]) {
    for (let channel = 0; channel < 3; channel++) assert.ok(Math.abs(pixels[(y * 50 + x) * 3 + channel] - rgb[channel]) <= 5);
  }
  console.log("FFmpeg verified six seconds, six identical frames, colors, alpha and crop");
} finally { rmSync(directory, { recursive: true, force: true }); }
