import type { Bytes, Image } from "../model.ts";
import { OUTPUT_DEFAULT, VIDEO_BYTES } from "../settings.ts";
import { resize } from "../images/geometry.ts";
import { encodeH264 } from "./h264.ts";
import { muxMp4 } from "./mp4.ts";

/**
 * RGBA画像を黒背景へ合成してYUV420へ変換します。
 * @param image 偶数の幅と高さを持つ画像
 * @return 16ピクセル境界へ補完したYUV420
 */
function yuv420(image: Image): Bytes {
  const width = Math.ceil(image.width / 16) * 16, height = Math.ceil(image.height / 16) * 16, plane = width * height;
  const data = new Uint8Array(plane * 3 / 2);
  for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
    let red = 0, green = 0, blue = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const at = (Math.min(y + dy, image.height - 1) * image.width + Math.min(x + dx, image.width - 1)) * 4;
      const alpha = image.data[at + 3] / 255;
      const r = image.data[at] * alpha, g = image.data[at + 1] * alpha, b = image.data[at + 2] * alpha;
      data[(y + dy) * width + x + dx] = 16.5 + 0.256788 * r + 0.504129 * g + 0.097906 * b;
      red += r / 4; green += g / 4; blue += b / 4;
    }
    const chroma = y / 2 * (width / 2) + x / 2;
    data[plane + chroma] = 128.5 - 0.148223 * red - 0.290993 * green + 0.439216 * blue;
    data[plane + plane / 4 + chroma] = 128.5 + 0.439216 * red - 0.367788 * green - 0.071427 * blue;
  }
  return data;
}

/**
 * 画像を6秒・1fps・音声なしのH.264 MP4へ変換します。
 * @param image 入力のRGBA画像
 * @param size 出力する長辺の上限
 * @return キャッシュ用ヘッダーを含まないMP4ファイル
 */
export function encodeVideo(image: Image, size = OUTPUT_DEFAULT): Bytes {
  const output = resize(image, size), codec = encodeH264(yuv420(output), output.width, output.height);
  const video = muxMp4(output.width, output.height, codec.sps, codec.pps, codec.samples);
  if (video.length > VIDEO_BYTES) throw new Error("Encoded MP4 exceeds 4 MiB");
  return video;
}
