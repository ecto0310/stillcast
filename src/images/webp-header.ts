import type { Bytes } from "../model.ts";
import { HttpError } from "../errors.ts";
import { checkPixels } from "./geometry.ts";

/**
 * 静止WebPのコンテナと各ビットストリームの寸法をデコード前に検証します。
 * @param bytes RIFF形式のWebPデータ
 * @return 検証済みの幅と高さ
 */
export function inspectWebp(bytes: Bytes): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (bytes.length < 20 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250 || view.getUint32(4, true) + 8 !== bytes.length) {
    throw new HttpError(415, "Invalid WebP container");
  }
  let canvas: { width: number; height: number } | undefined, picture: typeof canvas;
  for (let at = 12; at < bytes.length;) {
    if (at + 8 > bytes.length) throw new HttpError(415, "Truncated WebP chunk");
    const kind = view.getUint32(at), length = view.getUint32(at + 4, true), start = at + 8, end = start + length + (length & 1);
    if (end > bytes.length) throw new HttpError(415, "Truncated WebP payload");
    if (kind === 0x56503858) {
      if (at !== 12 || length !== 10) throw new HttpError(415, "Invalid WebP extended header");
      if (bytes[start] & 2) throw new HttpError(415, "Animated WebP is not supported");
      canvas = { width: 1 + bytes[start + 4] + 256 * bytes[start + 5] + 65536 * bytes[start + 6],
        height: 1 + bytes[start + 7] + 256 * bytes[start + 8] + 65536 * bytes[start + 9] };
      checkPixels(canvas.width, canvas.height);
    } else if (kind === 0x414e494d || kind === 0x414e4d46) throw new HttpError(415, "Animated WebP is not supported");
    else if (kind === 0x56503820 || kind === 0x5650384c) {
      if (picture) throw new HttpError(415, "Duplicate WebP picture");
      if (kind === 0x56503820) {
        if (length < 10 || (bytes[start] & 1) || bytes[start + 3] !== 0x9d || bytes[start + 4] !== 1 || bytes[start + 5] !== 0x2a) throw new HttpError(415, "Invalid VP8 header");
        picture = { width: view.getUint16(start + 6, true) & 0x3fff, height: view.getUint16(start + 8, true) & 0x3fff };
      } else {
        if (length < 5 || bytes[start] !== 0x2f || bytes[start + 4] & 0xe0) throw new HttpError(415, "Invalid VP8L header");
        const packed = view.getUint32(start + 1, true);
        picture = { width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
      }
      checkPixels(picture.width, picture.height);
    }
    at = end;
  }
  if (!picture || (canvas && (canvas.width !== picture.width || canvas.height !== picture.height))) throw new HttpError(415, "Inconsistent WebP dimensions");
  return picture;
}
