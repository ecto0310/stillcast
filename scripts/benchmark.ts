import { encodeVideo } from "../src/video/index.ts";

encodeVideo({ width: 2, height: 2, data: new Uint8Array(16) });
for (const size of [640, 1280]) {
  const width = 3840, height = 2160, data = new Uint8Array(width * height * 4);
  for (let at = 0; at < data.length; at += 4) { data[at] = (at / 4) & 255; data[at + 3] = 255; }
  const cpu = process.cpuUsage(), start = performance.now(), video = encodeVideo({ width, height, data }, size), elapsed = process.cpuUsage(cpu);
  console.log(JSON.stringify({ size, inputPixels: width * height, bytes: video.length, elapsedMs: performance.now() - start, cpuMs: (elapsed.user + elapsed.system) / 1000 }));
}
